import { acceptedOfferTerms, assignmentTermsSource, cleanerPayAmount } from "../../../functions/src/cleanerPayAmount.js";
import { newOfferPay, offerPayForRecipient } from "../../../functions/src/offerPay.js";
import { additionalFees } from "../billing/billingStatementModel.js";
import { resolveJobPricing } from "./pricingModel.js";

function comparable(terms) {
  const rate = terms?.offeredPay?.mode === "HOURLY" ? terms.offeredPay.rateCents : undefined;
  if (rate !== undefined) return Number.isSafeInteger(rate) ? { mode: "HOURLY", cents: rate } : null;
  const amount = terms?.offeredCompensation;
  return typeof amount === "number" && Number.isFinite(amount) ? { mode: "FIXED", cents: Math.round(amount * 100) } : null;
}

/**
 * The terms a cleaner agreed to and what the Job pays a cleaner now, when they differ. Null when the
 * Job price applies (no personal terms), the terms cannot be verified or the Job has no cleaner price.
 * Only the cleaner's own amount is compared, so a house split by the final team is not a difference.
 */
export function agreedPayDiffers({ job, cleanerId, terms }) {
  if (!terms) return null;
  const agreed = comparable(terms);
  const current = comparable(offerPayForRecipient(newOfferPay(job, null), job, cleanerId));
  if (!agreed || !current) return null;
  return agreed.mode === current.mode && agreed.cents === current.cents ? null : { agreed, current };
}

/** Each assigned cleaner's amount, from the same verified terms payouts use. */
export function cleanerPayRows({ job, assignments, roster, offers = [] }) {
  return roster.flatMap((cleanerId, index) => {
    const own = assignments.filter((item) => item.cleanerId === cleanerId);
    if (own.length !== 1) return [];
    const [assignment] = own;
    const { terms: directTerms, offerId } = assignmentTermsSource(job, assignment);
    const terms = !offerId ? directTerms : acceptedOfferTerms(offers.find((offer) => offer.id === offerId), {
      job, offerId, cleanerId, assignment,
      belongs: (offer) => offer?.cleanerId === cleanerId && (offer.jobId == null || offer.jobId === job.id),
    });
    const pay = cleanerPayAmount({ job, assignment, terms });
    // The amount this cleaner accepted later is the agreed one now.
    const accepted = pay.adjustedCents !== null && assignment.payAdjustment.acceptedByCleaner === true;
    const agreed = accepted && !pay.unverified ? { offeredCompensation: pay.adjustedCents / 100 } : terms;
    return [{ index, assignment, pay, accepted, differs: agreedPayDiffers({ job, cleanerId, terms: agreed }) }];
  });
}

/** The margin with what each cleaner receives. Undefined without an adjustment, null when an amount is missing. */
export function adjustedGrossMargin(job, rows, roster) {
  if (!rows.some(({ pay }) => pay.adjustedCents !== null)) return undefined;
  const { client } = resolveJobPricing(job);
  const extra = additionalFees(job);
  if (client.amountCents == null || !extra || rows.length !== roster.length || rows.some(({ pay }) => pay.cents === null)) return null;
  return (client.amountCents + extra.feeCents - rows.reduce((total, { pay }) => total + pay.cents, 0)) / 100;
}
