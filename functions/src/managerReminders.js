import { createHash } from "node:crypto";
import { managerInboxTypes } from "./notificationInboxEvents.js";
import { rosterCleanerIds } from "./offerSlots.js";

export const pilotReminderTimezone = "America/Los_Angeles";
export const managerReminderTypes = {
  TOMORROW_19: "TOMORROW_19",
  TODAY_07: "TODAY_07",
};

const activeReminderStatuses = new Set([
  "UNASSIGNED",
  "OFFERED",
  "ASSIGNED",
  "IN_PROGRESS",
]);

// Morning title parts: today carries the noun, tomorrow is a bare number, and
// an empty day reads as a word ("none") instead of "0".
const enToday = (count) => (count === 0 ? "none" : `${count} ${count === 1 ? "cleaning" : "cleanings"}`);
const ptToday = (count) => (count === 0 ? "nenhuma limpeza" : `${count} ${count === 1 ? "limpeza" : "limpezas"}`);
const esToday = (count) => (count === 0 ? "ninguna" : `${count} ${count === 1 ? "limpieza" : "limpiezas"}`);

const reminderCopy = {
  en: {
    [managerReminderTypes.TOMORROW_19]: (count) => `🔔 Tomorrow: ${count} cleanings`,
    morningTitle: (today, tomorrow) => `☀️ Today: ${enToday(today)} · Tomorrow: ${tomorrow || "none"}`,
    withoutCleaner: (count) => `${count} without a cleaner`,
    toRemind: (count) => `${count} ${count === 1 ? "cleaner" : "cleaners"} to remind`,
    review: "Tap to review.",
    allOrganized: "Everything is organized. Tap to review.",
    attention: (count) => `${count} ${count === 1 ? "needs" : "need"} attention. Tap to review in CleanFlow.`,
    organized: "Everything is organized. Tap to review.",
    unconfirmed: (count) => `${count} not confirmed yet. Tap to review.`,
    remindedTitle: (reached) => (reached ? "🔔 Tomorrow's reminder sent" : "🔔 Tomorrow's reminder: not delivered"),
    reminded: (count) => `${count} ${count === 1 ? "cleaner" : "cleaners"} notified.`,
    notReached: (count) => `${count} without a phone notification: message them on WhatsApp.`,
    followConfirmations: "Tap to see who confirms.",
  },
  pt: {
    [managerReminderTypes.TOMORROW_19]: (count) => `🔔 Amanhã: ${count} limpezas`,
    morningTitle: (today, tomorrow) => `☀️ Hoje: ${ptToday(today)} · Amanhã: ${tomorrow || "nenhuma"}`,
    withoutCleaner: (count) => `${count} sem cleaner`,
    toRemind: (count) => `${count} ${count === 1 ? "cleaner" : "cleaners"} para avisar`,
    review: "Toque para revisar.",
    allOrganized: "Tudo organizado. Toque para revisar.",
    attention: (count) => `${count} ${count === 1 ? "precisa" : "precisam"} de atenção. Toque para revisar no CleanFlow.`,
    organized: "Todas estão organizadas. Toque para revisar.",
    unconfirmed: (count) => `${count} ainda sem confirmação. Toque para revisar.`,
    remindedTitle: (reached) => (reached ? "🔔 Lembrete de amanhã enviado" : "🔔 Lembrete de amanhã: não chegou"),
    reminded: (count) => `${count} ${count === 1 ? "cleaner avisada" : "cleaners avisadas"}.`,
    notReached: (count) => `${count} sem aviso no celular: mande pelo WhatsApp.`,
    followConfirmations: "Toque para acompanhar quem confirma.",
  },
  es: {
    [managerReminderTypes.TOMORROW_19]: (count) => `🔔 Mañana: ${count} limpiezas`,
    morningTitle: (today, tomorrow) => `☀️ Hoy: ${esToday(today)} · Mañana: ${tomorrow || "ninguna"}`,
    withoutCleaner: (count) => `${count} sin cleaner`,
    toRemind: (count) => `${count} ${count === 1 ? "cleaner" : "cleaners"} por avisar`,
    review: "Toca para revisar.",
    allOrganized: "Todo está organizado. Toca para revisar.",
    attention: (count) => `${count} ${count === 1 ? "requiere" : "requieren"} atención. Toca para revisar en CleanFlow.`,
    organized: "Todo está organizado. Toca para revisar.",
    unconfirmed: (count) => `${count} sin confirmar. Toca para revisar.`,
    remindedTitle: (reached) => (reached ? "🔔 Recordatorio de mañana enviado" : "🔔 Recordatorio de mañana: no llegó"),
    reminded: (count) => `${count} ${count === 1 ? "cleaner avisada" : "cleaners avisadas"}.`,
    notReached: (count) => `${count} sin aviso en el celular: escribe por WhatsApp.`,
    followConfirmations: "Toca para ver quién confirma.",
  },
};

