import { describe, expect, it } from "vitest";
import { planCleanerJobInboxEvents } from "./cleanerNotificationEvents.js";

const free = { schemaVersion: 2, operationalStatus: "UNASSIGNED", assignedCleanerIds: [] };
const taken = (noticeGroup, cleanerIds = ["cleaner-a"]) => ({
  ...free, operationalStatus: "ASSIGNED", assignedCleanerIds: cleanerIds, ...(noticeGroup && { noticeGroup }),
});
const archivedAt = { seconds: 1, nanoseconds: 0 };

describe("services the manager changes together", () => {
  it("tells the cleaner once, with how many services there are", () => {
    expect(planCleanerJobInboxEvents(free, taken({ id: "group-1", counts: { "cleaner-a": 7 } })))
      .toEqual([{ cleanerId: "cleaner-a", type: "ASSIGNED", serviceCount: 7 }]);
    expect(planCleanerJobInboxEvents(free, taken({ id: "group-1", counts: { "cleaner-a": 0 } }))).toEqual([]);
  });

  it("does the same when they are cancelled together", () => {
    const before = taken({ id: "group-1", counts: { "cleaner-a": 7 } });
    const cancelled = (count) => ({ ...before, archivedAt, noticeGroup: { id: "group-2", counts: { "cleaner-a": count } } });
    expect(planCleanerJobInboxEvents(before, cancelled(6)))
      .toEqual([{ cleanerId: "cleaner-a", type: "CANCELLED", serviceCount: 6 }]);
    expect(planCleanerJobInboxEvents(before, cancelled(0))).toEqual([]);
  });

  it("speaks again about one of those services when it changes later on its own", () => {
    const quiet = taken({ id: "group-1", counts: { "cleaner-a": 0 } });
    expect(planCleanerJobInboxEvents(quiet, { ...quiet, archivedAt })).toEqual([{ cleanerId: "cleaner-a", type: "CANCELLED" }]);
    expect(planCleanerJobInboxEvents({ ...quiet, scheduledDate: "2027-01-05" }, { ...quiet, scheduledDate: "2027-01-06" }))
      .toEqual([{ cleanerId: "cleaner-a", type: "RESCHEDULED" }]);
  });

  it("never silences a cleaner the group does not name, nor a marker it cannot read", () => {
    expect(planCleanerJobInboxEvents(free, taken({ id: "group-1", counts: { "cleaner-a": 0 } }, ["cleaner-a", "cleaner-b"])))
      .toEqual([{ cleanerId: "cleaner-b", type: "ASSIGNED" }]);
    for (const broken of [{ id: "group-1" }, { id: "group-1", counts: { "cleaner-a": "0" } }, { id: "group-1", counts: { "cleaner-a": 1.5 } },
      { counts: { "cleaner-a": 0 } }, "group-1"]) {
      expect(planCleanerJobInboxEvents(free, taken(broken))).toEqual([{ cleanerId: "cleaner-a", type: "ASSIGNED" }]);
    }
  });
});
