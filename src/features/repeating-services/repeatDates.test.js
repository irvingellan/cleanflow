import { describe, expect, it } from "vitest";
import {
  defaultRepeatMonths, maxRepeatServices, nextRepeatDates, normalizeRepeat, repeatDates, repeatPlan, repeatRule, repeatUntil,
} from "./repeatDates.js";

const tuesday = "2027-01-05";
const dates = (rule, start, until) => repeatDates(rule, { start, until }).dates;

describe("the rule of a repetition", () => {
  it("always keeps the weekday of the first service, Monday first", () => {
    expect(repeatRule("WEEKLY", tuesday)).toEqual({ frequency: "WEEKLY", weekdays: [2] });
    expect(repeatRule("EVERY_2_WEEKS", tuesday, [0, 5, 1, 5])).toEqual({ frequency: "EVERY_2_WEEKS", weekdays: [1, 2, 5, 0] });
  });

  it("repeats by month on the same weekday of the month, and the fifth one means the last", () => {
    expect(repeatRule("MONTHLY", "2027-01-12", [1, 2])).toEqual({ frequency: "MONTHLY", weekdays: [2], weekOfMonth: 2 });
    expect(repeatRule("MONTHLY", "2027-01-29")).toEqual({ frequency: "MONTHLY", weekdays: [5], weekOfMonth: -1 });
  });

  it("needs a real day and a known frequency", () => {
    for (const [frequency, start] of [["WEEKLY", ""], ["WEEKLY", "2027-02-30"], ["DAILY", tuesday], ["", tuesday]]) {
      expect(repeatRule(frequency, start)).toBeNull();
    }
  });
});

describe("the days of a repetition", () => {
  it("repeats every week, also from one year to the next", () => {
    expect(dates(repeatRule("WEEKLY", "2026-12-22"), "2026-12-22", "2027-01-12"))
      .toEqual(["2026-12-22", "2026-12-29", "2027-01-05", "2027-01-12"]);
  });

  it("covers several weekdays and starts on the first service, not before it", () => {
    expect(dates(repeatRule("WEEKLY", "2027-01-06", [1, 5]), "2027-01-06", "2027-01-15"))
      .toEqual(["2027-01-06", "2027-01-08", "2027-01-11", "2027-01-13", "2027-01-15"]);
  });

  it("skips whole weeks, which start on Monday", () => {
    expect(dates(repeatRule("EVERY_2_WEEKS", "2027-01-08", [2]), "2027-01-08", "2027-02-05"))
      .toEqual(["2027-01-08", "2027-01-19", "2027-01-22", "2027-02-02", "2027-02-05"]);
    expect(dates(repeatRule("EVERY_3_WEEKS", "2027-01-09", [0]), "2027-01-09", "2027-02-01"))
      .toEqual(["2027-01-09", "2027-01-10", "2027-01-30", "2027-01-31"]);
    expect(dates(repeatRule("EVERY_4_WEEKS", tuesday), tuesday, "2027-03-02")).toEqual([tuesday, "2027-02-02", "2027-03-02"]);
  });

  it("finds the second Tuesday and the last Friday of each month", () => {
    expect(dates(repeatRule("MONTHLY", "2027-01-12"), "2027-01-12", "2027-04-30"))
      .toEqual(["2027-01-12", "2027-02-09", "2027-03-09", "2027-04-13"]);
    expect(dates(repeatRule("MONTHLY", "2026-10-30"), "2026-10-30", "2027-02-28"))
      .toEqual(["2026-10-30", "2026-11-27", "2026-12-25", "2027-01-29", "2027-02-26"]);
  });

  it("does not lose or repeat a day when the clocks change", () => {
    expect(dates(repeatRule("WEEKLY", "2027-03-07"), "2027-03-07", "2027-03-28"))
      .toEqual(["2027-03-07", "2027-03-14", "2027-03-21", "2027-03-28"]);
    expect(dates(repeatRule("WEEKLY", "2026-10-25"), "2026-10-25", "2026-11-08")).toEqual(["2026-10-25", "2026-11-01", "2026-11-08"]);
  });

  it("stops at the most services one action creates, and says so", () => {
    const rule = repeatRule("WEEKLY", "2027-01-04", [1, 2, 3, 4, 5]);
    const long = repeatDates(rule, { start: "2027-01-04", until: "2027-07-04" });
    expect(long.dates).toHaveLength(maxRepeatServices);
    expect(long.isCut).toBe(true);
    expect(repeatDates(rule, { start: "2027-01-04", until: "2027-01-08" })).toMatchObject({ isCut: false });
  });

  it("has nothing to show without a rule or a valid end", () => {
    expect(repeatDates(null, { start: tuesday, until: "2027-02-05" })).toEqual({ dates: [], isCut: false });
    expect(repeatDates(repeatRule("WEEKLY", tuesday), { start: tuesday, until: "" })).toEqual({ dates: [], isCut: false });
  });

  it("goes on from the last one with the same weeks", () => {
    const every2 = { frequency: "EVERY_2_WEEKS", weekdays: [2, 5] };
    expect(nextRepeatDates(every2, { last: "2027-02-05", until: "2027-03-05" }).dates)
      .toEqual(["2027-02-16", "2027-02-19", "2027-03-02", "2027-03-05"]);
    expect(nextRepeatDates({ frequency: "MONTHLY", weekdays: [2], weekOfMonth: 2 }, { last: "2027-04-13", until: "2027-06-30" }).dates)
      .toEqual(["2027-05-11", "2027-06-08"]);
  });

  it("does not go back to the days that passed since the last one", () => {
    expect(nextRepeatDates({ frequency: "EVERY_2_WEEKS", weekdays: [2] }, { last: "2027-01-05", until: "2027-03-05", today: "2027-02-02" }).dates)
      .toEqual(["2027-02-02", "2027-02-16", "2027-03-02"]);
  });
});

