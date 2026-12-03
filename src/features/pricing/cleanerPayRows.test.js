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
