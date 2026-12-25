import { describe, expect, it } from "vitest";
import { foldText } from "./scheduleTextScan.js";
import { findTimes } from "./scheduleTimes.js";

const times = (text) => findTimes(foldText(text)).map((entry) => entry.time);

describe("start time", () => {
  it.each([
    ["11am", "11:00"], ["11 AM", "11:00"], ["11:30am", "11:30"], ["2pm", "14:00"], ["12pm", "12:00"], ["12:15 a.m.", "00:15"],
    ["11h", "11:00"], ["11h30", "11:30"], ["às 11", "11:00"], ["as 9h", "09:00"], ["at 10", "10:00"], ["@10", "10:00"], ["a las 11", "11:00"],
    ["13:00", "13:00"], ["9:30", "09:30"], ["às 3", "15:00"], ["at 2", "14:00"], ["3 da tarde", "15:00"], ["10 de la mañana", "10:00"],
    ["meio-dia", "12:00"], ["noon", "12:00"], ["mediodía", "12:00"], ["às 11 horas", "11:00"],
  ])("%s", (text, time) => expect(times(text)).toEqual([time]));

  it.each([
    ["11am-4pm", "11:00"], ["11-4pm", "11:00"], ["1-4pm", "13:00"], ["das 11h às 16h", "11:00"], ["11h às 16h", "11:00"],
    ["between 11 and 4", "11:00"], ["10:00 - 14:00", "10:00"], ["11am to 4pm", "11:00"], ["11a-4p", "11:00"],
  ])("a window starts at its first hour: %s", (text, time) => expect(times(text)).toEqual([time]));

  it("uses the guest's departure, not the next arrival", () => {
    expect(times("out 11 / in 4")).toEqual(["11:00"]);
    expect(times("checkout 10am, check-in 4pm")).toEqual(["10:00"]);
    expect(times("saída 11h entrada 16h")).toEqual(["11:00"]);
  });

  it("ignores when the next guest arrives, however it is written", () => {
    expect(times("out Dec 26 at 10am. New guest at 4pm")).toEqual(["10:00"]);
    expect(times("sai às 11h, próximo entra 15h")).toEqual(["11:00"]);
    expect(times("saída 11h, próximo hóspede chega às 16h")).toEqual(["11:00"]);
  });

  it("reads a short hour as the afternoon", () => {
    expect(times("Casa Verde, segunda, 2h")).toEqual(["14:00"]);
    expect(times("8h, 10h e 2h")).toEqual(["08:00", "10:00", "14:00"]);
  });

  it("reads an hour that closes the sentence", () => {
    expect(times("clean at 9 and at 11.")).toEqual(["09:00", "11:00"]);
    expect(times("mañana a las 9.")).toEqual(["09:00"]);
    expect(times("at 11.30")).toEqual(["11:30"]);
  });

  it("does not take durations and counts for a time", () => {
    expect(times("3h de limpeza")).toEqual([]);
    expect(times("3 hours")).toEqual([]);
    expect(times("por 4 horas")).toEqual([]);
    expect(times("2 cleaners, 3 bed 2 bath")).toEqual([]);
    expect(times("25:00")).toEqual([]);
  });
});
