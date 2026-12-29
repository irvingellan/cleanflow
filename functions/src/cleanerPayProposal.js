import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { adjustablePay, applyPayAdjustment, validatePayRequest } from "./cleanerPayAdjustment.js";
import { requireOrganizationManager } from "./managerAuthorization.js";
import { assertSessionForMutation } from "./cleanerHubAccess.js";
import { requireMission2Writes } from "./mission2WriteControl.js";
import { notificationRevision } from "./cleanerNotificationEvents.js";
import { createPayResponseNotice } from "./managerOperationalNotifications.js";
import {
  cleanerInbox, cleanerInboxTypes, inboxEventId, inboxEventRecord, managerInboxTypes, validInboxSegment,
} from "./notificationInboxEvents.js";

function storeQuestion(transaction, context, byUid, amountCents) {
  const { target, assignment, current, organization, jobRef, job, cleanerId } = context;
  const pending = assignment.payProposal?.state === "PENDING" ? assignment.payProposal : null;
  if (amountCents === null) {
    if (pending) transaction.update(target.ref, { payProposal: FieldValue.delete() });
    return { state: "WITHDRAWN" };
  }
  if (!Number.isSafeInteger(current.cents)) {
    throw new HttpsError("failed-precondition", "The agreed terms need review.", { reason: "agreement-needs-review" });
  }
  if (current.cents === amountCents) {
    throw new HttpsError("failed-precondition", "The pay is already the same.", { reason: "same-amount" });
  }
  if (pending?.amountCents === amountCents && pending.fromCents === current.cents) return { state: "PENDING", proposalId: pending.proposalId };
  const proposalId = randomUUID();
  const organizationId = organization.id;
  const jobId = jobRef.id;
  const eventId = inboxEventId("cleaner-pay-question", organizationId, jobId, cleanerId, proposalId);
  transaction.update(target.ref, { payProposal: {
    proposalId, amountCents, fromCents: current.cents, byUid, askedAt: FieldValue.serverTimestamp(), state: "PENDING",
  } });
  transaction.create(cleanerInbox(organization, cleanerId).doc(eventId), inboxEventRecord({
    eventId, organizationId, jobId, cleanerId, proposalId, type: cleanerInboxTypes.payQuestion,
    contextRevision: notificationRevision(job.checklistContextRevision), scheduleRevision: notificationRevision(job.scheduleRevision),
  }));
  return { state: "PENDING", proposalId };
}

export async function askCleanerPayChangeForManager(database, request, organizationId) {
  const { jobId, assignmentId, amountCents } = request.data ?? {};
  validatePayRequest({ jobId, assignmentId, amountCents });
  return database.runTransaction(async transaction => {
    await requireOrganizationManager(database, request, organizationId, transaction);
    const context = await adjustablePay(transaction, database, { organizationId, jobId, assignmentId, fixedOnly: true });
    return storeQuestion(transaction, context, request.auth.uid, amountCents);
  });
}

function staleProposal() {
  return new HttpsError("failed-precondition", "This pay question is unavailable.", { reason: "stale-proposal" });
}

async function ownProposal(transaction, database, identity) {
  const { organizationId, jobId, cleanerId, proposalId } = identity;
  const context = await adjustablePay(transaction, database, { organizationId, jobId, recipient: cleanerId, fixedOnly: true })
    .catch(error => {
      if (error.code === "not-found" || ["assignment-unavailable", "job-not-adjustable"].includes(error.details?.reason)) {
        throw staleProposal();
      }
      throw error;
    });
  if (context.assignment.payProposal?.proposalId !== proposalId) throw staleProposal();
  return context;
}

export async function answerPayProposalForCleaner(database, identity) {
  const { organizationId, jobId, cleanerId, uid, proposalId, decision } = identity;
  if (![organizationId, jobId, cleanerId, uid, proposalId].every(validInboxSegment)
    || !["ACCEPTED", "DECLINED"].includes(decision)) {
    throw new HttpsError("invalid-argument", "Invalid pay response.");
  }
  return database.runTransaction(async transaction => {
    await assertSessionForMutation(transaction, database, identity);
    await requireMission2Writes(transaction, database);
    const context = await ownProposal(transaction, database, identity);
    const { assignment, target, jobRef, job, organization } = context;
    const proposal = assignment.payProposal;
    const result = { state: decision, proposalId };
    if (proposal.state === decision) return result;
    if (proposal.state !== "PENDING" || proposal.fromCents !== context.current.cents) throw staleProposal();
    const cleanerName = assignment.cleanerNameSnapshot
      || (await transaction.get(organization.collection("cleaners").doc(cleanerId))).data()?.name
      || job.assignedCleanerName;
    const change = { payProposal: { ...proposal, state: decision, answeredAt: FieldValue.serverTimestamp() } };
    if (decision === "ACCEPTED") {
      applyPayAdjustment(transaction, context, proposal.amountCents, proposal.byUid, "Accepted by the cleaner", change, true);
    } else {
      transaction.update(target.ref, change);
    }
    createPayResponseNotice(transaction, organization, jobRef, {
      organizationId, cleanerId, proposalId, propertyName: job.propertyName,
      cleanerName,
      eventType: decision === "ACCEPTED" ? managerInboxTypes.payAccepted : managerInboxTypes.payDeclined,
    });
    return result;
  });
}
