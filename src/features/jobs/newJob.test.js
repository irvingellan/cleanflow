import { describe, expect, it } from "vitest";
import { newJobInput, newJobPriceValues } from "./newJob.js";

const house = { id: "house-1", name: "Beach House", clientId: "client-1", clientName: "Ana Prado", defaultClientPrice: 150, defaultCleanerPrice: 90 };

describe("amounts of a new service", () => {
  it("starts with the prices saved for the house", () => {
    expect(newJobPriceValues({ property: house, serviceType: "STANDARD" })).toMatchObject({ clientMode: "FIXED", clientPrice: "150", cleanerMode: "FIXED", cleanerPayout: "90" });
  });

  it("leaves a missing price blank, never zero and never the price of another type", () => {
    expect(newJobPriceValues({ property: { id: "house-2" }, serviceType: "STANDARD" })).toMatchObject({ clientPrice: "", cleanerPayout: "" });
    expect(newJobPriceValues({ property: house, serviceType: "DEEP_CLEANING" })).toMatchObject({ clientPrice: "", cleanerPayout: "" });
  });

  it("starts by the hour for the types the manager charges by the hour", () => {
    expect(newJobPriceValues({ property: house, serviceType: "MOVE_IN_OUT" })).toMatchObject({ clientMode: "HOURLY", clientPrice: "45", cleanerMode: "HOURLY", cleanerPayout: "25" });
  });
});

describe("what is saved for a new service", () => {
  const values = {
    serviceType: "STANDARD", scheduledDate: "2026-12-28", scheduledStart: "11:00", guestName: "John", notes: " key under the mat ", requiredCleanerCount: "2",
    clientMode: "FIXED", clientPrice: "150", cleanerMode: "FIXED", cleanerPayout: "90", fixedPerCleaner: false,
  };

  it("copies the house, its client, the schedule and the prices", () => {
    expect(newJobInput(house, values)).toEqual({
      propertyId: "house-1", propertyName: "Beach House", clientId: "client-1", clientName: "Ana Prado", serviceType: "STANDARD",
      scheduledDate: "2026-12-28", scheduledStart: "11:00", clientPrice: 150, cleanerPayout: 90, notes: "key under the mat", guestName: "John", requiredCleanerCount: 2,
    });
  });

  it("leaves out the client and the count when there is nothing to say", () => {
    const input = newJobInput({ id: "house-2" }, { ...values, requiredCleanerCount: "1" });
    expect(input).toMatchObject({ propertyId: "house-2", propertyName: "", clientName: "" });
    expect(input).not.toHaveProperty("clientId");
    expect(input).not.toHaveProperty("requiredCleanerCount");
  });

  it("refuses an invalid price", () => {
    expect(newJobInput(house, { ...values, clientPrice: "abc" })).toBeNull();
  });
});
