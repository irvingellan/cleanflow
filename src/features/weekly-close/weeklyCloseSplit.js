const cents = (amount) => Math.round(amount * 100);

/**
 * The parts of the clients' total, in reading order: paid to cleaners, still to pay them, kept by the company.
 * Null while an amount is missing or when the parts are not parts of a whole (the cleaners cost more than the
 * clients pay). While a payment is not known, the cleaners' part stays in one piece.
 */
export function splitClientTotal(totals) {
  const {
    clientCharges: total, cleanerPayoutTotal: cleaners, grossOperationalMargin: company,
    cleanerPaidTotal: paid, cleanerOutstandingTotal: due,
  } = totals;
  if (total === null || cleaners === null || company === null || total <= 0 || company < 0) return null;
  const isPaymentKnown = paid !== null && due !== null && cents(paid) + cents(due) === cents(cleaners);
  return [
    ...(isPaymentKnown ? [["paid", paid], ["due", due]] : [["cleaners", cleaners]]),
    ["company", company],
  ].filter(([, amount]) => amount > 0);
}
