import { describe, expect, it } from "vitest";
import { splitClientTotal } from "./weeklyCloseSplit.js";

const complete = {
  clientCharges: 300, cleanerPayoutTotal: 150, cleanerPaidTotal: 100, cleanerOutstandingTotal: 50,
  grossOperationalMargin: 150,
};

describe("how the clients' total splits", () => {
  it("is what was paid, what is still to pay and what the company keeps", () => {
    expect(splitClientTotal(complete)).toEqual([["paid", 100], ["due", 50], ["company", 150]]);
  });

  it("leaves out a part that is zero", () => {
    expect(splitClientTotal({ ...complete, cleanerPaidTotal: 150, cleanerOutstandingTotal: 0 }))
      .toEqual([["paid", 150], ["company", 150]]);
    expect(splitClientTotal({ ...complete, cleanerPayoutTotal: 300, cleanerPaidTotal: 100, cleanerOutstandingTotal: 200, grossOperationalMargin: 0 }))
      .toEqual([["paid", 100], ["due", 200]]);
  });

  it("keeps the cleaners' part in one piece while a payment is not known", () => {
    expect(splitClientTotal({ ...complete, cleanerPaidTotal: null, cleanerOutstandingTotal: null }))
      .toEqual([["cleaners", 150], ["company", 150]]);
  });

  it("keeps the cleaners' part in one piece when paid and due do not add up to it", () => {
    expect(splitClientTotal({ ...complete, cleanerOutstandingTotal: 60 }))
      .toEqual([["cleaners", 150], ["company", 150]]);
  });

  it("adds cents without losing one", () => {
    expect(splitClientTotal({ ...complete, clientCharges: 0.6, cleanerPayoutTotal: 0.3, cleanerPaidTotal: 0.1, cleanerOutstandingTotal: 0.2, grossOperationalMargin: 0.3 }))
      .toEqual([["paid", 0.1], ["due", 0.2], ["company", 0.3]]);
  });

  it.each([
    ["a client price is missing", { clientCharges: null, grossOperationalMargin: null }],
    ["a cleaner's pay is missing", { cleanerPayoutTotal: null, grossOperationalMargin: null }],
    ["the cleaners cost more than the clients pay", { cleanerPayoutTotal: 350, grossOperationalMargin: -50 }],
    ["there is nothing to split", { clientCharges: 0, cleanerPayoutTotal: 0, cleanerPaidTotal: 0, cleanerOutstandingTotal: 0, grossOperationalMargin: 0 }],
  ])("is not drawn when %s", (_, changes) => {
    expect(splitClientTotal({ ...complete, ...changes })).toBeNull();
  });
});
