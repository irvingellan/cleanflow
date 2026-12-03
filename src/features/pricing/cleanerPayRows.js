import { acceptedOfferTerms, assignmentTermsSource, cleanerPayAmount } from "../../../functions/src/cleanerPayAmount.js";
import { resolveJobPricing } from "./pricingModel.js";

/** Each assigned cleaner's amount, from the same verified terms payouts use. */
export function cleanerPayRows({ job, assignments, roster, offers = [] }) {
  return roster.flatMap((cleanerId, index) => {
    const own = assignments.filter((item) => item.cleanerId === cleanerId);
    if (own.length !== 1) return [];
    const [assignment] = own;
    const { terms, offerId } = assignmentTermsSource(job, assignment);
    return [{ index, assignment, pay: cleanerPayAmount({
      job, assignment,
      terms: !offerId ? terms : acceptedOfferTerms(offers.find((offer) => offer.id === offerId), {
        job, offerId, cleanerId, assignment,
        belongs: (offer) => offer?.cleanerId === cleanerId && (offer.jobId == null || offer.jobId === job.id),
      }),
    }) }];
  });
}

/** The margin with what each cleaner receives. Undefined without an adjustment, null when an amount is missing. */
export function adjustedGrossMargin(job, rows, roster) {
  if (!rows.some(({ pay }) => pay.adjustedCents !== null)) return undefined;
  const { client } = resolveJobPricing(job);
  if (client.amountCents == null || rows.length !== roster.length || rows.some(({ pay }) => pay.cents === null)) return null;
  return (client.amountCents - rows.reduce((total, { pay }) => total + pay.cents, 0)) / 100;
}
