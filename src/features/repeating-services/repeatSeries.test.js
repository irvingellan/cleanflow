import { describe, expect, it } from "vitest";
import { cleanerDays, copiedJobInput, isDeletable, readRepeatSeries, repeatEnding, servicesWithoutCleaner } from "./repeatSeries.js";

const today = "2026-12-26";
const rule = { frequency: "WEEKLY", weekdays: [2] };
const service = (id, scheduledDate, extra = {}) => ({
  id, scheduledDate, scheduledStart: "11:00", schemaVersion: 2, operationalStatus: "UNASSIGNED", assignedCleanerIds: [],
  repeat: { ...rule, seriesId: "first" }, ...extra,
});
const taken = (...assignedCleanerIds) => ({ operationalStatus: "ASSIGNED", assignedCleanerIds });
const ids = (jobs) => jobs.map(({ id }) => id);

describe("the repetition a service belongs to", () => {
  const first = service("first", "2026-12-29");
  const house = [
    first, service("second", "2027-01-05"), service("other", "2027-01-05", { repeat: null }),
    service("deleted", "2027-01-12", { archivedAt: "x" }), service("cancelled", "2027-01-12", { operationalStatus: "CANCELLED" }),
    service("last", "2027-01-19", { repeat: { ...rule, seriesId: "first", endsOn: "2027-01-19" } }),
  ];

  it("knows the ones that come next, where it ends and which one to copy", () => {
    const series = readRepeatSeries(first, house, today);
    expect(ids(series.following)).toEqual(["second", "last"]);
    expect(series).toMatchObject({ seriesId: "first", rule, endsOn: "2027-01-19", endIds: ["last"], model: { id: "last" }, continuesAfter: "2027-01-19" });
  });

  it("never hands the old end over to the next dates", () => {
    expect(readRepeatSeries(house.at(-1), house, today).rule).toEqual(rule);
  });

  it("looks from today when this one is in the past, and only ahead when it is in the future", () => {
    const past = service("past", "2026-12-15");
    const old = service("old", "2026-12-22");
    expect(ids(readRepeatSeries(past, [past, old, ...house], today).following)).toEqual(["first", "second", "last"]);
    expect(ids(readRepeatSeries(house[1], house, today).following)).toEqual(["last"]);
  });

  it("keeps the end of a repetition whose last service was deleted or moved", () => {
    const end = { repeat: { ...rule, seriesId: "first", endsOn: "2027-01-19" } };
    const series = readRepeatSeries(first, [first, service("moved", "2027-01-21", { ...end, archivedAt: "x" })], today);
    expect(series).toMatchObject({ endsOn: "2027-01-19", endIds: ["moved"], continuesAfter: "2027-01-19", model: { id: "first" }, following: [] });
  });

  it("continues a stopped one after its last service, and has nothing to copy when all are gone", () => {
    expect(readRepeatSeries(first, [first, service("second", "2027-01-05")], today)).toMatchObject({ endsOn: null, endIds: [], continuesAfter: "2027-01-05" });
    const gone = service("first", "2026-12-29", { archivedAt: "x" });
    expect(readRepeatSeries(gone, [gone], today)).toMatchObject({ model: null, following: [] });
  });

  it("asks for more dates in the last two weeks, and after the end", () => {
    expect(["2027-01-10", "2027-01-09", "2026-12-26", "2026-12-25", null].map((endsOn) => repeatEnding(endsOn, today)))
      .toEqual([null, "soon", "soon", "past", null]);
  });

  it("is nothing for a single service or a broken marker", () => {
    expect(readRepeatSeries(service("one", "2026-12-29", { repeat: null }), house, today)).toBeNull();
    expect(readRepeatSeries(service("one", "2026-12-29", { repeat: { seriesId: "x" } }), house, today)).toBeNull();
  });
});

