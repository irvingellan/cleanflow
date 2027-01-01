const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const calendarDayMs = 86_400_000;

export function isValidScheduledDate(value) {
  if (typeof value !== "string") return false;
  const match = datePattern.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (year < 1 || month < 1 || month > 12) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= daysInMonth[month - 1];
}

/** Validation shared by the callable and the form. Dates are inclusive operating-calendar days. */
export function unavailabilityPeriodError(period, today) {
  const { startDate, endDate } = period;
  if (!isValidScheduledDate(startDate) || !isValidScheduledDate(endDate) || startDate > endDate) return "dates";
  if (endDate < today) return "past";
  const first = Date.parse(startDate + "T00:00:00Z");
  const last = Date.parse(endDate + "T00:00:00Z");
  if (last - first >= 366 * calendarDayMs) return "duration";
  if (Object.hasOwn(period, "startTime") || Object.hasOwn(period, "endTime")) {
    const { startTime, endTime } = period;
    if (startDate !== endDate || typeof startTime !== "string" || typeof endTime !== "string"
      || !timePattern.test(startTime) || !timePattern.test(endTime) || startTime >= endTime) return "times";
  }
  return null;
}

/** Jobs currently expose their scheduled start, without an end or a duration. */
export function blockAtScheduledStart(block, scheduledDate, scheduledStart) {
  if (!scheduledDate || scheduledDate < block.startDate || scheduledDate > block.endDate) return "clear";
  if (!block.startTime) return "blocked";
  if (!timePattern.test(scheduledStart)) return "unknown";
  return scheduledStart >= block.startTime && scheduledStart < block.endTime ? "blocked" : "clear";
}

/**
 * Services this cleaner already has on the days of a period. The hours of a partial day do
 * not matter: a service has a start time but no duration, so any overlap would be a guess.
 */
export function assignedServicesInPeriod({ startDate, endDate }, entries = []) {
  const jobs = new Map();
  for (const entry of entries) {
    if (!entry.jobId || entry.kind !== "ASSIGNED" || !["ASSIGNED", "IN_PROGRESS"].includes(entry.jobStatus)) continue;
    if (entry.scheduledDate >= startDate && entry.scheduledDate <= endDate && !jobs.has(entry.jobId)) {
      jobs.set(entry.jobId, entry);
    }
  }
  return [...jobs.values()].sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)
    || (a.scheduledStart || "24:00").localeCompare(b.scheduledStart || "24:00"));
}
