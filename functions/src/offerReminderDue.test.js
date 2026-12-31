import { describe, expect, it } from "vitest";
import { FIRST_ACCEPT_WINS } from "./firstAcceptWins.js";
import { offerReminderIsDue } from "./offerReminderDue.js";

const now = Date.parse("2026-11-14T18:00:00Z");
const hoursAgo = (hours) => ({ toMillis: () => now - hours * 60 * 60 * 1000 });
const job = {
  schemaVersion: 2, offerDistributionMode: FIRST_ACCEPT_WINS, operationalStatus: "OFFERED", scheduledDate: "2026-11-30",
  requiredCleanerCount: 1, assignedCleanerIds: [], checklistContextRevision: 4,
  automaticOfferBatch: { version: 2, capacity: 1, openingContextRevision: 4, currentContextRevision: 4 },
};
const offer = {
  cleanerId: "ana", offerDistributionMode: FIRST_ACCEPT_WINS, status: "PENDING", automaticOfferBatchVersion: 2,
  offeredChecklistContextRevision: 4, publicOfferExpiresAt: hoursAgo(-96), createdAt: hoursAgo(72),
};

describe("a reminder for whoever has not answered", () => {
  it("is due when the invitation is open and has been quiet since yesterday", () => {
    expect(offerReminderIsDue(offer, job, now)).toBe(true);
    expect(offerReminderIsDue({ ...offer, remindedAt: hoursAgo(20) }, job, now)).toBe(true);
    expect(offerReminderIsDue({ ...offer, createdAt: undefined }, job, now)).toBe(true);
  });

  it("is not due for anybody else", () => {
    for (const [reason, change, service] of [
      ["sent today", { createdAt: hoursAgo(19) }],
      ["reminded today", { remindedAt: hoursAgo(1) }],
      ["she declined", { status: "DECLINED" }],
      ["she accepted", { status: "ACCEPTED" }],
      ["withdrawn", { revokedAt: hoursAgo(2) }],
      ["somebody took the spot", {}, { offerDistributionClosedAt: hoursAgo(2) }],
      ["the job was deleted", {}, { archivedAt: hoursAgo(2) }],
      ["the day is over", { publicOfferExpiresAt: hoursAgo(1) }, { scheduledDate: "2026-11-12" }],
      ["offers confirmed one by one", { offerDistributionMode: undefined }, { offerDistributionMode: undefined }],
    ]) expect(offerReminderIsDue({ ...offer, ...change }, { ...job, ...service }, now), reason).toBe(false);
  });
});
