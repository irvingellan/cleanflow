import { describe, expect, it } from "vitest";
import { translateInLanguage } from "../i18n/translations.js";
import { dayHeading, formatOperationalStatus, formatPrice, formatStatus, removedServiceLabel } from "./presentation.js";

const knownStatuses = {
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

describe("formatStatus localized missing value", () => {
  it.each([
    ["en", "Not provided"],
    ["pt", "Não informado"],
    ["es", "No indicado"],
  ])("uses the real %s missing-value translation for absent or unknown status", (language, missing) => {
    const translate = (key) => translateInLanguage(language, key);
    for (const status of [undefined, null, "", "UNSUPPORTED", "constructor", "toString", 0, {}]) {
      expect(formatStatus(status, translate)).toBe(missing);
      expect(formatOperationalStatus(status, translate)).toBe(missing);
    }
  });

  it.each(["en", "pt", "es"])("preserves every known %s translated status", (language) => {
    const translate = (key) => translateInLanguage(language, key);
    for (const [status, key] of Object.entries(knownStatuses)) {
      expect(formatStatus(status, translate)).toBe(translate(key));
      expect(formatOperationalStatus(status, translate)).toBe(translate(key));
    }
  });

  it("keeps English missing fallback when no translator is supplied", () => {
    for (const status of [undefined, null, "", "UNSUPPORTED", "constructor", "toString"]) {
      expect(formatStatus(status)).toBe("Not provided");
      expect(formatOperationalStatus(status)).toBe("Not provided");
    }
  });

  it("keeps all known English fallback labels unchanged", () => {
    expect(Object.keys(knownStatuses).map((status) => formatStatus(status))).toEqual([
      "Unassigned", "Offered", "Assigned", "In progress", "Completed",
      "Pending", "Interested", "Not available", "Open", "Resolved",
    ]);
  });
});

describe("amounts in US dollars", () => {
  it.each([
    ["en", "$3,715.00"],
    ["pt", "US$\u00a03.715,00"],
    ["es", "$3,715.00"],
  ])("writes them the way %s speakers in the United States read them", (language, expected) => {
    expect(formatPrice(3715, null, language)).toBe(expected);
  });

  it("keeps cents and negative amounts readable in Spanish", () => {
    expect(formatPrice(95.5, null, "es")).toBe("$95.50");
    expect(formatPrice(-20, null, "es")).toBe("-$20.00");
  });
});

describe("removed service description", () => {
  it("formats the prior service day and time in the cleaner's language", () => {
    const service = { propertyName: "Synthetic Studio", scheduledDate: "2027-02-15", scheduledStart: "14:45" };
    expect(removedServiceLabel(service, "pt")).toMatch(/Synthetic Studio.*15.*(?:02|fev).*14:45/i);
    expect(removedServiceLabel(service, "en")).toMatch(/Synthetic Studio.*(?:2|Feb).*15.*2:45\s*PM/i);
  });

  it("uses available fields alone and ignores private details", () => {
    expect(removedServiceLabel({ propertyName: "Synthetic Loft" }, "pt")).toBe("Synthetic Loft");
    expect(removedServiceLabel({ scheduledStart: "14:45" }, "pt")).toBe("14:45");
    expect(removedServiceLabel({ address: "Synthetic lane", notes: "Synthetic task", offeredCompensation: 123 }, "pt")).toBeFalsy();
    expect(removedServiceLabel(null, "pt")).toBeFalsy();
  });
});

describe("day heading", () => {
  const today = "2026-12-23";

  it.each([
    ["pt", "2026-12-23", "Hoje", "quarta-feira, 23 de dezembro"],
    ["pt", "2026-12-24", "Amanhã", "quinta-feira, 24 de dezembro"],
    ["pt", "2026-12-22", "Ontem", "terça-feira, 22 de dezembro"],
    ["pt", "2026-12-26", "Sábado", "26 de dezembro"],
    ["en", "2026-12-23", "Today", "Wednesday, December 23"],
    ["en", "2027-01-02", "Saturday", "January 2"],
    ["es", "2026-12-24", "Mañana", "jueves, 24 de diciembre"],
  ])("%s %s starts with the nearest name and completes the date", (language, date, title, detail) => {
    expect(dayHeading(date, today, language)).toMatchObject({ title, detail });
  });

  it("writes the year only when the day is far away", () => {
    expect(dayHeading("2027-08-02", today, "pt").detail).toBe("2 de agosto de 2027");
    expect(dayHeading("2026-05-02", today, "pt").detail).toBe("2 de maio de 2026");
    expect(dayHeading("2027-02-02", today, "pt").detail).toBe("2 de fevereiro");
  });

  it("says how long ago an earlier day was", () => {
    expect(dayHeading("2026-12-19", today, "pt").ago).toBe("há 4 dias");
    expect(dayHeading("2026-12-22", today, "pt").ago).toBe("");
    expect(dayHeading("2026-12-26", today, "pt").ago).toBe("");
  });

  it.each(["", undefined, "soon", "2026-13-40"])("has nothing to say about %j", (date) => {
    expect(dayHeading(date, today, "pt")).toBeNull();
  });
});
