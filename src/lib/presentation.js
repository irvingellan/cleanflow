const localeByLanguage = { en: "en-US", pt: "pt-BR", es: "es-ES" };
// Amounts are US dollars: Spain writes "3715,00 US$", Spanish speakers in the United States read "$3,715.00".
const moneyLocaleByLanguage = { ...localeByLanguage, es: "es-US" };
const missingValue = "Not provided";

export function hasValue(value) {
  return value !== undefined && value !== null && value !== "";
}

export function formatPrice(value, translate = null, language = "en") {
  if (!hasValue(value)) {
    return translate ? translate("common.notProvided") : missingValue;
  }

  return new Intl.NumberFormat(moneyLocaleByLanguage[language] || "en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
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

export function formatServiceTime(value, language = "en") {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return new Intl.DateTimeFormat({ pt: "pt-BR", en: "en-US", es: "es-US" }[language] || "en-US", {
    hour: "numeric", minute: "2-digit",
  }).format(new Date(2000, 0, 1, hour, minute));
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

export function formatCreatedAt(value, language = "en") {
  if (!value || typeof value.toDate !== "function") {
    return null;
  }

  return new Intl.DateTimeFormat(localeByLanguage[language] || "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value.toDate());
}

const statusTranslationKeys = {
  UNASSIGNED: "status.unassigned",
  OFFERED: "status.offered",
  ASSIGNED: "status.assigned",
  IN_PROGRESS: "status.inProgress",
  COMPLETED: "status.completed",
  PENDING: "status.pending",
  INTERESTED: "status.interested",
  DECLINED: "status.declined",
  OPEN: "status.open",
  RESOLVED: "status.resolved",
};

const statusFallbackMessages = {
  "status.unassigned": "Unassigned",
  "status.offered": "Offered",
  "status.assigned": "Assigned",
  "status.inProgress": "In progress",
  "status.completed": "Completed",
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
