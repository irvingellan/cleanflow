import { describe, expect, it } from "vitest";
import { translateInLanguage } from "../i18n/translations.js";
import {
  dayHeading, formatCreatedAt, formatDateRange, formatOperationalStatus, formatPrice, formatServiceTime, formatStatus, removedServiceLabel,
} from "./presentation.js";

const sources = import.meta.glob("../**/*.{js,jsx}", { query: "?raw", import: "default", eager: true });
const sourceFiles = (isAllowed) => Object.entries(sources).filter(([path]) => !/\.test\./.test(path) && !isAllowed.test(path));

describe("the status of a service", () => {
  const stages = ["UNASSIGNED", "OFFERED", "ASSIGNED", "IN_PROGRESS", "COMPLETED"];

  // It speaks of the service ("o serviço", "el servicio"), and every screen uses the same word for it.
  it.each([
    ["en", ["Unassigned", "Offered", "Assigned", "In progress", "Completed"]],
    ["pt", ["Sem cleaner", "Oferecido", "Atribuído", "Em andamento", "Concluído"]],
    ["es", ["Sin cleaner", "Ofrecido", "Asignado", "En curso", "Completado"]],
  ])("has one word per stage in %s", (language, words) => {
    const translate = (key) => translateInLanguage(language, key);
    expect(stages.map((stage) => formatOperationalStatus(stage, translate))).toEqual(words);
    expect(stages.map((stage) => translate(`lifecycle.stage.${stage}`))).toEqual(words);
  });

  it("is not written again anywhere else", () => {
    const copies = sourceFiles(/i18n\/messages\/|\/presentation\.js/)
      .filter(([, code]) => /UNASSIGNED: ?"(?:No cleaner|Unassigned|Sem cleaner|Sin cleaner)"/.test(code));
    expect(copies.map(([path]) => path)).toEqual([]);
  });

  it("falls back to English without a translator", () => {
    expect(stages.map((stage) => formatOperationalStatus(stage))).toEqual(["Unassigned", "Offered", "Assigned", "In progress", "Completed"]);
  });
});

describe("the status of an offer or an issue", () => {
  it.each([
    ["en", ["Pending", "Interested", "Not available", "Open", "Resolved"]],
    ["pt", ["Pendente", "Interessada", "Não disponível", "Aberto", "Resolvido"]],
    ["es", ["Pendiente", "Interesada", "No disponible", "Abierto", "Resuelto"]],
  ])("is translated to %s", (language, words) => {
    const translate = (key) => translateInLanguage(language, key);
    expect(["PENDING", "INTERESTED", "DECLINED", "OPEN", "RESOLVED"].map((status) => formatStatus(status, translate))).toEqual(words);
  });

  it.each([
    ["en", "Not provided"],
    ["pt", "Não informado"],
    ["es", "No indicado"],
  ])("says in %s when it is absent or unknown", (language, missing) => {
    const translate = (key) => translateInLanguage(language, key);
    for (const status of [undefined, null, "", "UNSUPPORTED", "constructor", "toString", 0, {}]) {
      expect(formatStatus(status, translate)).toBe(missing);
      expect(formatOperationalStatus(status, translate)).toBe(missing);
    }
    expect(formatStatus("UNSUPPORTED")).toBe("Not provided");
  });
});

