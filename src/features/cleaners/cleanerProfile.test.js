import { describe, expect, it } from "vitest";
import {
  cleanerToForm,
  createEmptyCleanerForm,
  normalizeCleanerPhone,
  normalizeCleanerPreferredLanguage,
} from "./cleanerProfile.js";

describe("Cleaner profile normalization", () => {
  it("requires an explicit language choice instead of copying the manager UI language", () => {
    expect(createEmptyCleanerForm()).toEqual({
      name: "",
      phone: "",
      preferredLanguage: "",
      active: true,
      cityOrRegion: "",
      teamType: "",
      internalNotes: "",
      preferredPaymentMethod: "",
      paymentContact: "",
    });
  });

  it("normalizes missing legacy profile fields without retaining stale form data", () => {
    expect(cleanerToForm({ id: "legacy-cleaner", name: "Ingrid" })).toEqual({
      name: "Ingrid",
      phone: "",
      preferredLanguage: "",
      active: true,
      cityOrRegion: "",
      teamType: "",
      internalNotes: "",
      preferredPaymentMethod: "",
      paymentContact: "",
    });
  });

  it.each([
    ["en", "en"],
    ["pt", "pt"],
    ["es", "es"],
    [undefined, "en"],
    ["fr", "en"],
  ])("uses a deterministic English compatibility fallback for %s", (value, expected) => {
    expect(normalizeCleanerPreferredLanguage(value)).toBe(expected);
  });
});

describe("normalizeCleanerPhone", () => {
  it("adds +1 to US numbers so the manager does not have to type it", () => {
    expect(normalizeCleanerPhone("949 555 1234")).toBe("+19495551234");
    expect(normalizeCleanerPhone("(949) 555-1234")).toBe("+19495551234");
    expect(normalizeCleanerPhone("1 949 555 1234")).toBe("+19495551234");
    expect(normalizeCleanerPhone("+55 84 99999 0000")).toBe("+5584999990000");
    expect(normalizeCleanerPhone("555-010")).toBe("555010");
  });
});
