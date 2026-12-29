import { automaticOfferBatch, canReopenAutomaticOffers, matchesAutomaticOfferBatch } from "../../../functions/src/firstAcceptWins.js";
import { maxCleanersPerJob } from "./offerSlots.js";

export const FIRST_ACCEPT_WINS = "FIRST_ACCEPT_WINS";
const firstAcceptMultiSlotLabel = {
  en: "Assign the available spots to the first cleaners who accept",
  pt: "Atribuir as vagas às primeiras cleaners que aceitarem",
  es: "Asignar los cupos a las primeras cleaners que acepten",
};

export function automaticOfferOptInLabel(job, language, translate) {
  return (job.requiredCleanerCount ?? 1) === 1
    ? translate("offers.firstAcceptOptIn")
    : firstAcceptMultiSlotLabel[language] || firstAcceptMultiSlotLabel.en;
}

export function isAutomaticOfferJob(job) {
  return job?.offerDistributionMode === FIRST_ACCEPT_WINS;
}

/**
 * An open automatic batch can still receive more cleaners ("send to more
 * cleaners"). Mirrors canExtendAutomaticOfferBatch in
 * functions/src/managerAutomaticOffers.js; the server decides.
 */
export function canExtendAutomaticOfferJob(job) {
  const batch = job?.automaticOfferBatch;
  const roster = job?.assignedCleanerIds;
  return isAutomaticOfferJob(job) && job.schemaVersion === 2 && !job.archivedAt
    && batch?.version === 2 && Number.isInteger(batch.capacity)
    && batch.capacity === (job.requiredCleanerCount ?? 1)
    && !job.firstAcceptClaim && !job.offerDistributionClosedAt
    && ["OFFERED", "ASSIGNED"].includes(job.operationalStatus)
    && !job.assignedCleanerId && Array.isArray(roster) && roster.length < batch.capacity
    && (job.checklistContextRevision ?? 0) === batch.currentContextRevision;
}

/** More cleaners can be invited to an automatic Job: its round is open, or somebody left after it closed. */
export function canOfferAutomaticJobAgain(job) {
  return canExtendAutomaticOfferJob(job) || canReopenAutomaticOffers(job);
}

/** Who cannot be invited now because an invitation is already there. A new automatic round starts with nobody. */
export function invitedCleanerIds(job, offers) {
  const batch = isAutomaticOfferJob(job) && !canReopenAutomaticOffers(job) ? automaticOfferBatch(job) : null;
  const current = isAutomaticOfferJob(job) ? offers.filter((offer) => matchesAutomaticOfferBatch(offer, batch)) : offers;
  return current.map((offer) => offer.cleanerId || offer.id);
}

export function canOptIntoAutomaticOffers(job) {
  const capacity = job?.requiredCleanerCount === undefined ? 1 : job.requiredCleanerCount;
  return job?.schemaVersion === 2 && job.operationalStatus === "UNASSIGNED" && !job.archivedAt
    && job.offerDistributionMode == null && !job.firstAcceptClaim && !job.offerDistributionClosedAt
    && !job.assignedCleanerId && Array.isArray(job.assignedCleanerIds) && job.assignedCleanerIds.length === 0
    && Number.isInteger(capacity) && capacity >= 1 && capacity <= maxCleanersPerJob;
}

export function automaticOfferDisplayStatus(job, offer, now = Date.now()) {
  if (!isAutomaticOfferJob(job)) return null;
  if (offer.status === "ACCEPTED" || offer.status === "DECLINED") return offer.status;
  if (job.automaticOfferBatch !== undefined) {
    const batch = job.automaticOfferBatch;
    const revision = job.checklistContextRevision ?? 0;
    if (offer.status !== "PENDING" || offer.revokedAt || job.offerDistributionClosedAt || job.archivedAt
      || batch?.version !== 2 || offer.automaticOfferBatchVersion !== 2
      || batch.currentContextRevision !== revision
      || offer.offeredChecklistContextRevision !== batch.openingContextRevision
      || !["OFFERED", "ASSIGNED"].includes(job.operationalStatus)) return "UNAVAILABLE";
    const expiresAt = offer.publicOfferExpiresAt?.toMillis?.();
    return Number.isFinite(expiresAt) && expiresAt > now ? "AWAITING_ACCEPTANCE" : "EXPIRED";
  }
  if (offer.status !== "PENDING" || job.firstAcceptClaim || job.offerDistributionClosedAt
    || job.archivedAt || job.operationalStatus !== "OFFERED"
    || offer.offeredChecklistContextRevision !== (job.checklistContextRevision ?? 0)) return "UNAVAILABLE";
  const expiresAt = offer.publicOfferExpiresAt?.toMillis?.();
  return Number.isFinite(expiresAt) && expiresAt > now ? "AWAITING_ACCEPTANCE" : "EXPIRED";
}
