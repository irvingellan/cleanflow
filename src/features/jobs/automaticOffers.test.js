import { describe, expect, it } from "vitest";
import { invitedCleanerIds } from "./automaticOffers.js";

const automatic = {
  schemaVersion: 2, offerDistributionMode: "FIRST_ACCEPT_WINS", requiredCleanerCount: 1, assignedCleanerIds: [],
  operationalStatus: "OFFERED", checklistContextRevision: 3,
  automaticOfferBatch: { version: 2, capacity: 1, openingContextRevision: 3, currentContextRevision: 3 },
};
const invitation = (cleanerId, offeredChecklistContextRevision) => ({
  id: cleanerId, cleanerId, automaticOfferBatchVersion: 2, offeredChecklistContextRevision,
});
const offers = [invitation("ana", 0), invitation("bia", 3)];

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