describe("what can be done with the next ones", () => {
  it("offers a cleaner only the services that still need one and that she is not on", () => {
    const jobs = [
      service("open", "2027-01-05"), service("hers", "2027-01-12", taken("ana")), service("full", "2027-01-19", taken("bia")),
      service("pair", "2027-01-26", { ...taken("bia"), requiredCleanerCount: 2 }), service("offered", "2027-02-02", { operationalStatus: "OFFERED" }),
      service("automatic", "2027-02-09", { offerDistributionMode: "FIRST_ACCEPT_WINS" }),
      service("replacement", "2027-02-16", { manualReplacementOffer: { cleanerId: "bia" } }), service("started", "2027-02-23", { operationalStatus: "IN_PROGRESS" }),
    ];
    expect(ids(servicesWithoutCleaner(jobs, "ana"))).toEqual(["open", "pair"]);
  });

  it("deletes only what has not started", () => {
    expect(["UNASSIGNED", "OFFERED", "ASSIGNED", "IN_PROGRESS", "COMPLETED"].filter((operationalStatus) => isDeletable({ operationalStatus })))
      .toEqual(["UNASSIGNED", "OFFERED", "ASSIGNED"]);
    expect(isDeletable({ operationalStatus: "ASSIGNED", archivedAt: "x" })).toBe(false);
  });

  it("copies the house, the time, the prices and the notes, but never the guest or the approved hours", () => {
    const input = copiedJobInput({
      ...service("model", "2027-01-19", taken("ana")), propertyId: "house", propertyName: "Sample house", clientId: "client", clientName: "Sample client",
      serviceType: "DEEP", notes: "Keys at the door", guestName: "Sample guest", requiredCleanerCount: 2, cleanerPayout: 90,
      billing: { mode: "HOURLY", hourlyRateCents: 4500, hours: { approved: true, approvedMinutes: 180 } }, completedAt: "x", payoutId: "paid",
    });
    expect(input).toEqual({
      propertyId: "house", propertyName: "Sample house", clientId: "client", clientName: "Sample client", serviceType: "DEEP", scheduledStart: "11:00",
      notes: "Keys at the door", requiredCleanerCount: 2, clientPrice: undefined, cleanerPayout: 90, pay: undefined,
      billing: { mode: "HOURLY", hourlyRateCents: 4500 },
    });
    expect(copiedJobInput({ propertyId: "house" })).toMatchObject({ propertyName: "", clientName: "", notes: "", requiredCleanerCount: 1 });
  });
});

describe("the days of one cleaner", () => {
  const jobs = [service("a", "2027-01-05"), service("b", "2027-01-12"), service("c", "2027-01-19"), service("d", "2027-01-26", { scheduledStart: "" })];
  const blocks = [
    { cleanerId: "ana", startDate: "2027-01-11", endDate: "2027-01-13" }, { cleanerId: "bia", startDate: "2027-01-01", endDate: "2027-03-01" },
    { cleanerId: "ana", startDate: "2027-01-26", endDate: "2027-01-26", startTime: "08:00", endTime: "12:00" },
  ];
  const cleanerJobs = [service("x", "2027-01-19", taken("ana")), service("y", "2027-01-19", { ...taken("ana"), operationalStatus: "COMPLETED" })];

  it("leaves out her days off, and marks the days with another service without leaving them out", () => {
    expect(cleanerDays(jobs, { cleanerId: "ana", blocks, cleanerJobs, choices: {} })).toEqual([
      { key: "a", date: "2027-01-05", isOff: false, isBusy: false, isSelected: true },
      { key: "b", date: "2027-01-12", isOff: true, isBusy: false, isSelected: false },
      { key: "c", date: "2027-01-19", isOff: false, isBusy: true, isSelected: true },
      { key: "d", date: "2027-01-26", isOff: true, isBusy: false, isSelected: false },
    ]);
  });

  it("follows what the manager chose", () => {
    const days = cleanerDays(jobs, { cleanerId: "ana", blocks, cleanerJobs, choices: { a: false, b: true } });
    expect(days.map(({ isSelected }) => isSelected)).toEqual([false, true, true, false]);
  });
});
