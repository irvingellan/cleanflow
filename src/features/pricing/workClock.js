// Clock times for worked hours. The cleaner types start and finish as "HH:MM"
// (24-hour, as <input type="time"> returns them); the server computes the same
// total, so these helpers only show it before she sends.

const locales = { pt: "pt-BR", es: "es-US" };
// The pilot company works in Pacific time, like the agenda and the weekly close.
const serviceTimeZone = "America/Los_Angeles";

const locale = language => locales[String(language || "en").slice(0, 2)] || "en-US";

export function clockMinutes(value) {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return 60 * hours + minutes;
}

/** Minutes from start to end. A finish earlier than the start ends the next day. */
export function clockDuration(start, end) {
  const from = clockMinutes(start);
  const to = clockMinutes(end);
  return from === null || to === null ? null : (to - from + 1440) % 1440;
}

export const endsNextDay = (start, end) => clockMinutes(end) !== null && clockMinutes(start) !== null
  && clockMinutes(end) < clockMinutes(start);

/** "09:05" → "9:05 AM" (en), "9:05" (pt), "9:05 a. m." (es). */
export function formatClock(value, language) {
  const total = clockMinutes(value);
  if (total === null) return "";
  return new Intl.DateTimeFormat(locale(language), { hour: "numeric", minute: "2-digit", timeZone: "UTC" })
    .format(new Date(Date.UTC(2000, 0, 1, Math.floor(total / 60), total % 60)));
}

export function formatClockRange(start, end, language, nextDayLabel) {
  if (clockMinutes(start) === null || clockMinutes(end) === null) return "";
  const range = `${formatClock(start, language)} – ${formatClock(end, language)}`;
  return endsNextDay(start, end) && nextDayLabel ? `${range} (${nextDayLabel})` : range;
}

function toDate(value) {
  if (value instanceof Date) return value;
  if (typeof value?.toDate === "function") return value.toDate();
  return null;
}

/** Time of day of a recorded moment (Firestore Timestamp or Date), in service time. */
export function formatRecordedTime(value, language) {
  const date = toDate(value);
  return date ? new Intl.DateTimeFormat(locale(language), { hour: "numeric", minute: "2-digit", timeZone: serviceTimeZone }).format(date) : "";
}

/** Whole minutes between two recorded moments, or null. */
export function recordedSpanMinutes(from, to) {
  const start = toDate(from);
  const end = toDate(to);
  if (!start || !end) return null;
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  return minutes > 0 ? minutes : null;
}
