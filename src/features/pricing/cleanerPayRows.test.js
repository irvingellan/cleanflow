import { describe, expect, it } from "vitest";
import { adjustedGrossMargin, cleanerPayRows } from "./cleanerPayRows.js";

const roster = ["first", "second"];
const job = { id: "job", schemaVersion: 2, operationalStatus: "COMPLETED", assignedCleanerIds: roster, clientPrice: 200, cleanerPayout: 100 };
const direct = (cleanerId, extra) => ({ id: cleanerId, cleanerId, source: "MANAGER_DIRECT", ...extra });
const margin = (assignments, fields = {}) => {
  const current = { ...job, ...fields };
  return adjustedGrossMargin(current, cleanerPayRows({ job: current, assignments, roster }), roster);
};

describe("margin with adjusted cleaner pay", () => {
  it("keeps the Job margin when nothing is adjusted", () => {
    expect(margin([direct("first"), direct("second")])).toBeUndefined();
  });

  it("uses what each cleaner receives", () => {
    expect(margin([direct("first", { payAdjustment: { amountCents: 8050 } }), direct("second")])).toBe(69.5);
    expect(margin([direct("first", { payAdjustment: { amountCents: 8050 } }), direct("second")],
      { billing: { additionalFees: [{ amountCents: 4000 }] } })).toBe(109.5);
  });

  it("shows no margin when any amount is unknown, unverified or missing, or the client pays by the hour", () => {
    const adjusted = direct("first", { payAdjustment: { amountCents: 8050 } });
    expect(margin([adjusted])).toBeNull();
    expect(margin([adjusted, direct("second", { source: "IMPORTED" })])).toBeNull();
    expect(margin([adjusted, direct("second", { paySnapshot: { offeredCompensation: null } })])).toBeNull();
    expect(margin([adjusted, direct("second")], { billing: { mode: "HOURLY", hourlyRateCents: 4500 }, clientPrice: undefined })).toBeNull();
    expect(margin([adjusted, direct("second"), direct("second", { id: "duplicate" })])).toBeNull();
  });
});

describe("agreed pay that differs from the Job's current cleaner pay", () => {
  const base = { id: "job", schemaVersion: 2, operationalStatus: "COMPLETED", requiredCleanerCount: 1, assignedCleanerIds: ["first"] };
  const offerRow = (jobFields, offer, cleanerId = "first", roster = [cleanerId]) => {
    const current = { ...base, assignedCleanerIds: roster, ...jobFields };
    const assignment = { id: `a-${cleanerId}`, cleanerId, source: "OFFER", sourceOfferId: `o-${cleanerId}`, isActive: true };
    const accepted = { id: `o-${cleanerId}`, cleanerId, jobId: "job", status: "ACCEPTED", ...offer };
    return cleanerPayRows({ job: current, assignments: [assignment], roster, offers: [accepted] })
      .find((row) => row.assignment.cleanerId === cleanerId);
  };

  it("flags a fixed offer on a Job that now pays by the hour", () => {
    expect(offerRow({ pay: { mode: "HOURLY", rateCents: 2500 } }, { offeredCompensation: 125 }).differs)
      .toEqual({ agreed: { mode: "FIXED", cents: 12500 }, current: { mode: "HOURLY", cents: 2500 } });
  });

  it("flags an hourly rate or a fixed amount that changed after the offer", () => {
    expect(offerRow({ pay: { mode: "HOURLY", rateCents: 3000 } }, { offeredPay: { mode: "HOURLY", rateCents: 2500 } }).differs)
      .toEqual({ agreed: { mode: "HOURLY", cents: 2500 }, current: { mode: "HOURLY", cents: 3000 } });
    expect(offerRow({ cleanerPayout: 140 }, { offeredCompensation: 125 }).differs)
      .toEqual({ agreed: { mode: "FIXED", cents: 12500 }, current: { mode: "FIXED", cents: 14000 } });
  });

  it("stays quiet when the terms match, including a rate stored with float noise", () => {
    expect(offerRow({ cleanerPayout: 125 }, { offeredCompensation: 125 }).differs).toBeNull();
    expect(offerRow({ pay: { mode: "HOURLY", rateCents: 2500 } }, { offeredPay: { mode: "HOURLY", rateCents: 2500 } }).differs).toBeNull();
    expect(offerRow({ cleanerPayout: 120.1 }, { offeredCompensation: 120.10000000000001 }).differs).toBeNull();
  });

  it("does not flag a house total split by the final team, with an odd cent", () => {
    const house = { offeredCompensation: 33.33, offeredFirstSlotExtraCents: 1, fixedHousePay: { totalCents: 10000, teamSize: 3 } };
    const team = ["first", "second", "third"];
    const job = { cleanerPayout: 100, requiredCleanerCount: 3 };
    expect(offerRow(job, house, "first", team).differs).toBeNull();
    expect(offerRow(job, house, "third", team).differs).toBeNull();
    // The team shrank to two after the offer: both sides re-split the same house total.
    expect(offerRow({ ...job, requiredCleanerCount: 2 }, house, "second", ["first", "second"]).differs).toBeNull();
  });

  it("does not flag when the Job price applies, the terms are unverified or the Job has no cleaner price", () => {
    const direct = { id: "a", cleanerId: "first", source: "MANAGER_DIRECT", isActive: true };
    const rows = (job, assignment, offers = []) => cleanerPayRows({ job: { ...base, ...job }, assignments: [assignment], roster: ["first"], offers });
    expect(rows({ cleanerPayout: 140 }, direct)[0].differs).toBeNull();
    expect(rows({ cleanerPayout: 140 }, { ...direct, source: "IMPORTED" })[0].differs).toBeNull();
    expect(offerRow({ cleanerPayout: 140 }, { offeredCompensation: 125, status: "DECLINED" }).differs).toBeNull();
    expect(offerRow({ pay: { mode: "HOURLY" } }, { offeredCompensation: 125 }).differs).toBeNull();
    expect(offerRow({}, { offeredCompensation: 125 }).differs).toBeNull();
  });

  it("does not flag a legacy offer without saved terms, which follows the Job price", () => {
    expect(offerRow({ schemaVersion: 1, cleanerPayout: 140 }, {}).differs).toBeNull();
  });

  it("compares a direct assignment's saved snapshot like an offer", () => {
    const direct = { id: "a", cleanerId: "first", source: "MANAGER_DIRECT", isActive: true, paySnapshot: { offeredCompensation: 125 } };
    const [row] = cleanerPayRows({ job: { ...base, pay: { mode: "HOURLY", rateCents: 2500 } }, assignments: [direct], roster: ["first"] });
    expect(row.differs).toEqual({ agreed: { mode: "FIXED", cents: 12500 }, current: { mode: "HOURLY", cents: 2500 } });
  });
});
