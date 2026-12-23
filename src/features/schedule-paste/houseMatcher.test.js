import { describe, expect, it } from "vitest";
import { foldText } from "./scheduleTextScan.js";
import { createHouseMatcher } from "./houseMatcher.js";
import { houses } from "./scheduleFixtures.js";

const matcher = createHouseMatcher(houses);
const ids = (text) => matcher.find(foldText(text)).map(({ propertyId, options }) => propertyId ?? options);

describe("finding the house", () => {
  it.each([
    ["1820, Maple St. (2 bed 1 bath) Casa Lakeview", "maple"], ["1820 Maple", "maple"], ["1820 Maple Street", "maple"], ["maple st", "maple"],
    ["lakeview", "maple"], ["Casa Lake view", "maple"], ["BEACH HOUSE", "beach"], ["na beach house", "beach"], ["77 Ocean Blvd", "beach"], ["casa verde", "verde"],
    ["Loft 2", "loft2"], ["loft2", "loft2"], ["350 Cedar Ave #1", "loft1"], ["4100 March Lane", "sunset"], ["sunset", "sunset"],
  ])("%s", (text, id) => expect(ids(text)).toEqual([id]));

  it("forgives a typing mistake", () => {
    expect(ids("Suset villa")).toEqual(["sunset"]);
    expect(ids("Beech house")).toEqual(["beach"]);
    expect(ids("lakveiw")).toEqual(["maple"]);
  });

  it("offers every candidate when the text fits more than one house", () => {
    expect(ids("loft")).toEqual([["loft1", "loft2"]]);
    expect(ids("350 Cedar")).toEqual([["loft1", "loft2"]]);
  });

  it("uses the client only when no house was written", () => {
    expect(ids("Carla Nunes")).toEqual(["verde"]);
    expect(ids("casa da Carla")).toEqual(["verde"]);
    expect(ids("Ana Prado")).toEqual([["maple", "beach"]]);
    expect(ids("Beach House - Ana Prado")).toEqual(["beach"]);
  });

  it("finds several houses in reading order", () => {
    expect(ids("Loft 1, Casa Verde e Beach House")).toEqual(["loft1", "verde", "beach"]);
    expect(ids("Loft 1 e Loft 2")).toEqual(["loft1", "loft2"]);
  });

  it("does not see a house in ordinary words", () => {
    expect(ids("Oi Gabi, tudo bem? A casa está suja")).toEqual([]);
    expect(ids("2 bed 1 bath")).toEqual([]);
    expect(ids("the house is ready")).toEqual([]);
  });

  it("tells where the exact name is, so its numbers are not read as dates", () => {
    const [match] = matcher.findExact(foldText("4100 March Ln 28/12"));
    expect(match).toMatchObject({ propertyId: "sunset", index: 0, end: 13 });
    expect(matcher.findExact(foldText("sunset 28/12"))).toEqual([]);
  });
});
