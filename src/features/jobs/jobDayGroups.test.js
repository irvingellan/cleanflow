import { describe, expect, it } from "vitest";
import { groupJobsByDay } from "./jobDayGroups.js";

const open = (id, scheduledDate, scheduledStart = "09:00") => ({ id, scheduledDate, scheduledStart, operationalStatus: "ASSIGNED" });
const done = (id, scheduledDate, scheduledStart, completedAt) => ({
  id, scheduledDate, scheduledStart, operationalStatus: "COMPLETED",
  completedAt: completedAt && { toMillis: () => Date.parse(completedAt) },
});
const summary = (jobs) => groupJobsByDay(jobs).map((group) => [group.date, group.isCompleted, group.jobs.map(({ id }) => id)]);

describe("groupJobsByDay", () => {
  it("writes each day once and keeps the order it receives", () => {
    expect(summary([open("a", "2026-12-23"), open("b", "2026-12-23", "11:00"), open("c", "2026-12-24")])).toEqual([
      ["2026-12-23", false, ["a", "b"]],
      ["2026-12-24", false, ["c"]],
    ]);
  });

  it("keeps services without a date together", () => {
    expect(summary([open("a", ""), open("b", undefined), open("c", "2026-12-24")])).toEqual([
      ["", false, ["a", "b"]],
      ["2026-12-24", false, ["c"]],
    ]);
  });

  it("places finished work on the day it was finished, in Pacific time, apart from open work of that day", () => {
    expect(summary([
      open("open", "2026-12-23"),
      // 06:30 UTC on the 24th is still the evening of the 23rd for the business.
      done("late", "2026-12-23", "14:00", "2026-12-24T06:30:00Z"),
      done("early", "2026-12-20", "09:00", "2026-12-23T20:00:00Z"),
      done("before", "2026-12-22", "09:00", "2026-12-22T20:00:00Z"),
    ])).toEqual([
      ["2026-12-23", false, ["open"]],
      ["2026-12-23", true, ["early", "late"]],
      ["2026-12-22", true, ["before"]],
    ]);
  });

  it("uses the scheduled day of finished work that has no completion time", () => {
    expect(summary([done("legacy", "2026-08-20", "10:00", null)])).toEqual([["2026-08-20", true, ["legacy"]]]);
  });

  it("gives every group its own key", () => {
    const keys = groupJobsByDay([open("a", "2026-12-23"), done("b", "2026-12-23", "09:00", "2026-12-23T20:00:00Z")]).map(({ key }) => key);
    expect(new Set(keys).size).toBe(2);
  });
});
