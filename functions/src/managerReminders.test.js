import { describe, expect, it, vi } from "vitest";
import {
  buildManagerReminder,
  calculateManagerReminder,
  claimReminderDelivery,
  cleanersToRemind,
  isEmptyReminder,
  localDateKey,
  managerReminderPayload,
  managerReminderTypes,
  reminderDeliveryId,
  summarizeManagerReminderDelivery,
  targetDateForReminder,
} from "./managerReminders.js";

const eveningBeforeDst = new Date("2026-03-08T06:30:00.000Z");
const exampleJobs = [
  { id: "assigned", scheduledDate: "2026-03-08", operationalStatus: "ASSIGNED", assignedCleanerId: "cleaner-a" },
  { id: "unassigned", scheduledDate: "2026-03-08", operationalStatus: "UNASSIGNED" },
  { id: "archived", scheduledDate: "2026-03-08", operationalStatus: "UNASSIGNED", archivedAt: {} },
  { id: "completed", scheduledDate: "2026-03-08", operationalStatus: "COMPLETED" },
];

describe("manager reminders", () => {
  it("uses America/Los_Angeles calendar dates across DST", () => {
    expect(localDateKey(eveningBeforeDst)).toBe("2026-03-07");
    expect(targetDateForReminder(managerReminderTypes.TOMORROW_19, eveningBeforeDst)).toBe("2026-03-08");
    expect(targetDateForReminder(managerReminderTypes.TODAY_07, eveningBeforeDst)).toBe("2026-03-07");
  });

  it("counts only current-schedule active Jobs and flags no-cleaner attention", () => {
    const reminder = buildManagerReminder({
      type: managerReminderTypes.TODAY_07,
      now: new Date("2026-03-08T15:00:00.000Z"),
      jobs: exampleJobs,
    });
    expect(reminder).toMatchObject({ targetDate: "2026-03-08", jobCount: 2, attentionCount: 1 });
  });

  it("uses the same read-only calculation for preview and scheduled reminder windows", async () => {
    const loadJobsForScheduledDate = vi.fn().mockResolvedValue(exampleJobs);
    const now = new Date("2026-03-08T15:00:00.000Z");

    const reminder = await calculateManagerReminder({
      type: managerReminderTypes.TODAY_07,
      now,
      loadJobsForScheduledDate,
    });

    expect(loadJobsForScheduledDate).toHaveBeenCalledTimes(2);
    expect(loadJobsForScheduledDate).toHaveBeenNthCalledWith(1, "2026-03-08");
    expect(loadJobsForScheduledDate).toHaveBeenNthCalledWith(2, "2026-03-09");
    expect(reminder).toMatchObject({ targetDate: "2026-03-08", jobCount: 2, attentionCount: 1 });
  });

  it("uses the current rescheduled date and excludes cancelled Jobs", () => {
    const reminder = buildManagerReminder({
      type: managerReminderTypes.TODAY_07,
      now: new Date("2026-03-08T15:00:00.000Z"),
      jobs: [
        { scheduledDate: "2026-03-09", operationalStatus: "UNASSIGNED" },
        { scheduledDate: "2026-03-08", operationalStatus: "CANCELLED" },
      ],
    });

    expect(reminder).toMatchObject({ targetDate: "2026-03-08", jobCount: 0, attentionCount: 0 });
  });

  it("keeps zero-job windows silent and uses separate durable keys", () => {
    const now = new Date("2026-03-08T15:00:00.000Z");
    const today = buildManagerReminder({ type: managerReminderTypes.TODAY_07, jobs: [], now });
    const tomorrow = buildManagerReminder({ type: managerReminderTypes.TOMORROW_19, jobs: [], now });
    expect(today.jobCount).toBe(0);
    expect(reminderDeliveryId("cleanflow-demo", today)).not.toBe(reminderDeliveryId("cleanflow-demo", tomorrow));
  });

  it("allows only one concurrent claim for the same logical delivery across transports", async () => {
    let exists = false;
    let transactionQueue = Promise.resolve();
    const database = {
      runTransaction(work) {
        const result = transactionQueue.then(() => work({
          get: async () => ({ exists }),
          create: () => {
            exists = true;
          },
        }));
        transactionQueue = result.catch(() => undefined);
        return result;
      },
    };
    const input = { database, deliveryReference: { id: "same-window" }, deliveryData: { deliveryProvider: "fcm" } };

    const claims = await Promise.all([
      claimReminderDelivery(input),
      claimReminderDelivery({ ...input, deliveryData: { deliveryProvider: "onesignal" } }),
    ]);

    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it("retains distinct confirmed and ambiguous delivery outcomes for audit history", () => {
    expect(summarizeManagerReminderDelivery({ attempted: 2, delivered: 2, failed: 0 }))
      .toMatchObject({ deliveryStatus: "SENT", hasConfirmedDelivery: true });
    expect(summarizeManagerReminderDelivery({ attempted: 2, delivered: 1, failed: 1 }))
      .toMatchObject({ deliveryStatus: "PARTIAL", hasConfirmedDelivery: true });
    expect(summarizeManagerReminderDelivery({ attempted: 2, delivered: 0, failed: 2 }))
      .toMatchObject({ deliveryStatus: "FAILED", hasConfirmedDelivery: false });
    expect(summarizeManagerReminderDelivery({ attempted: 0, delivered: 0, failed: 0 }))
      .toMatchObject({ deliveryStatus: "NO_ACTIVE_DEVICES", hasConfirmedDelivery: false });
  });

  it("keeps the 19:00 payload unchanged and loads one day only", async () => {
    const reminder = { type: managerReminderTypes.TOMORROW_19, jobCount: 2, attentionCount: 1 };
    expect(managerReminderPayload(reminder, "pt")).toEqual({
      title: "🔔 Amanhã: 2 limpezas",
      body: "1 precisa de atenção. Toque para revisar no CleanFlow.",
      eventType: "MANAGER_REMINDER",
      link: "/",
    });
    expect(managerReminderPayload(reminder, "es").title).toBe("🔔 Mañana: 2 limpiezas");
    expect(managerReminderPayload(reminder, "en").title).toBe("🔔 Tomorrow: 2 cleanings");
    const load = vi.fn().mockResolvedValue([]);
    const built = await calculateManagerReminder({
      type: managerReminderTypes.TOMORROW_19, now: new Date("2026-03-08T15:00:00.000Z"), loadJobsForScheduledDate: load,
    });
    expect(load).toHaveBeenCalledOnce();
    expect(built.tomorrowJobCount).toBeUndefined();
  });

  it("builds the localized morning summary with counts only", () => {
    const reminder = {
      type: managerReminderTypes.TODAY_07, jobCount: 2, attentionCount: 1,
      tomorrowJobCount: 3, tomorrowAttentionCount: 0, toRemindCount: 2,
    };
    expect(managerReminderPayload(reminder, "pt")).toEqual({
      title: "☀️ Hoje: 2 limpezas · Amanhã: 3",
      body: "1 sem cleaner · 2 cleaners para avisar. Toque para revisar.",
      eventType: "MANAGER_REMINDER",
      link: "/",
    });
    expect(managerReminderPayload(reminder, "en")).toMatchObject({
      title: "☀️ Today: 2 cleanings · Tomorrow: 3",
      body: "1 without a cleaner · 2 cleaners to remind. Tap to review.",
    });
    expect(managerReminderPayload(reminder, "es")).toMatchObject({
      title: "☀️ Hoy: 2 limpiezas · Mañana: 3",
      body: "1 sin cleaner · 2 cleaners por avisar. Toca para revisar.",
    });
  });

  it("handles singular, empty days and nothing pending in the morning summary", () => {
    const base = { type: managerReminderTypes.TODAY_07, attentionCount: 0, tomorrowAttentionCount: 0, toRemindCount: 0 };
    const quiet = { ...base, jobCount: 0, tomorrowJobCount: 2 };
    expect(managerReminderPayload(quiet, "pt")).toMatchObject({
      title: "☀️ Hoje: nenhuma limpeza · Amanhã: 2", body: "Tudo organizado. Toque para revisar.",
    });
    expect(managerReminderPayload(quiet, "en")).toMatchObject({
      title: "☀️ Today: none · Tomorrow: 2", body: "Everything is organized. Tap to review.",
    });
    expect(managerReminderPayload(quiet, "es")).toMatchObject({
      title: "☀️ Hoy: ninguna · Mañana: 2", body: "Todo está organizado. Toca para revisar.",
    });
    const single = { ...base, jobCount: 1, tomorrowJobCount: 0, tomorrowAttentionCount: 1, toRemindCount: 1 };
    expect(managerReminderPayload(single, "pt")).toMatchObject({
      title: "☀️ Hoje: 1 limpeza · Amanhã: nenhuma", body: "1 sem cleaner · 1 cleaner para avisar. Toque para revisar.",
    });
    expect(managerReminderPayload(single, "en").title).toBe("☀️ Today: 1 cleaning · Tomorrow: none");
    expect(managerReminderPayload(single, "es").title).toBe("☀️ Hoy: 1 limpieza · Mañana: ninguna");
    expect(managerReminderPayload({ ...base, jobCount: 1, toRemindCount: 1 }, "pt").body)
      .toBe("1 cleaner para avisar. Toque para revisar.");
  });

  it("counts tomorrow and pending cleaner reminders for the morning summary", () => {
    const now = new Date("2026-03-08T15:00:00.000Z");
    const assigned = (extra) => ({ operationalStatus: "ASSIGNED", assignedCleanerIds: ["c1"], ...extra });
    const reminder = buildManagerReminder({
      type: managerReminderTypes.TODAY_07,
      now,
      jobs: [
        assigned({ scheduledDate: "2026-03-08", scheduleRevision: 1, cleanerReminders: { c1: { scheduleRevision: 0 } } }),
        assigned({ scheduledDate: "2026-03-08", scheduleRevision: 1, cleanerReminders: { c1: { scheduleRevision: 1 } } }),
        { scheduledDate: "2026-03-08", operationalStatus: "UNASSIGNED" },
      ],
      tomorrowJobs: [
        assigned({ scheduledDate: "2026-03-09" }),
        assigned({ scheduledDate: "2026-03-09", assignedCleanerIds: ["c1", "c2"], cleanerReminders: { c1: { scheduleRevision: 0 } } }),
        assigned({ scheduledDate: "2026-03-09", cleanerReminders: { c1: { scheduleRevision: 0 } } }),
        { scheduledDate: "2026-03-09", operationalStatus: "OFFERED" },
        { scheduledDate: "2026-03-09", operationalStatus: "UNASSIGNED", archivedAt: {} },
        { scheduledDate: "2026-03-10", operationalStatus: "UNASSIGNED" },
      ],
    });
    expect(reminder).toMatchObject({
      targetDate: "2026-03-08", tomorrowDate: "2026-03-09", jobCount: 3, attentionCount: 1,
      tomorrowJobCount: 4, tomorrowAttentionCount: 1, toRemindCount: 1,
    });
  });

  it("counts each cleaner still to remind, not each Job", () => {
    const team = { operationalStatus: "ASSIGNED", assignedCleanerIds: ["c1", "c2"], scheduledDate: "2026-03-09" };
    expect(cleanersToRemind(team)).toEqual(["c1", "c2"]);
    expect(cleanersToRemind({ ...team, cleanerReminders: { c2: { scheduleRevision: 0 } } })).toEqual(["c1"]);
    expect(cleanersToRemind({ ...team, operationalStatus: "IN_PROGRESS" })).toEqual([]);
    const reminder = buildManagerReminder({
      type: managerReminderTypes.TODAY_07, now: new Date("2026-03-08T15:00:00.000Z"), jobs: [], tomorrowJobs: [team],
    });
    // Tomorrow's cleaners are reminded by the app at 08:00.
    expect(reminder.toRemindCount).toBe(0);
    expect(buildManagerReminder({
      type: managerReminderTypes.TODAY_07, now: new Date("2026-03-09T15:00:00.000Z"), jobs: [team],
    }).toRemindCount).toBe(2);
  });

  it("sends the morning summary when only tomorrow has Jobs and keeps 19:00 rules", () => {
    const morning = { type: managerReminderTypes.TODAY_07, jobCount: 0 };
    expect(isEmptyReminder({ ...morning, tomorrowJobCount: 2 })).toBe(false);
    expect(isEmptyReminder({ ...morning, tomorrowJobCount: 0 })).toBe(true);
    expect(isEmptyReminder({ ...morning, jobCount: 1, tomorrowJobCount: 0 })).toBe(false);
    expect(isEmptyReminder({ type: managerReminderTypes.TOMORROW_19, jobCount: 0, tomorrowJobCount: 3 })).toBe(true);
    expect(isEmptyReminder({ type: managerReminderTypes.TOMORROW_19, jobCount: 2 })).toBe(false);
  });
});
