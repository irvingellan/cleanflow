import { currentCleanerName } from "../cleaners/cleanerIdentity.js";
import { getAssignedCleanerIds, isAssignmentAwareJob } from "./jobCompatibility.js";

/** Uses the v2 Job projection outside Job Detail to avoid per-row Assignment reads. */
export function assignedCleanerSummary(job, cleanerNamesById, translate, fallback) {
  if (isAssignmentAwareJob(job)) {
    const cleanerIds = getAssignedCleanerIds(job);
    const cleanerNames = cleanerIds
      .map((cleanerId) => cleanerNamesById[cleanerId])
      .filter(Boolean);

    if (cleanerNames.length > 0) {
      return cleanerNames.join(" · ");
    }

    const count = cleanerIds.length;

    if (count === 1) {
      return translate("jobs.cleanerAssignedOne", { count });
    }

    if (count > 1) {
      return translate("jobs.cleanersAssignedMany", { count });
    }
  }

  return currentCleanerName(
    job?.assignedCleanerId,
    job?.assignedCleanerName,
    cleanerNamesById,
    fallback,
  );
}

/** Who does the service, for a row that also shows its status: "Unassigned" already says that nobody does. */
export function cleanerBesideStatus(job, cleanerNamesById, translate) {
  return assignedCleanerSummary(job, cleanerNamesById, translate,
    job.operationalStatus === "UNASSIGNED" ? "" : translate("jobs.noCleanerYet"));
}

/** Link-based acknowledgment is operational only and remains attached to its source Offer. */
export function getAssignmentAcknowledgmentState(assignment, offers = []) {
  if (assignment?.isActive !== true) return null;
  if (assignment.source === "MANAGER_DIRECT") return "ASSIGNED_DIRECTLY";
  const sourceOfferId = assignment?.sourceOfferId;
  if (typeof sourceOfferId !== "string" || !sourceOfferId.trim()) return null;
  const sourceOffer = offers.find((offer) => offer.id === sourceOfferId
    && offer.cleanerId === assignment.cleanerId
    && offer.status === "INTERESTED");
  if (!sourceOffer) return null;

  const hasTimestamp = Boolean(assignment.cleanerAcknowledgedAt);
  const hasOfferId = typeof assignment.cleanerAcknowledgedOfferId === "string"
    && Boolean(assignment.cleanerAcknowledgedOfferId);
  if (hasTimestamp && hasOfferId) {
    return assignment.cleanerAcknowledgedOfferId === sourceOfferId ? "CONFIRMED" : null;
  }
  return !hasTimestamp && !hasOfferId ? "AWAITING_CONFIRMATION" : null;
}

/**
 * Offers of cleaners who had the service and are no longer on it: the ones they accepted, and the interest that the
 * removal itself closed. It writes both records in one save, so equal times tell it from an interest the manager refused.
 */
export function takenOffOfferIds(job, offers, assignments) {
  const roster = getAssignedCleanerIds(job);
  const instant = (value) => value?.toMillis?.() ?? Date.parse(value);
  const closedByRemoval = (offer) => offer.managerDecision && assignments.some(({ isActive, cleanerId, removedAt }) =>
    isActive === false && cleanerId === offer.cleanerId && instant(removedAt) === instant(offer.managerDecisionAt));
  return new Set(offers.filter((offer) => !roster.includes(offer.cleanerId)
    && (offer.status === "ACCEPTED" || closedByRemoval(offer))).map((offer) => offer.id));
}

/** What is already known about a cleaner when choosing whom to invite, as text keys: who left, who said no. */
export function earlierAnswers(offers, assignments) {
  return new Map([
    ...offers.filter(({ status }) => status === "DECLINED").map(({ cleanerId }) => [cleanerId, "offers.answeredNo"]),
    ...assignments.filter(({ isActive }) => isActive === false).map(({ cleanerId }) => [cleanerId, "offers.takenOff"]),
  ]);
}
