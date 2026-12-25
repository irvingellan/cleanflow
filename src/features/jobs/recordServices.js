import { formatDate, formatServiceTime } from "../../lib/presentation.js";
import { addServiceDays, formatServiceDay } from "../cleaners/cleanerDirectoryActivity.js";

/** How far back and ahead the Properties and Clients lists look for a service. */
export const recordWindowDays = 60;

const messages = {
  en: { last: "Last: {when}", none: "No jobs in the last 2 months" },
  pt: { last: "Último: {when}", none: "Nenhum serviço nos últimos 2 meses" },
  es: { last: "Último: {when}", none: "Ningún servicio en los últimos 2 meses" },
};
const localeByLanguage = { en: "en-US", pt: "pt-BR", es: "es-ES" };
const halfAYear = 182;

const startKey = (job) => `${job.scheduledDate}T${/^\d{2}:\d{2}$/.test(job.scheduledStart || "") ? job.scheduledStart : "99:99"}`;

/**
 * The next open service and the last completed one of each record. `recordIdsOf`
 * names the houses or clients a service belongs to. An overdue service is neither:
 * Home and Services already ask for it.
 */
export function servicesByRecord(jobs, today, recordIdsOf) {
  const byRecord = new Map();
  for (const job of jobs) {
    if (!job || job.archivedAt || !job.scheduledDate) continue;
    const isCompleted = job.operationalStatus === "COMPLETED";
    if (isCompleted ? job.scheduledDate > today : job.scheduledDate < today) continue;
    for (const id of new Set(recordIdsOf(job))) {
      if (!id) continue;
      const services = byRecord.get(id) ?? { next: null, last: null };
      if (isCompleted) {
        if (!services.last || startKey(job) > startKey(services.last)) services.last = job;
      } else if (!services.next || startKey(job) < startKey(services.next)) services.next = job;
      byRecord.set(id, services);
    }
  }
  return byRecord;
}

export function lastServiceLabel(last, today, language = "en") {
  const copy = messages[language] || messages.en;
  if (!last) return copy.none;
  const when = last.scheduledDate === today
    ? formatServiceDay(today, today, language)
    : new Intl.DateTimeFormat(localeByLanguage[language] || "en-US", {
      day: "numeric", month: "short", timeZone: "UTC",
      ...(last.scheduledDate.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
    }).format(new Date(`${last.scheduledDate}T00:00:00Z`));
  return copy.last.replace("{when}", when);
}

/** "Today · 9:00 AM", "Tue, Dec 29 · 9:00 AM". Half a year away, the year says more than the weekday. */
export function serviceWhen(job, today, language = "en") {
  const { scheduledDate: date } = job;
  const isNear = date >= addServiceDays(today, -halfAYear) && date <= addServiceDays(today, halfAYear);
  const day = isNear ? formatServiceDay(date, today, language) : formatDate(date, null, language);
  const time = formatServiceTime(job.scheduledStart, language)?.replace(/\s/g, "\u00a0"); // "8:30 a.m." stays on one line
  return [day.charAt(0).toLocaleUpperCase() + day.slice(1), time].filter(Boolean).join(" · ");
}
