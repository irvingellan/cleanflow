import { describe, expect, it } from "vitest";
import { foldText } from "./scheduleTextScan.js";
import { findDates, numericDateOrder } from "./scheduleDates.js";

// Tuesday. Every example below is fictitious.
const today = "2026-12-22";
const read = (text, options = {}) => findDates(foldText(text), { today, ...options });
const days = (text, options) => read(text, options).map((entry) => entry.date);

describe("dates written with numbers", () => {
  it("reads the only possible order when one side is above 12", () => {
    expect(days("12/28")).toEqual(["2026-12-28"]);
    expect(days("28/12")).toEqual(["2026-12-28"]);
    expect(days("2026-12-28")).toEqual(["2026-12-28"]);
    expect(days("28.12.2026")).toEqual(["2026-12-28"]);
    expect(days("12-28-26")).toEqual(["2026-12-28"]);
  });

  it("asks instead of guessing when day and month could be swapped", () => {
    const [entry] = read("05/01");
    expect(entry.date).toBeNull();
    expect(entry.options).toEqual({ mdy: "2027-05-01", dmy: "2027-01-05" });
  });

  it("follows the order the manager chose", () => {
    expect(days("05/01", { order: "dmy" })).toEqual(["2027-01-05"]);
    expect(days("05/01", { order: "mdy" })).toEqual(["2027-05-01"]);
  });

  it("lets a written weekday settle the order", () => {
    // 5 January 2027 is a Tuesday; 1 May 2027 is a Saturday.
    expect(days("terça 05/01")).toEqual(["2027-01-05"]);
    expect(days("Sat 5/1")).toEqual(["2027-05-01"]);
  });

  it("does not ask when both sides are the same number", () => {
    expect(days("1/1")).toEqual(["2027-01-01"]);
  });

  it("learns the order from the other dates of the same text", () => {
    expect(numericDateOrder(foldText("12/28, 1/5"), { today })).toBe("mdy");
    expect(numericDateOrder(foldText("28/12, 5/1"), { today })).toBe("dmy");
    expect(numericDateOrder(foldText("terça 05/01"), { today })).toBe("dmy");
    expect(numericDateOrder(foldText("5/1 e 6/1"), { today })).toBeNull();
    // Two people writing in different orders: no single rule.
    expect(numericDateOrder(foldText("12/28 e 29/12"), { today })).toBeNull();
  });

  it("ignores impossible dates, fractions and 24/7", () => {
    expect(days("31/02/2027")).toEqual([]);
    expect(days("2 1/2 bath, open 24/7")).toEqual([]);
  });
});

describe("the year that was not written", () => {
  it("moves January to next year", () => {
    expect(days("3 de janeiro")).toEqual(["2027-01-03"]);
  });
  it("keeps a day that has just passed in the past, so it can be flagged", () => {
    expect(days("20/12")).toEqual(["2026-12-20"]);
    expect(days("10 out")).toEqual(["2026-10-10"]);
  });
  it("respects a written year", () => {
    expect(days("Dec 28, 2027")).toEqual(["2027-12-28"]);
    expect(days("28 de dezembro de 2027")).toEqual(["2027-12-28"]);
  });
});

