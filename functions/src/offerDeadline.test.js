import { describe, expect, it } from "vitest";
import { offerDeadlineMs } from "./offerDeadline.js";

const at = (iso) => ({ toMillis: () => Date.parse(iso) });
// Sent on December 18 with the seven days every invitation is issued with.
const offer = { publicOfferExpiresAt: at("2026-12-25T23:06:00Z") };

describe("offerDeadlineMs", () => {
  it("keeps an unanswered invitation open until the service day is over, however early it was sent", () => {
    const deadline = offerDeadlineMs(offer, { scheduledDate: "2027-01-15" });
    expect(deadline).toBeGreaterThan(Date.parse("2027-01-15T23:59:00-08:00"));
    expect(deadline).toBeLessThan(Date.parse("2027-01-16T08:00:00-08:00"));
  });

  it("follows a service that changes day, in both directions", () => {
    expect(offerDeadlineMs(offer, { scheduledDate: "2027-02-20" })).toBeGreaterThan(Date.parse("2027-02-20T23:59:00-08:00"));
    expect(offerDeadlineMs(offer, { scheduledDate: "2027-01-05" })).toBeLessThan(Date.parse("2027-01-06T08:00:00-08:00"));
  });

  it("never ends before the date it was issued with, for a service of today or yesterday", () => {
    expect(offerDeadlineMs(offer, { scheduledDate: "2026-12-18" })).toBe(offer.publicOfferExpiresAt.toMillis());
  });

  it("keeps the issued date when the service has no usable day, and has none before it is issued", () => {
    for (const scheduledDate of [undefined, null, "", "2027-02-30", "soon"]) {
      expect(offerDeadlineMs(offer, { scheduledDate })).toBe(offer.publicOfferExpiresAt.toMillis());
    }
    expect(offerDeadlineMs(offer, undefined)).toBe(offer.publicOfferExpiresAt.toMillis());
    for (const missing of [undefined, {}, { publicOfferExpiresAt: null }, { publicOfferExpiresAt: { toMillis: () => NaN } }]) {
      expect(offerDeadlineMs(missing, { scheduledDate: "2027-01-15" })).toBeNull();
    }
  });
});
