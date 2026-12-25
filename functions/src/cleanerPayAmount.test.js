import { describe, expect, it } from "vitest";
import { cleanerPayAmount, validAdjustedPayCents } from "./cleanerPayAmount.js";

const roster = ["first", "second", "third"];
const base = { id: "job", schemaVersion: 2, operationalStatus: "COMPLETED", assignedCleanerIds: roster, clientPrice: 240 };
const hours = { minutes: 125, approvedByUid: "manager", approvedAt: 1 };

// payoutAgreements.test.js checks that these amounts match what payouts read.
describe("one cleaner's pay amount", () => {
  it("accepts whole cents above zero only", () => {
    expect([1, 4500, 10_000_000].every(validAdjustedPayCents)).toBe(true);
    for (const cents of [0, -1, 1.5, 10_000_001, NaN, "4500", null, undefined]) expect(validAdjustedPayCents(cents)).toBe(false);
  });

  it("uses the Job split or personal terms, and lets an adjustment replace only that cleaner", () => {
    const job = { ...base, cleanerPayout: 100 };
    const amounts = extra => roster.map(cleanerId => cleanerPayAmount({ job, assignment: { cleanerId, ...extra[cleanerId] } }).cents);
    expect(amounts({})).toEqual([3334, 3333, 3333]);
    expect(amounts({ second: { payAdjustment: { amountCents: 5000 } } })).toEqual([3334, 5000, 3333]);
    const terms = { offeredCompensation: 41.5 };
    expect(cleanerPayAmount({ job, terms, assignment: { cleanerId: "second", payAdjustment: { amountCents: 6000 } } }))
      .toEqual({ unverified: false, needsHours: false, calculatedCents: 4150, adjustedCents: 6000, cents: 6000 });
    expect(cleanerPayAmount({ job, terms: { offeredCompensation: null }, assignment: { cleanerId: "second" } }).cents).toBeNull();
  });

  it("never returns an amount from terms that cannot be verified, even with an adjustment", () => {
    for (const fields of [{ cleanerPayout: 100 }, { pay: { mode: "HOURLY", rateCents: 2400 } }]) {
      expect(cleanerPayAmount({ job: { ...base, ...fields }, terms: null, assignment: { cleanerId: "first",
        payAdjustment: { amountCents: 9000 }, approvedWork: hours, payoutCents: 5000 } })).toMatchObject({ unverified: true, cents: null });
    }
  });

  it("never returns an hourly amount without approved hours, even with an adjustment", () => {
    const job = { ...base, pay: { mode: "HOURLY", rateCents: 2400 } };
    const assignment = { cleanerId: "first", payAdjustment: { amountCents: 9000 }, payoutCents: 5000 };
    expect(cleanerPayAmount({ job, assignment })).toMatchObject({ needsHours: true, cents: null });
    expect(cleanerPayAmount({ job, assignment: { ...assignment, approvedWork: hours } }))
      .toMatchObject({ needsHours: false, calculatedCents: 5000, adjustedCents: 9000, cents: 9000 });
  });

  it("ignores a malformed adjustment", () => {
    for (const amountCents of [0, -5, "9000", 10.5]) {
      expect(cleanerPayAmount({ job: { ...base, cleanerPayout: 90 }, assignment: { cleanerId: "first", payAdjustment: { amountCents } } }))
        .toMatchObject({ adjustedCents: null, cents: 3000 });
    }
  });
});
