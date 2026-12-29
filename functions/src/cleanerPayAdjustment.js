import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { validChecklistRunJobId } from "./checklistRunService.js";
import {
  acceptedOfferTerms, adjustedPayCents, assignmentTermsSource, cleanerPayAmount, validAdjustedPayCents,
} from "./cleanerPayAmount.js";
import { appendJobCorrection, cleanerWasPaid, correctionReason, jobHasPayoutMarker, jobPayoutRecords } from "./jobCorrections.js";
import { requireOrganizationManager } from "./managerAuthorization.js";
import { maxCleanersPerJob, rosterCleanerIds } from "./offerSlots.js";

const adjustableStatuses = ["ASSIGNED", "IN_PROGRESS", "COMPLETED"];

/** The service, the assignment and the amount a manager sends. Null is a valid amount: each caller says what it means. */
export function validatePayRequest({ jobId, assignmentId, amountCents }) {
  if (!validChecklistRunJobId(jobId) || !validChecklistRunJobId(assignmentId)) {
    throw new HttpsError("invalid-argument", "The job or assignment is invalid.");
  }
  if (amountCents !== null && !validAdjustedPayCents(amountCents)) {
    throw new HttpsError("invalid-argument", "A valid amount above zero is required.");
  }
}

/**
 * One cleaner's current pay for one Job, read in the transaction that will change it. The cleaner
 * comes by `assignmentId`, or as `recipient` when it is the cleaner who answers. Refuses an amount
 * that cannot change: already paid, terms to review, hours to approve or, with `fixedOnly`, hourly.
 */
export async function adjustablePay(transaction, database, { organizationId, jobId, assignmentId, recipient, fixedOnly }) {
  const belongs = data => data && (data.organizationId == null || data.organizationId === organizationId)
    && (data.jobId == null || data.jobId === jobId);
  const organization = database.doc(`organizations/${organizationId}`);
  const jobRef = organization.collection("jobs").doc(jobId);

  const job = (await transaction.get(jobRef)).data();
  if (!belongs(job)) throw new HttpsError("not-found", "Job not found.");
  if (job.archivedAt || !adjustableStatuses.includes(job.operationalStatus)) {
    throw new HttpsError("failed-precondition", "This service cannot be adjusted.", { reason: "job-not-adjustable" });
  }
  const roster = rosterCleanerIds(job);
  const snapshot = await transaction.get(jobRef.collection("assignments")
    .where("isActive", "==", true).limit(maxCleanersPerJob + 1));
  const target = snapshot.docs.find(doc => assignmentId ? doc.id === assignmentId : doc.data().cleanerId === recipient);
  assignmentId = target?.id;
  const assignment = target?.data();
  if (snapshot.size > maxCleanersPerJob || !belongs(assignment) || !roster.includes(assignment.cleanerId)
    || snapshot.docs.filter(doc => doc.data().cleanerId === assignment.cleanerId).length !== 1) {
    throw new HttpsError("failed-precondition", "The assignment is unavailable.", { reason: "assignment-unavailable" });
  }
  const { cleanerId } = assignment;
  const payouts = await jobPayoutRecords(transaction, organization, jobId);
  if (cleanerWasPaid(job, cleanerId, payouts)) {
    throw new HttpsError("failed-precondition", "This cleaner is already marked as paid.", { reason: "cleaner-already-paid" });
  }
  const { terms, offerId } = assignmentTermsSource(job, assignment);
  const verified = !offerId ? terms
    : acceptedOfferTerms((await transaction.get(jobRef.collection("offers").doc(offerId))).data(), {
      job, offerId, cleanerId, assignment: { ...assignment, id: assignmentId },
      belongs: offer => belongs(offer) && offer.cleanerId === cleanerId,
    });
  const current = cleanerPayAmount({ job, assignment, terms: verified });
  if (current.unverified) {
    throw new HttpsError("failed-precondition", "The agreed terms need review.", { reason: "agreement-needs-review" });
  }
  if (fixedOnly && (job.pay?.mode === "HOURLY" || verified?.offeredPay?.mode === "HOURLY")) {
    throw new HttpsError("failed-precondition", "Only fixed pay can be proposed.", { reason: "hourly-not-supported" });
  }
  if (current.needsHours) {
    throw new HttpsError("failed-precondition", "Approve the hours first.", { reason: "hours-not-approved" });
  }
  return { organization, jobRef, job, snapshot, target, assignment, assignmentId, cleanerId, payouts, current };
}

/** Writes the new amount (null returns to the calculated one), the mark on the Job and its history. */
export function applyPayAdjustment(transaction, context, amountCents, byUid, note, proposalChange, acceptedByCleaner = false) {
  const { jobRef, job, snapshot, target, assignmentId, cleanerId, payouts, current } = context;
  transaction.update(target.ref, {
    ...proposalChange,
    payAdjustment: amountCents === null ? FieldValue.delete()
      : { amountCents, byUid, at: FieldValue.serverTimestamp(), ...(acceptedByCleaner && { acceptedByCleaner }) },
  });
  const stillAdjusted = amountCents !== null
    || snapshot.docs.some(doc => doc.id !== assignmentId && adjustedPayCents(doc.data()) !== null);
  if (stillAdjusted !== (job.hasPayAdjustments === true)) {
    transaction.update(jobRef, { hasPayAdjustments: stillAdjusted ? true : FieldValue.delete() });
  }
  appendJobCorrection(transaction, jobRef, {
    kind: "PAY_ADJUSTMENT",
    before: { assignmentId, cleanerId, payoutCents: current.cents },
    after: { assignmentId, cleanerId, payoutCents: amountCents ?? current.calculatedCents },
    ...(acceptedByCleaner && { acceptedByCleaner }),
    reason: note,
    byUid,
    afterPayout: jobHasPayoutMarker(job) || !payouts.empty,
  });
}

/**
 * Change what one unpaid cleaner receives for one Job, or return to the calculated amount (null).
 * The offer, the Job prices, the client price and the rest of the team stay as they are. While the
 * Job has an adjustment, `hasPayAdjustments` makes the Rules refuse a payout from an older app build,
 * because that build calculates the amount without it.
 */
export async function adjustCleanerPayForManager(database, request, organizationId) {
  const { jobId, assignmentId, amountCents, reason } = request.data ?? {};
  validatePayRequest({ jobId, assignmentId, amountCents });
  const note = correctionReason(reason);
  return database.runTransaction(async transaction => {
    await requireOrganizationManager(database, request, organizationId, transaction);
    const context = await adjustablePay(transaction, database, { organizationId, jobId, assignmentId });
    const { current, target, assignment } = context;
    const pending = assignment.payProposal?.state === "PENDING";
    if (amountCents === current.adjustedCents || (current.adjustedCents === null && amountCents === current.calculatedCents)) {
      if (pending) transaction.update(target.ref, { payProposal: FieldValue.delete() });
      return { unchanged: true };
    }
    applyPayAdjustment(transaction, context, amountCents, request.auth.uid, note, pending ? { payProposal: FieldValue.delete() } : {});
    return { unchanged: false };
  });
}
