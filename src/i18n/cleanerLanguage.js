const storageKey = "cleanflow.cleanerHub.language";
const cleanerLanguages = ["pt", "en", "es"];

/** The language a cleaner chose on this phone: in the app, on an offer or on a checklist. Null before any choice. */
export function savedCleanerLanguage() {
  try {
    const saved = window.localStorage.getItem(storageKey);
    return cleanerLanguages.includes(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function saveCleanerLanguage(language) {
  try {
    window.localStorage.setItem(storageKey, language);
  } catch {
    // The choice still holds while this page is open.
  }
}