describe("how far ahead", () => {
  it("counts whole months and never leaves the calendar", () => {
    expect(repeatUntil(tuesday, 2)).toBe("2027-03-05");
    expect(repeatUntil("2026-12-31", 2)).toBe("2027-02-28");
    expect(repeatUntil("2027-08-31", 6)).toBe("2028-02-29");
    expect(repeatUntil("", 2)).toBe("");
  });

  it("suggests more time for what happens less often", () => {
    expect(["WEEKLY", "EVERY_2_WEEKS", "EVERY_4_WEEKS", "MONTHLY"].map(defaultRepeatMonths)).toEqual([2, 3, 3, 6]);
  });
});

describe("the marker saved on each service", () => {
  const saved = { seriesId: "first", frequency: "MONTHLY", weekdays: [2], weekOfMonth: 2 };

  it("reads a complete marker, with the last day when it has one", () => {
    expect(normalizeRepeat(saved)).toEqual(saved);
    expect(normalizeRepeat({ ...saved, endsOn: "2027-06-08", other: 1 })).toEqual({ ...saved, endsOn: "2027-06-08" });
    expect(normalizeRepeat({ ...saved, endsOn: "soon" })).toEqual(saved);
  });

  it("ignores a marker it cannot trust", () => {
    for (const broken of [undefined, null, "WEEKLY", {}, { ...saved, seriesId: "" }, { ...saved, frequency: "DAILY" },
      { ...saved, weekdays: [] }, { ...saved, weekdays: [7] }, { ...saved, weekdays: "2" }, { ...saved, weekOfMonth: undefined },
      { ...saved, weekOfMonth: 5 }]) {
      expect(normalizeRepeat(broken)).toBeNull();
    }
  });
});

describe("the plan before creating", () => {
  const house = [
    { id: "same-day", scheduledDate: "2027-01-12", operationalStatus: "ASSIGNED" },
    { id: "deleted", scheduledDate: "2027-01-19", operationalStatus: "UNASSIGNED", archivedAt: true },
    { id: "done", scheduledDate: "2027-01-26", operationalStatus: "COMPLETED" },
    { id: "cancelled", scheduledDate: tuesday, operationalStatus: "CANCELLED" },
  ];
  const days = [tuesday, "2027-01-12", "2027-01-19", "2027-01-26"];

  it("leaves out a day this house already has a service on, until she marks it", () => {
    const plan = repeatPlan(days, { houseJobs: house });
    expect(plan.map(({ date, isSelected }) => [date, isSelected])).toEqual([
      [tuesday, true], ["2027-01-12", false], ["2027-01-19", true], ["2027-01-26", false],
    ]);
    expect(plan[1].existing.id).toBe("same-day");
    expect(repeatPlan(days, { houseJobs: house, choices: { "2027-01-12": true, "2027-01-19": false } }).map(({ isSelected }) => isSelected))
      .toEqual([true, true, false, false]);
  });
});
