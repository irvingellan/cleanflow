import { describe, expect, it } from "vitest";
import { canRecordWorkedTime, workedTimeCompletesJob } from "./workedTimeGate.js";

const today = "2026-12-23";
const service = (operationalStatus, scheduledDate = today) => ({ operationalStatus, scheduledDate });

describe("who can save hours, and when", () => {
  it("lets the manager type the hours from the service day on, without waiting for the cleaner", () => {
    expect(canRecordWorkedTime(service("ASSIGNED", "2026-12-22"), null, { manager: true, today })).toBe(true);
    expect(canRecordWorkedTime(service("ASSIGNED"), null, { manager: true, today })).toBe(true);
    // A checklist the cleaner opened and never sent does not hold the manager either.
    expect(canRecordWorkedTime(service("ASSIGNED"), "DRAFT", { manager: true, today })).toBe(true);
  });

  it("keeps a service that has not happened yet closed for everybody", () => {
    expect(canRecordWorkedTime(service("ASSIGNED", "2026-12-24"), null, { manager: true, today })).toBe(false);
    for (const scheduledDate of [undefined, null, "", "23/12/2026", 20261223]) {
      expect(canRecordWorkedTime({ operationalStatus: "ASSIGNED", scheduledDate }, null, { manager: true, today })).toBe(false);
    }
    expect(canRecordWorkedTime(service("ASSIGNED", "2026-12-22"), null, { manager: true })).toBe(false);
  });

  it("does not open a service without a cleaner or a cancelled one", () => {
    for (const status of ["UNASSIGNED", "OFFERED", "CANCELLED", undefined]) {
      expect(canRecordWorkedTime(service(status, "2026-12-01"), null, { manager: true, today })).toBe(false);
      expect(canRecordWorkedTime(service(status, "2026-12-01"), "READY_FOR_REVIEW")).toBe(false);
    }
  });

  it("asks the cleaner for the same as before: work started or the checklist sent", () => {
    expect(canRecordWorkedTime(service("ASSIGNED", "2026-12-22"), null, { today })).toBe(false);
    expect(canRecordWorkedTime(service("ASSIGNED", "2026-12-22"), "DRAFT", { today })).toBe(false);
    for (const status of ["READY_FOR_REVIEW", "APPROVED", "LOCKED", "FINALIZED"]) {
      expect(canRecordWorkedTime(service("ASSIGNED", "2026-12-24"), status)).toBe(true);
    }
    expect(canRecordWorkedTime(service("IN_PROGRESS", "2026-12-24"))).toBe(true);
    expect(canRecordWorkedTime(service("COMPLETED", "2026-12-24"))).toBe(true);
  });
});

describe("when saving the hours also completes the service", () => {
  it("closes a service whose day arrived and that has no checklist", () => {
    expect(workedTimeCompletesJob(service("ASSIGNED"), null, today)).toBe(true);
    expect(workedTimeCompletesJob(service("ASSIGNED", "2026-12-22"), undefined, today)).toBe(true);
    expect(workedTimeCompletesJob(service("IN_PROGRESS", "2026-12-22"), null, today)).toBe(true);
  });

  it("leaves any checklist to its own way of finishing", () => {
    for (const status of ["DRAFT", "READY_FOR_REVIEW", "APPROVED", "ABANDONED"]) {
      expect(workedTimeCompletesJob(service("ASSIGNED"), status, today)).toBe(false);
    }
  });

  it("never closes a future, already completed or unassigned service", () => {
    expect(workedTimeCompletesJob(service("ASSIGNED", "2026-12-24"), null, today)).toBe(false);
    for (const status of ["COMPLETED", "UNASSIGNED", "OFFERED", "CANCELLED"]) {
      expect(workedTimeCompletesJob(service(status, "2026-12-22"), null, today)).toBe(false);
    }
  });
});