describe("times of day", () => {
  const plain = (value) => value.replace(/\s/g, " ");
  const moment = new Date(2026, 11, 24, 13, 5);

  it.each([
    ["en", "9:00 AM", "1:05 PM", "Dec 24, 2026, 1:05 PM"],
    ["pt", "9:00", "13:05", "24 de dez. de 2026, 13:05"],
    ["es", "9:00 a.m.", "1:05 p.m.", "24 dic 2026, 1:05 p.m."],
  ])("are written the way a reader of %s writes them, for a service and for a recorded moment", (language, morning, afternoon, recorded) => {
    expect(plain(formatServiceTime("09:00", language))).toBe(morning);
    expect(plain(formatServiceTime("13:05", language))).toBe(afternoon);
    expect(plain(formatCreatedAt({ toDate: () => moment }, language))).toBe(recorded);
  });

  it.each([["en", "1:05\u00a0PM"], ["es", "1:05\u00a0p.m."]])("never leave AM or PM alone on the next line (%s)", (language, expected) => {
    expect(formatServiceTime("13:05", language)).toBe(expected);
    expect(formatCreatedAt(moment, language).endsWith(`, ${expected}`)).toBe(true);
  });

  it("reads a recorded moment from the database, the server or a clock", () => {
    const expected = formatCreatedAt({ toDate: () => moment });
    for (const value of [moment, moment.getTime(), moment.toISOString()]) expect(formatCreatedAt(value)).toBe(expected);
    for (const value of [null, undefined, "", "soon", {}]) expect(formatCreatedAt(value)).toBeNull();
    expect(plain(formatCreatedAt("2026-12-24T21:05:00Z", "en", { timeZone: "America/Los_Angeles" }))).toBe("Dec 24, 2026, 1:05 PM");
  });

  it("have one place that writes them", () => {
    // Developer pages and the offline preview keep their own compact clocks.
    const others = sourceFiles(/\/presentation\.js|dev-center\/|telemetry\/|checklist-preview\//);
    expect(others.filter(([, code]) => /timeStyle|hour: ?"(?:numeric|2-digit)"/.test(code)).map(([path]) => path)).toEqual([]);
  });
});

describe("amounts in US dollars", () => {
  // Everyone who reads them works in the United States: "US$ 3.715,00" and "3715,00 US$" were both reported as errors.
  it("writes them the American way, whatever the language", () => {
    expect(formatPrice(3715)).toBe("$3,715.00");
    expect(formatPrice(95.5)).toBe("$95.50");
    expect(formatPrice(-20)).toBe("-$20.00");
    expect(formatPrice(0)).toBe("$0.00");
    expect(formatPrice.length).toBeLessThanOrEqual(2);
  });

  it("has one place that writes them", () => {
    // scheduleLine.js reads what people paste, so it knows every way to write a price.
    const others = sourceFiles(/\/presentation\.js|scheduleLine\.js/);
    expect(others.length).toBeGreaterThan(200);
    expect(others.filter(([, code]) => /style: ?"currency"|US\$|\(USD\)/.test(code)).map(([path]) => path)).toEqual([]);
  });

  it.each(["en", "pt", "es"])("says when there is no amount in %s", (language) => {
    const translate = (key) => translateInLanguage(language, key);
    expect(formatPrice(null, translate)).toBe(translate("common.notProvided"));
    expect(formatPrice("", translate)).toBe(translate("common.notProvided"));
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

describe("a period in one line", () => {
  const plain = (value) => value.replace(/\s/g, " ");

  it.each([
    ["en", "Dec 14 – 20, 2026", "Dec 28, 2026 – Jan 3, 2027"],
    ["pt", "14 – 20 de dez. de 2026", "28 de dez. de 2026 – 3 de jan. de 2027"],
    ["es", "14–20 dic 2026", "28 dic 2026 – 3 ene 2027"],
  ])("says the month and the year once when both days share them, in %s", (language, sameMonth, acrossYears) => {
    expect(plain(formatDateRange("2026-12-14", "2026-12-20", language))).toBe(sameMonth);
    expect(plain(formatDateRange("2026-12-28", "2027-01-03", language))).toBe(acrossYears);
  });

  it.each([
    ["en", "Dec 14 – 20", "Dec 28, 2026 – Jan 3, 2027"],
    ["pt", "14 – 20 de dez.", "28 de dez. de 2026 – 3 de jan. de 2027"],
    ["es", "14–20 dic", "28 dic 2026 – 3 ene 2027"],
  ])("leaves out a year the reader already knows, unless the period crosses it, in %s", (language, sameMonth, acrossYears) => {
    expect(plain(formatDateRange("2026-12-14", "2026-12-20", language, { hasYear: false }))).toBe(sameMonth);
    expect(plain(formatDateRange("2026-12-28", "2027-01-03", language, { hasYear: false }))).toBe(acrossYears);
  });

  it("writes a single day once", () => {
    expect(plain(formatDateRange("2026-12-14", "2026-12-14", "en"))).toBe("Dec 14, 2026");
  });

  it("shows a value that is not a day as it came", () => {
    expect(formatDateRange("soon", "2026-12-20", "en")).toBe("soon – 2026-12-20");
  });
});
