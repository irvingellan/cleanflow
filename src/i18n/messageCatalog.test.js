import { describe, expect, it } from "vitest";
import { hubMessageKeys, hubTranslate } from "../features/cleaner-hub/cleanerHubMessages.js";
import { messages } from "./translations.js";

// Checks catalog completeness without a hash, so two PRs that add strings
// do not conflict: every language has the same keys and no empty text.
const languages = ["en", "pt", "es"];

describe("message catalog", () => {
  it("has the same keys in every language", () => {
    const [reference, ...others] = languages.map((language) => Object.keys(messages[language]).sort());
    for (const keys of others) expect(keys).toEqual(reference);
    expect(reference.length).toBeGreaterThan(1000);
  });

  it("has no empty text", () => {
    for (const language of languages) {
      const empty = Object.entries(messages[language])
        .filter(([, text]) => typeof text !== "string" || !text.trim())
        .map(([key]) => key);
      expect(empty, language).toEqual([]);
    }
  });
});

describe("the words of the app", () => {
  const sources = import.meta.glob("../**/*.{js,jsx}", { query: "?raw", import: "default", eager: true });

  it("calls the person who cleans a cleaner and what they receive a payment, in every language", () => {
    const otherNames = /profissiona(?:l|is)\b|profesional(?:es)?\b|limpiadoras\b|personal? de limpieza|del personal\b|[Rr]epasse\s|remunera[çc]/;
    const files = Object.entries(sources)
      // The reader of pasted messages has to know every name a client may use.
      .filter(([path, code]) => !/\.test\.|scheduleLine/.test(path) && otherNames.test(code));
    expect(files.map(([path]) => path)).toEqual([]);
  });

  it("names the button to send a checklist the way the button reads", () => {
    for (const texts of Object.values(messages)) {
      expect(texts["checklists.reviewValidationNowComplete"]).toContain(`“${texts["checklists.sendForReview"]}”`);
    }
  });

  it("calls the supplies of a house by one name", () => {
    const isCountingDishes = (key) => key === "checklistPreview.kitchenInventory";
    const otherNames = { pt: /inventário|suprimentos a/i, es: /elementos? de inventario|suministros a/i, en: /supplies to check/i };
    for (const [language, pattern] of Object.entries(otherNames)) {
      expect(Object.entries(messages[language]).filter(([key, text]) => pattern.test(text) && !isCountingDishes(key)).map(([key]) => key), language).toEqual([]);
    }
  });

  it("never says excluded for deleted: only Portuguese deletes with that word", () => {
    for (const language of ["en", "es"]) {
      expect(Object.entries(messages[language]).filter(([key, text]) => /^(?:archive|jobs|jobArchive)\./.test(key) && /exclu[diy]/i.test(text)).map(([key]) => key), language).toEqual([]);
    }
  });

  it("says job to the team, in English, and service only to the client", () => {
    const isForOthers = ([key]) => /^(?:clientPortal|clientReport|devCenter|loadDiagnostics|platform)\./.test(key);
    const service = /\bservices?\b(?! types?\b| worker\b)/i;
    // Beside a feature, its texts are an "en" block or [Portuguese, English, Spanish] in a row.
    // The invoice (statementDocument.js) is what the client reads.
    const features = Object.entries(sources)
      .filter(([path]) => !/\.test\.|\/messages\/|dev-center|statementDocument/.test(path))
      .flatMap(([path, code]) => [
        ...[...code.matchAll(/\n {2}en: \{(?:\n([\s\S]*?)\n {2}| (.*?) )\},?/g)]
          .flatMap(([, block, line]) => [...(block ?? line).matchAll(/([\w.]+)"?: "((?:[^"\\]|\\.)*)"/g)]),
        ...code.matchAll(/"([\w.-]+)": \["(?:[^"\\]|\\.)*", "((?:[^"\\]|\\.)*)"/g),
      ].map(([, key, text]) => [`${path} ${key}`, text]))
      // The part of the phone that brings the alerts is a service too.
      .filter(([key]) => !key.includes(" hb.push."));
    expect(features.length).toBeGreaterThan(600);
    const texts = [...Object.entries(messages.en).filter((entry) => !isForOthers(entry)), ...features];
    expect(texts.filter(([, text]) => service.test(text)).map(([key]) => key)).toEqual([]);
  });

  describe("in Spanish", () => {
    const texts = Object.entries({
      ...messages.es,
      ...Object.fromEntries(hubMessageKeys().map((key) => [key, hubTranslate("es", key)])),
    });
    const isForClients = ([key]) => /^clientPortal\.(?!access)|^clientReport\.(?:loadRetryable|notePlaceholder)$/.test(key);
    const keysWith = (pattern, entries) => entries.filter(([, text]) => pattern.test(text)).map(([key]) => key);

    it("speaks to the team as tú", () => {
      const usted = /\busted\b|(?:^|[.:;!?] )(?:Abra|Actualice|Agregue|Añada|Apáguelo|Busque|Confirme|Cópielo|Cree|Elija|Entre|Envíelo|Escriba|Espere|Hable|Indique|Intente|Inténtelo|Pida|Pídale|Prepare|Revise|Su|Sus|Toque|Use|Vea)\b/;
      expect(keysWith(usted, texts.filter((entry) => !isForClients(entry)))).toEqual([]);
    });

    it("speaks to clients as usted", () => {
      expect(keysWith(/\b(?:tus?|Tus?|Inténtalo|Revisa|Pide|Toca)\b/, texts.filter(isForClients))).toEqual([]);
    });

    it("says agregar, never añadir", () => {
      const files = Object.entries(sources).filter(([path, code]) => !/\.test\./.test(path) && /\b[Aa]ñad/.test(code));
      expect(files.map(([path]) => path)).toEqual([]);
    });

    it("treats a cleaner as la cleaner", () => {
      expect(keysWith(/\b(?:el|al|del|un|los) cleaners?\b|[Cc]leaner asignado/, texts)).toEqual([]);
    });
  });
});
