import {
  supportedCleanerTeamTypes,
  supportedPaymentMethods,
} from "./cleanerService.js";

export const supportedCleanerLanguages = ["en", "pt", "es"];
export const cleanerProfileLimits = {
  cityOrRegion: 120,
  internalNotes: 1000,
  paymentContact: 160,
};

export function normalizeCleanerPreferredLanguage(language) {
  return supportedCleanerLanguages.includes(language) ? language : "en";
}

function formPreferredLanguage(language) {
  return supportedCleanerLanguages.includes(language) ? language : "";
}

function normalizedCleanerText(value) {
  return value === undefined || value === null ? "" : String(value);
}

function normalizedCleanerProfileOption(value, supportedValues) {
  return supportedValues.includes(value) ? value : "";
}

/**
 * Gabi's cleaners mostly have US numbers: a 10-digit number (or 11 digits
 * starting with 1) gets +1 automatically, so nobody has to type the +.
 * Anything else keeps what was typed and must start with + to be valid.
 */
export function normalizeCleanerPhone(phone) {
  const compact = phone.trim().replace(/[\s().-]/g, "");
  if (/^\d{10}$/.test(compact)) return `+1${compact}`;
  if (/^1\d{10}$/.test(compact)) return `+${compact}`;
  return compact;
}

export function createEmptyCleanerForm() {
  return {
    name: "",
    phone: "",
    preferredLanguage: "",
    active: true,
    cityOrRegion: "",
    teamType: "",
    internalNotes: "",
    preferredPaymentMethod: "",
    paymentContact: "",
  };
}

/** Legacy Cleaner documents may omit operational profile fields; forms normalize them safely. */
export function cleanerToForm(cleaner) {
  if (!cleaner) {
    return createEmptyCleanerForm();
  }

  return {
    name: normalizedCleanerText(cleaner.name),
    phone: normalizedCleanerText(cleaner.phone),
    preferredLanguage: formPreferredLanguage(cleaner.preferredLanguage),
    active: typeof cleaner.active === "boolean" ? cleaner.active : true,
    cityOrRegion: normalizedCleanerText(cleaner.cityOrRegion),
    teamType: normalizedCleanerProfileOption(
      cleaner.teamType,
      supportedCleanerTeamTypes,
    ),
    internalNotes: normalizedCleanerText(cleaner.internalNotes),
    preferredPaymentMethod: normalizedCleanerProfileOption(
      cleaner.preferredPaymentMethod,
      supportedPaymentMethods,
    ),
    paymentContact: normalizedCleanerText(cleaner.paymentContact),
  };
}
