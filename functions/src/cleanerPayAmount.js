import { validRosterId } from "./firstAcceptWins.js";
import { offerPayForRecipient, storedOfferPay } from "./offerPay.js";
import { rosterCleanerIds } from "./offerSlots.js";
import { fixedCleanerShares, resolveJobPricing } from "./pricingModel.js";

const maxAdjustedPayCents = 10_000_000;

/** Zero is refused: payouts skip a zero amount, so the cleaner would never appear as paid or pending. */
export function validAdjustedPayCents(cents) {
  return Number.isSafeInteger(cents) && cents > 0 && cents <= maxAdjustedPayCents;
}

export function adjustedPayCents(assignment) {
  const cents = assignment?.payAdjustment?.amountCents;
  return validAdjustedPayCents(cents) ? cents : null;
}

/** Undefined: no personal terms, so the Job price applies. Null: the saved terms cannot be trusted. */
export function personalTerms(agreement, job, cleanerId) {
  if (!agreement || typeof agreement !== "object") return null;
  if (!Object.hasOwn(agreement, "offeredCompensation") && !Object.hasOwn(agreement, "offeredPay")) {
    return Object.hasOwn(agreement, "fixedHousePay") || Object.hasOwn(agreement, "offeredFirstSlotExtraCents") ? null : undefined;
  }
  const terms = storedOfferPay(agreement);
  if ((Object.hasOwn(agreement, "fixedHousePay") && !terms.fixedHousePay)
      || (Object.hasOwn(agreement, "offeredPay") && !terms.offeredPay)
      || (Object.hasOwn(agreement, "offeredFirstSlotExtraCents") && !terms.offeredFirstSlotExtraCents)) return null;
  return offerPayForRecipient(terms, job, cleanerId);
}

/**
 * One active assignment's terms, or the ID of the offer that must be read and verified for them.
 * A legacy Job has no source offer: its canonical offer is keyed by the cleaner.
 */
export function assignmentTermsSource(job, assignment, offerId = assignment?.sourceOfferId) {
  if (assignment?.source === "MANAGER_DIRECT") {
    if (assignment.sourceOfferId != null || assignment.replacementOfferId != null) return { terms: null };
    return { terms: Object.hasOwn(assignment, "paySnapshot")
      ? personalTerms(assignment.paySnapshot, job, assignment.cleanerId) ?? null : undefined };
  }
  if ((assignment?.source && assignment.source !== "OFFER") || !validRosterId(offerId)) return { terms: null };
  return { offerId };
}

/** `belongs` checks the record's Job, organization and cleaner. Null means the offer cannot be verified. */
export function acceptedOfferTerms(offer, { job, offerId, cleanerId, assignment, belongs }) {
  if (!belongs(offer) || !["ACCEPTED", "INTERESTED", "SELECTED"].includes(offer.status)
    || offer.revokedAt || offer.managerDecision != null) return null;
  if ((assignment?.replacementOfferId != null || offer.offerKind === "MANUAL_REPLACEMENT")
    && (assignment?.replacementOfferId !== offerId || offer.replacementOfferId !== offerId
      || offer.replacementAssignmentId !== assignment.id || offer.status !== "SELECTED")) return null;
  return personalTerms(offer, job, cleanerId);
}

/**
 * One cleaner's amount for a Job, from the same terms payouts use. The manager's adjustment replaces
 * the calculated amount, which stays current underneath. Hourly work still needs approved hours, and
 * terms that cannot be verified never produce an amount.
 */
export function cleanerPayAmount({ job, assignment, terms }) {
  const { cleanerId } = assignment;
  const unverified = terms === null;
  const hourly = terms ? terms.offeredPay?.mode === "HOURLY" : !unverified && job.pay?.mode === "HOURLY";
  const needsHours = hourly && !assignment.approvedWork;
  let calculatedCents = null;
  if (hourly) {
    if (!needsHours && Number.isSafeInteger(assignment.payoutCents)) calculatedCents = assignment.payoutCents;
  } else if (terms) {
    if (terms.offeredCompensation != null) calculatedCents = Math.round(terms.offeredCompensation * 100);
  } else if (!unverified) {
    const roster = rosterCleanerIds(job);
    const shares = roster.includes(cleanerId) ? fixedCleanerShares(resolveJobPricing(job), roster.length) : null;
    calculatedCents = (roster[0] === cleanerId ? shares?.firstCents : shares?.otherCents) ?? null;
  }
  const adjustedCents = adjustedPayCents(assignment);
  return { unverified, needsHours, calculatedCents, adjustedCents,
    cents: unverified || needsHours ? null : adjustedCents ?? calculatedCents };
}
