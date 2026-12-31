import { describe, expect, it } from "vitest";
import { automaticOfferDisplayStatus, invitedCleanerIds } from "./automaticOffers.js";

const automatic = {
  schemaVersion: 2, offerDistributionMode: "FIRST_ACCEPT_WINS", requiredCleanerCount: 1, assignedCleanerIds: [],
  operationalStatus: "OFFERED", checklistContextRevision: 3,
  automaticOfferBatch: { version: 2, capacity: 1, openingContextRevision: 3, currentContextRevision: 3 },
};
const invitation = (cleanerId, offeredChecklistContextRevision) => ({
  id: cleanerId, cleanerId, automaticOfferBatchVersion: 2, offeredChecklistContextRevision,
});
const offers = [invitation("ana", 0), invitation("bia", 3)];

describe("automaticOfferDisplayStatus", () => {
  const sent = { ...invitation("bia", 3), status: "PENDING", publicOfferExpiresAt: { toMillis: () => Date.parse("2026-12-25T23:06:00Z") } };
  const january = { ...automatic, scheduledDate: "2027-01-15" };

  it("waits for an answer until the service day, not only for the week after sending", () => {
    const { automaticOfferBatch: _batch, ...legacy } = january;
    for (const job of [january, legacy]) {
      expect(automaticOfferDisplayStatus(job, sent, Date.parse("2026-12-31T08:00:00Z"))).toBe("AWAITING_ACCEPTANCE");
      expect(automaticOfferDisplayStatus(job, sent, Date.parse("2027-01-17T08:00:00Z"))).toBe("EXPIRED");
    }
  });
});

describe("invitedCleanerIds", () => {
  it("counts only the invitations of the open round", () => {
    expect(invitedCleanerIds(automatic, offers)).toEqual(["bia"]);
  });

  it("lets everybody be chosen once the round closed and a spot is free again", () => {
    const freed = { ...automatic, operationalStatus: "UNASSIGNED", checklistContextRevision: 5, offerDistributionClosedAt: "2099-01-02" };
    expect(invitedCleanerIds(freed, offers)).toEqual([]);
  });

  it("keeps every invitation of a service the manager confirms", () => {
    expect(invitedCleanerIds({ schemaVersion: 2, operationalStatus: "OFFERED" }, offers)).toEqual(["ana", "bia"]);
    expect(invitedCleanerIds({ operationalStatus: "OFFERED" }, [{ id: "ana" }])).toEqual(["ana"]);
  });
});
