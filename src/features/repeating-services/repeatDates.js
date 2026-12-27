import { maxRepeatServices } from "../../../functions/src/repeatServices.js";

/**
 * The days of a service that repeats. Days are "YYYY-MM-DD" and the arithmetic runs in UTC, so a clock change
 * never moves one. Weeks start on Monday, like the agenda.
 */

export { maxRepeatServices };
export const repeatFrequencies = ["WEEKLY", "EVERY_2_WEEKS", "EVERY_3_WEEKS", "EVERY_4_WEEKS", "MONTHLY"];
export const repeatMonths = [1, 2, 3, 6];

const weeksApart = { WEEKLY: 1, EVERY_2_WEEKS: 2, EVERY_3_WEEKS: 3, EVERY_4_WEEKS: 4 };
const lastOfMonth = -1;
const dayMilliseconds = 86_400_000;

function dayNumber(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const value = Date.parse(`${key}T00:00:00Z`);
  return Number.isNaN(value) || new Date(value).toISOString().slice(0, 10) !== key ? null : value / dayMilliseconds;
}

const dayKey = (number) => new Date(number * dayMilliseconds).toISOString().slice(0, 10);
const fromMonday = (weekday) => (weekday + 6) % 7;

/** 0 is Sunday, as in JavaScript. */
export function weekdayOf(key) {
  const day = dayNumber(key);
  return day === null ? null : new Date(day * dayMilliseconds).getUTCDay();
}

/** What repeats: the first service gives the weekday, and by month also which one of the month it is. */
export function repeatRule(frequency, start, weekdays = []) {
  const weekday = weekdayOf(start);
  if (weekday === null || !repeatFrequencies.includes(frequency)) return null;
  if (frequency === "MONTHLY") {
    const week = Math.ceil(Number(start.slice(8)) / 7);
    return { frequency, weekdays: [weekday], weekOfMonth: week === 5 ? lastOfMonth : week };
  }
  return { frequency, weekdays: [...new Set([weekday, ...weekdays])].sort((first, second) => fromMonday(first) - fromMonday(second)) };
}

function* weeklyDays({ frequency, weekdays }, start) {
  const monday = start - fromMonday(new Date(start * dayMilliseconds).getUTCDay());
  for (let week = monday; ; week += 7 * weeksApart[frequency]) {
    for (const weekday of weekdays) yield week + fromMonday(weekday);
  }
}

function* monthlyDays({ weekdays: [weekday], weekOfMonth }, start) {
  const first = new Date(start * dayMilliseconds);
  for (let month = first.getUTCMonth(); ; month += 1) {
    if (weekOfMonth === lastOfMonth) {
      const end = new Date(Date.UTC(first.getUTCFullYear(), month + 1, 0));
      yield end.getTime() / dayMilliseconds - (end.getUTCDay() - weekday + 7) % 7;
    } else {
      const beginning = new Date(Date.UTC(first.getUTCFullYear(), month, 1));
      yield beginning.getTime() / dayMilliseconds + (weekday - beginning.getUTCDay() + 7) % 7 + 7 * (weekOfMonth - 1);
    }
  }
}

function daysOf(rule, from, to, isWanted) {
  if (!rule || from === null || to === null) return { dates: [], isCut: false };
  const dates = [];
  for (const day of rule.frequency === "MONTHLY" ? monthlyDays(rule, from) : weeklyDays(rule, from)) {
    if (day > to) return { dates, isCut: false };
    if (!isWanted(day)) continue;
    if (dates.length === maxRepeatServices) return { dates, isCut: true };
    dates.push(dayKey(day));
  }
}

/** From the first service, which is always one of them, to `until`. */
export function repeatDates(rule, { start, until }) {
  const from = dayNumber(start);
  return daysOf(rule, from, dayNumber(until), (day) => day >= from);
}

/**
 * The ones after `last`, in the same weeks: a repetition every two weeks never slips to the other week.
 * With `today`, the days that passed meanwhile stay out.
 */
export function nextRepeatDates(rule, { last, until, today = last }) {
  const from = dayNumber(last);
  const first = dayNumber(today);
  return daysOf(rule, from, dayNumber(until), (day) => day > from && day >= first);
}

export function repeatUntil(start, months) {
  if (dayNumber(start) === null) return "";
  const [year, month, day] = start.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

export function defaultRepeatMonths(frequency) {
  return { WEEKLY: 2, MONTHLY: 6 }[frequency] ?? 3;
}

/** The marker saved on each service, or null when it is not complete. */
export function normalizeRepeat(value) {
  const { seriesId, frequency, weekdays, weekOfMonth, endsOn } = value ?? {};
  if (typeof seriesId !== "string" || !seriesId || !repeatFrequencies.includes(frequency)
    || !Array.isArray(weekdays) || !weekdays.length || !weekdays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) return null;
  if (frequency === "MONTHLY" && ![lastOfMonth, 1, 2, 3, 4].includes(weekOfMonth)) return null;
  return {
    seriesId, frequency, weekdays,
    ...(frequency === "MONTHLY" && { weekOfMonth }),
    ...(dayNumber(endsOn) !== null && { endsOn }),
  };
}

/** Each day, with what the house already has on it. Two services on one day can be right, so she can still mark it. */
export function repeatPlan(dates, { houseJobs = [], choices = {} } = {}) {
  return dates.map((date) => {
    const existing = houseJobs.find((job) => job.scheduledDate === date && !job.archivedAt && job.operationalStatus !== "CANCELLED") ?? null;
    return { date, existing, isSelected: choices[date] ?? !existing };
  });
}
