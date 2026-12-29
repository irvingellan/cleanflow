import { describe, expect, it } from "vitest";
import { monthTitle, repeatLabel, repeatLanguages, repeatMessage, weekdayName } from "./repeatMessages.js";

const languages = ["en", "pt", "es"];
const labels = (rule) => languages.map((language) => repeatLabel(rule, language));

describe("the words of a repetition", () => {
  it("has every text in every language, with the same blanks", () => {
    const blanks = (text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();
    for (const language of languages) {
      expect(Object.keys(repeatLanguages[language]).sort()).toEqual(Object.keys(repeatLanguages.en).sort());
      for (const [key, text] of Object.entries(repeatLanguages[language])) {
        expect(text.trim(), key).not.toBe("");
        expect(blanks(text), key).toEqual(blanks(repeatLanguages.en[key]));
      }
    }
  });

  it("says one or many", () => {
    expect(repeatMessage("pt", "create", { count: 1 })).toBe("Criar 1 serviço");
    expect(repeatMessage("pt", "create", { count: 9 })).toBe("Criar 9 serviços");
    expect(repeatMessage("fr", "create", { count: 9 })).toBe("Create 9 jobs");
  });

  it("names a weekly repetition the way people say it", () => {
    expect(labels({ frequency: "WEEKLY", weekdays: [2] })).toEqual(["Every Tuesday", "Toda terça-feira", "Todos los martes"]);
    expect(labels({ frequency: "WEEKLY", weekdays: [6] })).toEqual(["Every Saturday", "Todo sábado", "Todos los sábados"]);
    expect(labels({ frequency: "WEEKLY", weekdays: [0] })).toEqual(["Every Sunday", "Todo domingo", "Todos los domingos"]);
    expect(labels({ frequency: "WEEKLY", weekdays: [1, 3, 5] }))
      .toEqual(["Every week · Mon, Wed and Fri", "Toda semana · seg, qua e sex", "Cada semana · lun, mié y vie"]);
  });

  it("names the weeks in between", () => {
    expect(labels({ frequency: "EVERY_2_WEEKS", weekdays: [2] }))
      .toEqual(["Every 2 weeks · Tuesday", "A cada 2 semanas · terça-feira", "Cada 2 semanas · martes"]);
    expect(labels({ frequency: "EVERY_4_WEEKS", weekdays: [2, 5] }))
      .toEqual(["Every 4 weeks · Tue and Fri", "A cada 4 semanas · ter e sex", "Cada 4 semanas · mar y vie"]);
  });

  it("names the day of the month by its weekday", () => {
    expect(labels({ frequency: "MONTHLY", weekdays: [2], weekOfMonth: 2 }))
      .toEqual(["Once a month · 2nd Tuesday", "Uma vez por mês · 2ª terça-feira", "Una vez al mes · 2.º martes"]);
    expect(labels({ frequency: "MONTHLY", weekdays: [6], weekOfMonth: 1 }))
      .toEqual(["Once a month · 1st Saturday", "Uma vez por mês · 1º sábado", "Una vez al mes · 1.er sábado"]);
    expect(labels({ frequency: "MONTHLY", weekdays: [5], weekOfMonth: -1 }))
      .toEqual(["Once a month · last Friday", "Uma vez por mês · última sexta-feira", "Una vez al mes · último viernes"]);
    expect(repeatLabel({ frequency: "MONTHLY", weekdays: [0], weekOfMonth: -1 }, "pt")).toBe("Uma vez por mês · último domingo");
    expect(repeatLabel({ frequency: "MONTHLY", weekdays: [3], weekOfMonth: 3 }, "en")).toBe("Once a month · 3rd Wednesday");
  });

  it("titles a month, with the year only when it is not this one", () => {
    expect(languages.map((language) => monthTitle("2027-01-05", "2026-12-26", language))).toEqual(["January 2027", "Janeiro de 2027", "Enero de 2027"]);
    expect(monthTitle("2026-12-29", "2026-12-26", "pt")).toBe("Dezembro");
  });

  it("writes weekdays without the dot of the abbreviation", () => {
    expect(languages.map((language) => weekdayName(3, language, "short"))).toEqual(["Wed", "qua", "mié"]);
  });
});
