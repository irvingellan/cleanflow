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

/**
 * Change what one unpaid cleaner receives for one Job, or return to the calculated amount (null).
 * The offer, the Job prices, the client price and the rest of the team stay as they are. While the
 * Job has an adjustment, `hasPayAdjustments` makes the Rules refuse a payout from an older app build,
 * because that build calculates the amount without it.
 */
export async function adjustCleanerPayForManager(database, request, organizationId) {
  const { jobId, assignmentId, amountCents, reason } = request.data ?? {};
  if (!validChecklistRunJobId(jobId) || !validChecklistRunJobId(assignmentId)) {
    throw new HttpsError("invalid-argument", "The job or assignment is invalid.");
  }
  if (amountCents !== null && !validAdjustedPayCents(amountCents)) {
    throw new HttpsError("invalid-argument", "A valid amount above zero is required.");
  }
  const note = correctionReason(reason);
  const belongs = data => data && (data.organizationId == null || data.organizationId === organizationId)
    && (data.jobId == null || data.jobId === jobId);
  const organization = database.doc(`organizations/${organizationId}`);
  const jobRef = organization.collection("jobs").doc(jobId);

  return database.runTransaction(async transaction => {
    await requireOrganizationManager(database, request, organizationId, transaction);
    const job = (await transaction.get(jobRef)).data();
    if (!belongs(job)) throw new HttpsError("not-found", "Job not found.");
    if (job.archivedAt || !adjustableStatuses.includes(job.operationalStatus)) {
      throw new HttpsError("failed-precondition", "This service cannot be adjusted.", { reason: "job-not-adjustable" });
    }
    const roster = rosterCleanerIds(job);
    const snapshot = await transaction.get(jobRef.collection("assignments")
      .where("isActive", "==", true).limit(maxCleanersPerJob + 1));
    const target = snapshot.docs.find(doc => doc.id === assignmentId);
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
    const current = cleanerPayAmount({ job, assignment, terms: !offerId ? terms
      : acceptedOfferTerms((await transaction.get(jobRef.collection("offers").doc(offerId))).data(), {
        job, offerId, cleanerId, assignment: { ...assignment, id: assignmentId },
        belongs: offer => belongs(offer) && offer.cleanerId === cleanerId,
      }) });
    if (current.unverified) {
      throw new HttpsError("failed-precondition", "The agreed terms need review.", { reason: "agreement-needs-review" });
    }
    if (current.needsHours) {
      throw new HttpsError("failed-precondition", "Approve the hours first.", { reason: "hours-not-approved" });
    }
    if (amountCents === current.adjustedCents || (current.adjustedCents === null && amountCents === current.calculatedCents)) {
      return { unchanged: true };
    }
    transaction.update(target.ref, {
      payAdjustment: amountCents === null ? FieldValue.delete()
        : { amountCents, byUid: request.auth.uid, at: FieldValue.serverTimestamp() },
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
      reason: note,
      byUid: request.auth.uid,
      afterPayout: jobHasPayoutMarker(job) || !payouts.empty,
    });
    return { unchanged: false };
  });
}