function localDateParts(date, timeZone = pilotReminderTimezone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { year: values.year, month: values.month, day: values.day };
}

export function localDateKey(date, timeZone = pilotReminderTimezone) {
  const { year, month, day } = localDateParts(date, timeZone);
  return `${year}-${month}-${day}`;
}

export function addCalendarDays(dateKey, days) {
  const value = new Date(`${dateKey}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function targetDateForReminder(type, now = new Date(), timeZone = pilotReminderTimezone) {
  const currentDate = localDateKey(now, timeZone);
  return type === managerReminderTypes.TOMORROW_19
    ? addCalendarDays(currentDate, 1)
    : currentDate;
}

export function isReminderJob(job, targetDate) {
  return (
    job?.scheduledDate === targetDate &&
    !job?.archivedAt &&
    activeReminderStatuses.has(job?.operationalStatus)
  );
}

export function hasAssignedCleaner(job) {
  if (Array.isArray(job?.assignedCleanerIds)) {
    return job.assignedCleanerIds.some((cleanerId) => typeof cleanerId === "string" && cleanerId);
  }
  return typeof job?.assignedCleanerId === "string" && Boolean(job.assignedCleanerId);
}

/**
 * Cleaners on a Job waiting to start (ASSIGNED) whose manual reminder is
 * missing or belongs to an earlier schedule revision. Keep in sync with
 * jobReminderState in src/features/jobs/cleanerReminderLog.js.
 */
export function cleanersToRemind(job) {
  const cleanerIds = rosterCleanerIds(job);
  if (!cleanerIds.length || job?.operationalStatus !== "ASSIGNED") return [];
  const revision = Number.isInteger(job?.scheduleRevision) && job.scheduleRevision >= 0 ? job.scheduleRevision : 0;
  return cleanerIds.filter((cleanerId) => {
    const record = job?.cleanerReminders?.[cleanerId];
    return !record || typeof record !== "object" || record.scheduleRevision !== revision;
  });
}

/** True when nothing is worth a push: the 07:00 summary also counts tomorrow. */
export function isEmptyReminder(reminder) {
  const tomorrow = reminder?.type === managerReminderTypes.TODAY_07 ? reminder.tomorrowJobCount || 0 : 0;
  return !reminder?.jobCount && !tomorrow;
}

export function buildManagerReminder({ type, jobs, tomorrowJobs = [], now = new Date(), timeZone = pilotReminderTimezone }) {
  const targetDate = targetDateForReminder(type, now, timeZone);
  const scheduledJobs = jobs.filter((job) => isReminderJob(job, targetDate));
  const attentionCount = scheduledJobs.filter((job) => !hasAssignedCleaner(job)).length;
  const reminder = { type, targetDate, timezone: timeZone, jobCount: scheduledJobs.length, attentionCount };
  if (type !== managerReminderTypes.TODAY_07) {
    // Without a cleaner is the bigger problem, so the evening asks for one thing at a time.
    const unconfirmedCount = attentionCount ? 0 : scheduledJobs.filter((job) => job.operationalStatus === "ASSIGNED"
      && rosterCleanerIds(job).some((id) => job.visitConfirmations?.[id]?.scheduleRevision !== (job.scheduleRevision ?? 0))).length;
    return { ...reminder, ...(unconfirmedCount ? { unconfirmedCount } : {}) };
  }

  // The 07:00 morning summary also previews tomorrow and what still needs doing.
  const tomorrowDate = addCalendarDays(targetDate, 1);
  const upcomingJobs = tomorrowJobs.filter((job) => isReminderJob(job, tomorrowDate));
  return {
    ...reminder,
    tomorrowDate,
    tomorrowJobCount: upcomingJobs.length,
    tomorrowAttentionCount: upcomingJobs.filter((job) => !hasAssignedCleaner(job)).length,
    // The app itself reminds tomorrow's cleaners an hour later.
    toRemindCount: scheduledJobs.reduce((total, job) => total + cleanersToRemind(job).length, 0),
  };
}

/**
 * Shared reminder calculation boundary for scheduled delivery and developer
 * preview. The loader is read-only; delivery and idempotency stay outside it.
 */
export async function calculateManagerReminder({
  type,
  now = new Date(),
  timeZone = pilotReminderTimezone,
  loadJobsForScheduledDate,
}) {
  const targetDate = targetDateForReminder(type, now, timeZone);
  const jobs = await loadJobsForScheduledDate(targetDate);
  const tomorrowJobs = type === managerReminderTypes.TODAY_07
    ? await loadJobsForScheduledDate(addCalendarDays(targetDate, 1))
    : [];
  return buildManagerReminder({ type, jobs, tomorrowJobs, now, timeZone });
}

export function managerReminderPayload(reminder, language = "pt") {
  const copy = reminderCopy[language] || reminderCopy.pt;
  if (reminder.type === managerInboxTypes.reminded) {
    const { reached, notReached } = reminder;
    return {
      title: copy.remindedTitle(reached),
      body: [reached && copy.reminded(reached), notReached ? copy.notReached(notReached) : copy.followConfirmations]
        .filter(Boolean).join(" "),
      eventType: "MANAGER_REMINDER",
      link: "/",
    };
  }
  if (reminder.type === managerReminderTypes.TODAY_07) {
    const withoutCleaner = (reminder.attentionCount || 0) + (reminder.tomorrowAttentionCount || 0);
    const todos = [
      withoutCleaner ? copy.withoutCleaner(withoutCleaner) : null,
      reminder.toRemindCount ? copy.toRemind(reminder.toRemindCount) : null,
    ].filter(Boolean);
    return {
      title: copy.morningTitle(reminder.jobCount, reminder.tomorrowJobCount || 0),
      body: todos.length ? `${todos.join(" · ")}. ${copy.review}` : copy.allOrganized,
      eventType: "MANAGER_REMINDER",
      link: "/",
    };
  }
  return {
    title: copy[reminder.type](reminder.jobCount),
    body: reminder.attentionCount ? copy.attention(reminder.attentionCount)
      : reminder.unconfirmedCount ? copy.unconfirmed(reminder.unconfirmedCount) : copy.organized,
    eventType: "MANAGER_REMINDER",
    link: "/",
  };
}

export function reminderDeliveryId(organizationId, reminder) {
  return createHash("sha256")
    .update(`${organizationId}:${reminder.targetDate}:${reminder.type}`)
    .digest("hex");
}

/**
 * Separates confirmed provider results from an unknown provider outcome. The
 * caller still sends at most once because FCM cannot supply an idempotency key.
 */
export function summarizeManagerReminderDelivery({ attempted = 0, delivered = 0, failed = 0, deliveryStatus, unknownDevices = 0 }) {
  if (attempted === 0) {
    return { deliveryStatus: "NO_ACTIVE_DEVICES", hasConfirmedDelivery: false };
  }

  if (delivered === attempted) {
    return { deliveryStatus: "SENT", hasConfirmedDelivery: true };
  }

  if (delivered > 0) {
    return {
      deliveryStatus: "PARTIAL",
      hasConfirmedDelivery: true,
      failureSummary: "Some manager devices did not confirm FCM delivery.",
    };
  }

  if (deliveryStatus === "UNKNOWN" || unknownDevices > 0 || delivered === null || failed === null) {
    return { deliveryStatus: "UNKNOWN", hasConfirmedDelivery: false, failureSummary: "FCM request outcome was not confirmed." };
  }

  return {
    deliveryStatus: "FAILED",
    hasConfirmedDelivery: false,
    failureSummary: "No manager device confirmed FCM delivery.",
  };
}

/**
 * Atomically claims one logical delivery window. A caller only sends after a
 * successful claim, so scheduler retries cannot create duplicate manager pushes.
 */
export async function claimReminderDelivery({ database, deliveryReference, deliveryData }) {
  return database.runTransaction(async (transaction) => {
    const existing = await transaction.get(deliveryReference);
    if (existing.exists) return false;

    transaction.create(deliveryReference, deliveryData);
    return true;
  });
}
