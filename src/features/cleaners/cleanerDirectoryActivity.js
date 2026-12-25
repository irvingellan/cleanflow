import { rosterCleanerIds } from "../jobs/offerSlots.js";
import { formatServiceTime } from "../../lib/presentation.js";

const dayMs = 86_400_000;
const localeByLanguage = { en: "en-US", pt: "pt-BR", es: "es-ES" };

/** How far ahead the list looks for the next service and the next time off. */
export const activityLookaheadDays = 14;

const messages = {
  en: {
    weekNone: "No jobs this week",
    weekOne: "1 job this week",
    weekMany: "{count} jobs this week",
    next: "Next: {when}",
    noNext: "Nothing scheduled in the next 2 weeks",
    today: "Today",
    tomorrow: "Tomorrow",
    offToday: "Off today",
    offUntil: "Off until {date}",
    offTodayHours: "Unavailable today {from}–{to}",
    offOn: "Off {date}",
    offRange: "Off {from} – {to}",
    offOnHours: "Unavailable {date} {from}–{to}",
  },
  pt: {
    weekNone: "Nenhum serviço esta semana",
    weekOne: "1 serviço esta semana",
    weekMany: "{count} serviços esta semana",
    next: "Próximo: {when}",
    noNext: "Nada marcado nas próximas 2 semanas",
    today: "Hoje",
    tomorrow: "Amanhã",
    offToday: "De folga hoje",
    offUntil: "De folga até {date}",
    offTodayHours: "Indisponível hoje {from}–{to}",
    offOn: "Folga {date}",
    offRange: "Folga {from} – {to}",
    offOnHours: "Indisponível {date} {from}–{to}",
  },
  es: {
    weekNone: "Ningún servicio esta semana",
    weekOne: "1 servicio esta semana",
    weekMany: "{count} servicios esta semana",
    next: "Próximo: {when}",
    noNext: "Nada programado en las próximas 2 semanas",
    today: "Hoy",
    tomorrow: "Mañana",
    offToday: "Libre hoy",
    offUntil: "Libre hasta {date}",
    offTodayHours: "No disponible hoy {from}–{to}",
    offOn: "Libre {date}",
    offRange: "Libre {from} – {to}",
    offOnHours: "No disponible {date} {from}–{to}",
  },
};

function text(language, key, replacements = {}) {
  const value = (messages[language] || messages.en)[key] ?? messages.en[key];
  return value.replace(/\{(\w+)\}/g, (_, name) => String(replacements[name] ?? ""));
}

function dayNumber(date) {
  const value = /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? Date.parse(`${date}T00:00:00Z`) : Number.NaN;
  return Number.isFinite(value) ? value : null;
}

export function addServiceDays(date, days) {
  return new Date(dayNumber(date) + days * dayMs).toISOString().slice(0, 10);
}

function serviceKey(job) {
  return `${job.scheduledDate}T${/^\d{2}:\d{2}$/.test(job.scheduledStart || "") ? job.scheduledStart : "99:99"}`;
}

function earliestOff(current, block) {
  if (!current) return block;
  return block.startDate < current.startDate ? block : current;
}

/**
 * One summary per cleaner for the directory rows, from the jobs of the
 * current service week through the lookahead window and the time-off blocks
 * that have not ended. Pure: dates are service dates (YYYY-MM-DD, Pacific).
 */
export function buildCleanerActivity({ jobs = [], blocks = [], today, week, lookaheadDays = activityLookaheadDays }) {
  const horizon = addServiceDays(today, lookaheadDays - 1);
  const byCleaner = new Map();
  const entry = (cleanerId) => {
    if (!byCleaner.has(cleanerId)) byCleaner.set(cleanerId, { weekCount: 0, next: null, off: null });
    return byCleaner.get(cleanerId);
  };

  for (const job of jobs) {
    if (!job || job.archivedAt || dayNumber(job.scheduledDate) === null) continue;
    for (const cleanerId of rosterCleanerIds(job)) {
      const summary = entry(cleanerId);
      if (job.scheduledDate >= week.start && job.scheduledDate <= week.end) summary.weekCount += 1;
      const upcoming = job.scheduledDate >= today && job.scheduledDate <= horizon && job.operationalStatus !== "COMPLETED";
      if (upcoming && (!summary.next || serviceKey(job) < serviceKey(summary.next))) {
        summary.next = {
          jobId: job.id,
          scheduledDate: job.scheduledDate,
          scheduledStart: job.scheduledStart || "",
          propertyName: typeof job.propertyName === "string" ? job.propertyName : "",
        };
      }
    }
  }

  for (const block of blocks) {
    if (!block?.cleanerId || block.endDate < today || block.startDate > horizon) continue;
    const summary = entry(block.cleanerId);
    summary.off = earliestOff(summary.off, {
      startDate: block.startDate,
      endDate: block.endDate,
      startTime: block.startTime || "",
      endTime: block.endTime || "",
    });
  }

  return byCleaner;
}

export function formatServiceDay(date, today, language = "en") {
  if (date === today) return text(language, "today");
  if (date === addServiceDays(today, 1)) return text(language, "tomorrow");
  const value = dayNumber(date);
  if (value === null) return date;
  return new Intl.DateTimeFormat(localeByLanguage[language] || "en-US", {
    weekday: "short", day: "numeric", month: "short", timeZone: "UTC",
  }).format(new Date(value));
}

function shortDate(date, language) {
  const value = dayNumber(date);
  if (value === null) return date;
  return new Intl.DateTimeFormat(localeByLanguage[language] || "en-US", {
    day: "numeric", month: "short", timeZone: "UTC",
  }).format(new Date(value));
}

export function weekLabel(count, language = "en") {
  if (!count) return text(language, "weekNone");
  return count === 1 ? text(language, "weekOne") : text(language, "weekMany", { count });
}

export function nextServiceLabel(next, today, language = "en", detail = next?.propertyName) {
  if (!next) return text(language, "noNext");
  const when = [
    formatServiceDay(next.scheduledDate, today, language),
    formatServiceTime(next.scheduledStart, language),
    detail,
  ].filter(Boolean).join(" · ");
  return text(language, "next", { when });
}

export function timeOffLabel(off, today, language = "en") {
  if (!off) return "";
  const hours = off.startTime && off.endTime
    ? { from: formatServiceTime(off.startTime, language), to: formatServiceTime(off.endTime, language) }
    : null;
  if (off.startDate <= today) {
    if (hours) return text(language, "offTodayHours", hours);
    return off.endDate === today ? text(language, "offToday") : text(language, "offUntil", { date: shortDate(off.endDate, language) });
  }
  const relative = off.startDate === addServiceDays(today, 1);
  const date = relative
    ? text(language, "tomorrow").toLocaleLowerCase(localeByLanguage[language] || "en-US")
    : formatServiceDay(off.startDate, today, language);
  if (hours) return text(language, "offOnHours", { date, ...hours });
  return off.startDate === off.endDate
    ? text(language, "offOn", { date })
    : text(language, "offRange", { from: date, to: shortDate(off.endDate, language) });
}

/** Time off that has already started is shown as the current state, not a plan. */
export function isOffNow(off, today) {
  return Boolean(off && off.startDate <= today && off.endDate >= today);
}
