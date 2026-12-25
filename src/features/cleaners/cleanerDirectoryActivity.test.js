import { describe, expect, it } from "vitest";
import { buildCleanerActivity, nextServiceLabel, timeOffLabel, weekLabel } from "./cleanerDirectoryActivity.js";

const today = "2026-12-04";
const week = { start: "2026-11-30", end: "2026-12-06" };

describe("buildCleanerActivity", () => {
  it("counts this week's services and finds the next open one per cleaner", () => {
    const jobs = [
      { id: "done", scheduledDate: "2026-12-01", operationalStatus: "COMPLETED", assignedCleanerIds: ["a"] },
      { id: "later", scheduledDate: "2026-12-05", scheduledStart: "13:00", operationalStatus: "ASSIGNED", assignedCleanerIds: ["a", "b"], propertyName: "House 2" },
      { id: "first", scheduledDate: "2026-12-05", scheduledStart: "09:00", operationalStatus: "ASSIGNED", assignedCleanerId: "a", propertyName: "House 1" },
      { id: "next-week", scheduledDate: "2026-12-09", operationalStatus: "ASSIGNED", assignedCleanerIds: ["b"] },
      { id: "cancelled", scheduledDate: "2026-12-04", operationalStatus: "ASSIGNED", assignedCleanerIds: ["b"], archivedAt: { seconds: 1 } },
      { id: "too-far", scheduledDate: "2026-12-30", operationalStatus: "ASSIGNED", assignedCleanerIds: ["c"] },
    ];
    const activity = buildCleanerActivity({ jobs, today, week });

    expect(activity.get("a")).toMatchObject({ weekCount: 3, next: { jobId: "first", propertyName: "House 1" } });
    expect(activity.get("b")).toMatchObject({ weekCount: 1, next: { jobId: "later" } });
    expect(activity.get("c")).toMatchObject({ weekCount: 0, next: null });
  });

  it("keeps the earliest time off that has not ended and is within two weeks", () => {
    const blocks = [
      { cleanerId: "a", startDate: "2026-12-10", endDate: "2026-12-12" },
      { cleanerId: "a", startDate: "2026-12-03", endDate: "2026-12-06" },
      { cleanerId: "b", startDate: "2026-12-01", endDate: "2026-12-02" },
      { cleanerId: "c", startDate: "2027-01-10", endDate: "2027-01-12" },
    ];
    const activity = buildCleanerActivity({ blocks, today, week });

    expect(activity.get("a").off).toMatchObject({ startDate: "2026-12-03", endDate: "2026-12-06" });
    expect(activity.has("b")).toBe(false);
    expect(activity.has("c")).toBe(false);
  });
});

describe("activity labels", () => {
  it("names today, tomorrow, the time and the house", () => {
    expect(nextServiceLabel({ scheduledDate: today, scheduledStart: "09:00", propertyName: "House 1" }, today, "en"))
      .toBe("Next: Today · 9:00\u00a0AM · House 1");
    expect(nextServiceLabel({ scheduledDate: "2026-12-05", scheduledStart: "", propertyName: "" }, today, "pt"))
      .toBe("Próximo: Amanhã");
    expect(nextServiceLabel(null, today, "pt")).toBe("Nada marcado nas próximas 2 semanas");
  });

  it("counts services in each language", () => {
    expect(weekLabel(0, "pt")).toBe("Nenhum serviço esta semana");
    expect(weekLabel(1, "en")).toBe("1 job this week");
    expect(weekLabel(4, "es")).toBe("4 servicios esta semana");
  });

  it("says whether the time off is now or later", () => {
    expect(timeOffLabel({ startDate: "2026-12-03", endDate: today }, today, "pt")).toBe("De folga hoje");
    expect(timeOffLabel({ startDate: "2026-12-03", endDate: "2026-12-08" }, today, "en")).toMatch(/^Off until Dec 8$/);
    expect(timeOffLabel({ startDate: today, endDate: today, startTime: "09:00", endTime: "12:00" }, today, "en"))
      .toBe("Unavailable today 9:00\u00a0AM–12:00\u00a0PM");
    expect(timeOffLabel({ startDate: "2026-12-05", endDate: "2026-12-05" }, today, "pt")).toBe("Folga amanhã");
  });
});
