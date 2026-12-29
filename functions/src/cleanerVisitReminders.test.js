import { describe, expect, it, vi } from "vitest";
import { computeAgendaEntries } from "./cleanerAgenda.js";
import { groupVisitJobs, runVisitReminders } from "./cleanerVisitReminders.js";
import { assertVisit } from "./jobScheduleResponseService.js";
import { buildManagerReminder, managerReminderPayload } from "./managerReminders.js";
import { validVisitJob } from "./notificationInbox.js";

const targetDate = "2026-12-29";
const job = (overrides = {}) => ({
  id: "job", schemaVersion: 2, operationalStatus: "ASSIGNED", scheduledDate: targetDate, assignedCleanerIds: ["a"], ...overrides,
});

describe("tomorrow's reminder for the cleaners", () => {
  it("groups the services by cleaner and leaves out what is not waiting to start", () => {
    expect(Object.fromEntries(groupVisitJobs([
      job({ id: "one", assignedCleanerIds: ["a", "b"] }), job({ id: "two" }),
      job({ id: "archived", archivedAt: 1 }), job({ id: "moved", scheduledDate: "2026-12-30" }),
      job({ id: "started", startedAt: 1 }), job({ id: "open", operationalStatus: "OFFERED", assignedCleanerIds: [] }),
    ], targetDate))).toEqual({ a: ["one", "two"], b: ["one"] });
  });

  function runner(outcomes) {
    const items = new Map();
    const recorded = [];
    const warn = vi.fn();
    const run = (jobs, mode = "enabled") => runVisitReminders({
      jobs, targetDate, organizationId: "org", mode, logger: { warn },
      create: async (event) => !items.has(event.eventId) && Boolean(items.set(event.eventId, event)),
      deliver: async (cleanerId) => outcomes[cleanerId]?.() ?? { skipped: "NO_ACTIVE_DEVICES" },
      record: async (cleanerId, ids) => { recorded.push([cleanerId, ids]); },
    });
    return { run, items, recorded, warn };
  }

  it("sends one reminder per cleaner and day, keeps going after a failure and never repeats", async () => {
    const { run, items, recorded, warn } = runner({
      a: () => { throw new Error("Synthetic Cleaner could not be reached"); },
      b: () => ({ acceptedByFcmDevices: 1 }),
      d: () => ({ acceptedByFcmDevices: null, deliveryStatus: "UNKNOWN" }),
    });
    const jobs = [job({ id: "one", assignedCleanerIds: ["a", "b", "c", "d"] }), job({ id: "two", assignedCleanerIds: ["b"] })];
    expect(await run(jobs)).toEqual({ jobCount: 2, reached: 1, missed: ["a", "c", "d"] });
    expect(items.size).toBe(4);
    expect([...items.values()][1]).toMatchObject({ type: "VISIT_TOMORROW", cleanerId: "b", targetDate, jobIds: ["one", "two"] });
    // Only a phone that accepted the notice counts as reminded.
    expect(recorded).toEqual([["b", ["one", "two"]]]);
    expect(await run(jobs)).toBeNull();
    expect(recorded).toHaveLength(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("Synthetic Cleaner");
  });

  it("stays silent without a service tomorrow or with notifications off", async () => {
    const { run, items } = runner({});
    expect(await run([job({ scheduledDate: "2026-12-30" })])).toBeNull();
    expect(await run([job()], "disabled")).toBeNull();
    expect(items.size).toBe(0);
  });

  it("does not send a reminder for a service that moved, ended, was archived or changed hands", () => {
    expect(validVisitJob(job(), "org", "a", targetDate)).toBe(true);
    for (const patch of [
      { assignedCleanerIds: ["b"] }, { scheduledDate: "2026-12-30" }, { operationalStatus: "COMPLETED" },
      { archivedAt: 1 }, { startedAt: 1 }, { organizationId: "other" },
    ]) expect(validVisitJob(job(patch), "org", "a", targetDate)).toBe(false);
  });
});

describe("a cleaner confirms her visit", () => {
  const check = (patch, revision = 0) => () => assertVisit(job(patch), "org", "a", revision, "2026-12-28");

  it("accepts a service of today or tomorrow at its current time", () => {
    expect(check({})).not.toThrow();
    expect(check({ scheduledDate: "2026-12-28" })).not.toThrow();
    expect(check({ scheduleRevision: 2 }, 2)).not.toThrow();
  });

  it.each([
    ["another time", { scheduleRevision: 2 }], ["another cleaner", { assignedCleanerIds: ["b"] }],
    ["another company", { organizationId: "other" }], ["a day further away", { scheduledDate: "2026-12-31" }],
    ["a day in the past", { scheduledDate: "2026-12-27" }], ["finished work", { operationalStatus: "COMPLETED" }],
    ["started work", { startedAt: 1 }], ["a cancelled service", { archivedAt: 1 }],
  ])("refuses %s", (_, patch) => {
    expect(check(patch)).toThrow(expect.objectContaining({ details: { reason: "stale-schedule" } }));
  });

  it("asks for the answer to a new time first", () => {
    const scheduleConfirmation = { revision: 1, byCleaner: { a: { state: "PENDING", assignmentId: null } } };
    expect(check({ scheduleRevision: 1, scheduleConfirmation }, 1)).toThrow();
  });

  it("shows the confirmation only while the service keeps its time", () => {
    const visitConfirmed = (patch) => computeAgendaEntries({
      organizationId: "org", jobId: "job", job: job({ visitConfirmations: { a: { scheduleRevision: 0 } }, ...patch }),
    }).get("a").visitConfirmed;
    expect(visitConfirmed()).toBe(true);
    expect(visitConfirmed({ scheduleRevision: 1 })).toBe(false);
    expect(visitConfirmed({ visitConfirmations: undefined })).toBe(false);
  });
});

describe("what the manager hears", () => {
  const evening = (jobs) => buildManagerReminder({ type: "TOMORROW_19", now: new Date("2026-12-29T03:00:00Z"), jobs });
  const confirmed = { visitConfirmations: { a: { scheduleRevision: 0 } } };

  it("counts at 19:00 the services still without a confirmation, only when every one has a cleaner", () => {
    expect(evening([job(), job(confirmed), job({ assignedCleanerIds: ["a", "b"], ...confirmed })]).unconfirmedCount).toBe(2);
    expect(evening([job(confirmed)])).not.toHaveProperty("unconfirmedCount");
    expect(evening([job(), job({ operationalStatus: "UNASSIGNED", assignedCleanerIds: [] })])).not.toHaveProperty("unconfirmedCount");
  });

  it("says it in the three languages", () => {
    const body = (reminder, language) => managerReminderPayload(reminder, language).body;
    expect(["pt", "en", "es"].map((language) => body(evening([job()]), language))).toEqual([
      "1 ainda sem confirmação. Toque para revisar.", "1 not confirmed yet. Tap to review.", "1 sin confirmar. Toca para revisar.",
    ]);
  });

  it("sends only counts about the reminder, and never says it was sent when nobody got it", () => {
    const payload = (reached, notReached, language = "pt") => managerReminderPayload({
      type: "CLEANERS_REMINDED", reached, notReached, summary: { names: ["Synthetic Cleaner"] },
    }, language);
    expect(payload(3, 0)).toMatchObject({ title: "🔔 Lembrete de amanhã enviado", body: "3 cleaners avisadas. Toque para acompanhar quem confirma." });
    expect(payload(1, 1).body).toBe("1 cleaner avisada. 1 sem aviso no celular: mande pelo WhatsApp.");
    expect(payload(0, 2)).toMatchObject({ title: "🔔 Lembrete de amanhã: não chegou", body: "2 sem aviso no celular: mande pelo WhatsApp." });
    expect(payload(1, 0, "en").body).toBe("1 cleaner notified. Tap to see who confirms.");
    expect(payload(2, 1, "es").body).toBe("2 cleaners avisadas. 1 sin aviso en el celular: escribe por WhatsApp.");
    expect(JSON.stringify(payload(1, 1))).not.toContain("Synthetic Cleaner");
  });
});