describe("dates written with words", () => {
  it.each([
    ["Dec 28", "2026-12-28"], ["December 28th", "2026-12-28"], ["28 Dec", "2026-12-28"], ["the 28th of December", "2026-12-28"],
    ["28 de dezembro", "2026-12-28"], ["28 dez", "2026-12-28"], ["1º de janeiro", "2027-01-01"], ["dezembro 28", "2026-12-28"],
    ["28 de diciembre", "2026-12-28"], ["dic 28", "2026-12-28"], ["5 ene", "2027-01-05"], ["10 fev", "2027-02-10"], ["28/dez", "2026-12-28"],
    ["dia 28", "2026-12-28"], ["dia 5", "2027-01-05"], ["el 28", "2026-12-28"], ["on the 5th", "2027-01-05"],
  ])("%s", (text, date) => expect(days(text)).toEqual([date]));

  it.each([
    ["hoje", "2026-12-22"], ["tomorrow", "2026-12-23"], ["amanhã", "2026-12-23"], ["mañana", "2026-12-23"],
    ["depois de amanhã", "2026-12-24"], ["day after tomorrow", "2026-12-24"], ["pasado mañana", "2026-12-24"],
    ["sexta", "2026-12-25"], ["sexta-feira", "2026-12-25"], ["Friday", "2026-12-25"], ["viernes", "2026-12-25"], ["Seg.", "2026-12-28"],
  ])("%s, counted from today", (text, date) => expect(days(text)).toEqual([date]));

  it("counts from the day the message was sent", () => {
    expect(days("amanhã", { base: "2026-12-20" })).toEqual(["2026-12-21"]);
  });

  it("asks which one when the weekday is today, or when the text says next", () => {
    expect(read("terça 10h")[0]).toMatchObject({ date: null, choices: ["2026-12-22", "2026-12-29"] });
    expect(read("next Friday")[0]).toMatchObject({ date: null, choices: ["2026-12-25", "2027-01-01"] });
    expect(read("sexta que vem")[0]).toMatchObject({ date: null, choices: ["2026-12-25", "2027-01-01"] });
  });

  it("flags a weekday that does not match its date", () => {
    expect(read("segunda 29/12")[0]).toMatchObject({ date: "2026-12-29", notes: ["weekdayMismatch"] });
    expect(read("terça 29/12")[0]).toMatchObject({ date: "2026-12-29", notes: [] });
  });

  it("says when the text asks for a repeating service", () => {
    expect(read("toda sexta")[0]).toMatchObject({ date: "2026-12-25", notes: ["repeats"] });
    expect(read("every Friday")[0]).toMatchObject({ date: "2026-12-25", notes: ["repeats"] });
  });

  it("does not take ordinary words for dates", () => {
    expect(days("vou ter 2 limpezas")).toEqual([]);
    expect(days("a segunda vez")).toEqual([]);
    expect(days("you may come")).toEqual([]);
    expect(days("out 11 / in 4")).toEqual([]);
    expect(days("10 de la mañana")).toEqual([]);
    expect(days("Oi Gabi, tudo bem?")).toEqual([]);
  });
});

describe("several dates together", () => {
  it.each([
    ["28/12, 31/12 e 03/01", ["2026-12-28", "2026-12-31", "2027-01-03"]],
    ["Dec 28, 31 and Jan 3", ["2026-12-28", "2026-12-31", "2027-01-03"]],
    ["28, 30 e 31 de dezembro", ["2026-12-28", "2026-12-30", "2026-12-31"]],
    ["dias 5, 12 e 19", ["2027-01-05", "2027-01-12", "2027-01-19"]],
    ["Dec 28 11am", ["2026-12-28"]],
    ["Dec 28, 2 cleaners", ["2026-12-28"]],
  ])("%s", (text, dates) => expect(days(text, { order: "dmy" })).toEqual(dates));

  it.each([
    ["28/12 a 02/01", "2026-12-28", "2027-01-02"],
    ["Dec 28 - Jan 2", "2026-12-28", "2027-01-02"],
    ["Dec 28-31", "2026-12-28", "2026-12-31"],
    ["28 a 31 de dezembro", "2026-12-28", "2026-12-31"],
    ["December 28, 2026 → January 2, 2027", "2026-12-28", "2027-01-02"],
    ["check-in 28/12, check-out 02/01", "2026-12-28", "2027-01-02"],
    ["entrada 28/12 saída 02/01", "2026-12-28", "2027-01-02"],
  ])("reads a stay as a cleaning on the day the guest leaves: %s", (text, from, to) => {
    expect(read(text, { order: "dmy" })).toMatchObject([{ date: to, stayFrom: from, notes: ["stay"] }]);
  });

  it("flags a date that is only an arrival", () => {
    expect(read("check-in 28/12")).toMatchObject([{ date: "2026-12-28", notes: ["arrival"] }]);
  });
});
