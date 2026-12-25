import { createContext, createElement, useContext, useEffect, useMemo, useState } from "react";
import { savedCleanerLanguage, saveCleanerLanguage } from "./cleanerLanguage.js";
import { messages } from "./messages/index.js";

const languageStorageKey = "cleanflow-language";
const TranslationContext = createContext(null);

export const languageOptions = [
  { code: "en", label: "English" },
  { code: "pt", label: "Português" },
  { code: "es", label: "Español" },
];

const supportedLanguages = new Set(languageOptions.map(({ code }) => code));

export function normalizeTranslationLanguage(language) {
  return supportedLanguages.has(language) ? language : "en";
}

export { messages };

/** With `count: 1`, a key that has a sentence for one (`keyOne`) uses it. */
export function translateInLanguage(language, key, replacements = {}) {
  const texts = messages[normalizeTranslationLanguage(language)];
  const message = (replacements.count === 1 && texts[`${key}One`]) || texts[key] || messages.en[key] || key;
  return Object.entries(replacements).reduce(
    (result, [replacementKey, replacementValue]) => result.replaceAll(`{${replacementKey}}`, String(replacementValue)),
    message,
  );
}

/** The language as screen readers, the browser's translator and Firebase's e-mails name it: they have no plain "pt". */
export function languageTag(language) {
  return language === "pt" ? "pt-BR" : language;
}

/**
 * Public cleaner pages speak the cleaner's language: the one chosen on this
 * phone, else the preferred one. The manager's saved language never counts.
 */
export function usePublicTranslation(preferredLanguage) {
  const [chosenLanguage, setChosenLanguage] = useState(savedCleanerLanguage);
  const language = chosenLanguage ?? normalizeTranslationLanguage(preferredLanguage);

  const setLanguage = (nextLanguage) => {
    const next = normalizeTranslationLanguage(nextLanguage);
    saveCleanerLanguage(next);
    setChosenLanguage(next);
  };
  const translate = useMemo(
    () => (key, replacements = {}) => translateInLanguage(language, key, replacements),
    [language],
  );

  return { language, setLanguage, translate };
}

/** The first language of this phone or browser that the app speaks; English when it speaks none of them. */
export function phoneLanguage() {
  const preferred = (navigator.languages || []).map((tag) => String(tag).slice(0, 2).toLowerCase());
  return normalizeTranslationLanguage(preferred.find((code) => supportedLanguages.has(code)));
}

function getInitialLanguage() {
  if (typeof window === "undefined") return "en";

  try {
    const savedLanguage = window.localStorage.getItem(languageStorageKey);
    return supportedLanguages.has(savedLanguage) ? savedLanguage : phoneLanguage();
  } catch {
    return phoneLanguage();
  }
}

export function TranslationProvider({ children }) {
  const [language, setLanguage] = useState(getInitialLanguage);

  useEffect(() => {
    document.documentElement.lang = languageTag(language);
    try {
      window.localStorage.setItem(languageStorageKey, language);
    } catch {
      // A preference can stay in memory when this browser denies persistence.
    }
  }, [language]);

  const value = useMemo(() => {
    const translate = (key, replacements = {}) => translateInLanguage(language, key, replacements);

    return { language, setLanguage, translate };
  }, [language]);

  return createElement(TranslationContext.Provider, { value }, children);
}

export function useTranslation() {
  const translation = useContext(TranslationContext);
  if (!translation) throw new Error("useTranslation must be used within TranslationProvider");
  return translation;
}
