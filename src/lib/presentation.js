const localeByLanguage = { en: "en-US", pt: "pt-BR", es: "es-ES" };
// Dates in Spanish read best as "24 dic 2026"; the clock follows the United States, like its readers: "1:30 p.m.".
const clockLocaleByLanguage = { ...localeByLanguage, es: "es-US" };
// Every amount is in US dollars and everyone who reads one works in the United States,
// so all languages write it the same way: "$3,715.00", never "US$ 3.715,00" or "3715,00 US$".
const usDollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const missingValue = "Not provided";

export function hasValue(value) {
  return value !== undefined && value !== null && value !== "";
}

export function formatPrice(value, translate = null) {
  if (!hasValue(value)) {
    return translate ? translate("common.notProvided") : missingValue;
  }

  return usDollars.format(value);
}

export function formatDate(value, translate = null, language = "en") {
  if (!value) {
    return translate ? translate("common.notProvided") : missingValue;
  }

  const date = new Date(`${value}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(localeByLanguage[language] || "en-US", {
    dateStyle: "medium",
  }).format(date);
}

const dayMilliseconds = 86_400_000;
const farAwayDays = 180;

function utcDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

/** Two service days as one line ("Dec 14 – 20, 2026"): what both share is written once. */
export function formatDateRange(start, end, language = "en", { hasYear = true } = {}) {
  const [first, last] = [utcDay(start), utcDay(end)];
  if (!first || !last) return `${start} – ${end}`;
  return new Intl.DateTimeFormat(localeByLanguage[language] || "en-US", {
    day: "numeric", month: "short", year: hasYear ? "numeric" : undefined, timeZone: "UTC",
  }).formatRange(first, last);
}

/**
 * One day as a list title: the nearest name ("Today", "Saturday") and the rest of the date.
 * `ago` is filled for days before yesterday. Returns null for a value that is not a day.
 */
export function dayHeading(value, today, language = "en") {
  const date = utcDay(value);
  const reference = utcDay(today);
  if (!date || !reference) return null;

  const locale = localeByLanguage[language] || "en-US";
  const distance = Math.round((date - reference) / dayMilliseconds);
  const isNear = Math.abs(distance) <= 1;
  const format = (options) => new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(date);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(distance, "day");
  const title = isNear ? relative : format({ weekday: "long" });

  return {
    title: title.charAt(0).toLocaleUpperCase(locale) + title.slice(1),
    detail: format({
      day: "numeric", month: "long",
      ...(isNear && { weekday: "long" }),
      ...(Math.abs(distance) > farAwayDays && { year: "numeric" }),
    }),
    ago: distance < -1 ? new Intl.RelativeTimeFormat(locale).format(distance, "day") : "",
  };
}

/** Identify a previous service using only details already shared with its recipient. */
export function removedServiceLabel(service, language = "en") {
  if (!service) return "";
  const { propertyName, scheduledDate, scheduledStart } = service;
  const date = scheduledDate && formatDate(scheduledDate, null, language);
  const time = formatServiceTime(scheduledStart, language);
  return [propertyName, date, time].filter(Boolean).join(" · ");
}

/** Date first, on its own line, so a long house name never hides which day changed. */
export function removedServiceParts(service, language = "en") {
  if (!service) return { when: "", where: "" };
  const { propertyName, scheduledDate, scheduledStart } = service;
  const date = scheduledDate && formatDate(scheduledDate, null, language);
  const time = formatServiceTime(scheduledStart, language);
  return { when: [date, time].filter(Boolean).join(" · "), where: propertyName || "" };
}

/**
 * The clock of a recorded moment, as its reader writes it: "1:30 PM", "13:30", "1:30 p.m.".
 * Every screen and message uses this one (or `formatServiceTime`), so a time never looks different twice.
 */
export function formatTimeOfDay(moment, language = "en", options = {}) {
  return new Intl.DateTimeFormat(clockLocaleByLanguage[language] || "en-US", {
    hour: "numeric", minute: "2-digit", ...options,
  }).format(moment).replace(/\s/g, "\u00a0"); // "AM" never starts a line on its own
}

/** The time a service starts, from the "HH:MM" it is saved with. */
export function formatServiceTime(value, language = "en") {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return formatTimeOfDay(new Date(2000, 0, 1, hour, minute), language);
}

export function formatShortWeekday(value, language = "en") {
  const date = new Date(`${value}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(localeByLanguage[language] || "en-US", {
    weekday: "short",
  })
    .format(date)
    .replace(/\.$/, "");
}

/** Day and time of a recorded moment: a database timestamp, an ISO text, milliseconds or a Date. */
export function formatCreatedAt(value, language = "en", { timeZone } = {}) {
  if (!hasValue(value)) return null;
  const moment = typeof value.toDate === "function" ? value.toDate() : new Date(value);
  if (Number.isNaN(moment.getTime())) return null;

  // Joined here because Safari and Chrome join a date and a time differently.
  const day = new Intl.DateTimeFormat(localeByLanguage[language] || "en-US", { dateStyle: "medium", timeZone }).format(moment);
  return `${day}, ${formatTimeOfDay(moment, language, { timeZone })}`;
}

// A service has one word per stage, the same in its progress bar and in every list.
const statusTranslationKeys = {
  UNASSIGNED: "lifecycle.stage.UNASSIGNED",
  OFFERED: "lifecycle.stage.OFFERED",
  ASSIGNED: "lifecycle.stage.ASSIGNED",
  IN_PROGRESS: "lifecycle.stage.IN_PROGRESS",
  COMPLETED: "lifecycle.stage.COMPLETED",
  PENDING: "status.pending",
  INTERESTED: "status.interested",
  DECLINED: "status.declined",
  OPEN: "status.open",
  RESOLVED: "status.resolved",
};

const statusFallbackMessages = {
  "lifecycle.stage.UNASSIGNED": "Unassigned",
  "lifecycle.stage.OFFERED": "Offered",
  "lifecycle.stage.ASSIGNED": "Assigned",
  "lifecycle.stage.IN_PROGRESS": "In progress",
  "lifecycle.stage.COMPLETED": "Completed",
  "status.pending": "Pending",
  "status.interested": "Interested",
  "status.declined": "Not available",
  "status.open": "Open",
  "status.resolved": "Resolved",
};

export function formatStatus(status, translate = null) {
  const key = typeof status === "string" && Object.hasOwn(statusTranslationKeys, status)
    ? statusTranslationKeys[status] : null;

  return key && translate
    ? translate(key)
    : key
      ? statusFallbackMessages[key]
      : translate ? translate("common.notProvided") : missingValue;
}

export function formatOperationalStatus(status, translate = null) {
  return formatStatus(status, translate);
}
