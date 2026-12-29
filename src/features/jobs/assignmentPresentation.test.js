import { describe, expect, it } from "vitest";
import {
  assignedCleanerSummary,
  cleanerBesideStatus,
  earlierAnswers,
  getAssignmentAcknowledgmentState,
  takenOffOfferIds,
} from "./assignmentPresentation.js";

const translate = (key, values = {}) =>
  `${key}:${values.count ?? ""}`;
const fallback = "Not assigned";

describe("the cleaner beside a status", () => {
  const cleaner = (job) => cleanerBesideStatus(job, { "cleaner-1": "Ana Souza" }, (key) => key);

  it("names whoever has the service", () => {
    expect(cleaner({ operationalStatus: "ASSIGNED", assignedCleanerId: "cleaner-1" })).toBe("Ana Souza");
    expect(cleaner({ operationalStatus: "OFFERED", schemaVersion: 2, assignedCleanerIds: ["cleaner-1"] })).toBe("Ana Souza");
  });

  it("leaves the status to say that nobody has it, and explains any other status", () => {
    expect(cleaner({ operationalStatus: "UNASSIGNED" })).toBe("");
    expect(cleaner({ operationalStatus: "OFFERED" })).toBe("jobs.noCleanerYet");
  });
});

describe("cleaners who are no longer on the service", () => {
  const at = (time) => ({ toMillis: () => time });
  const job = { schemaVersion: 2, operationalStatus: "UNASSIGNED", assignedCleanerIds: [] };
  const left = (cleanerId, time = 5) => ({ cleanerId, isActive: false, removedAt: at(time) });
  const closed = (cleanerId, time) => ({ id: cleanerId, cleanerId, status: "INTERESTED", managerDecision: "NOT_SELECTED", managerDecisionAt: at(time) });

  it("tells an invitation closed by the removal from an interest the manager refused", () => {
    const offers = [closed("ana", 5), closed("bia", 9), closed("cida", 5)];
    expect([...takenOffOfferIds(job, offers, [left("ana"), left("bia")])]).toEqual(["ana"]);
  });

  it("covers whoever had accepted, until that cleaner is back", () => {
    const accepted = { id: "ana", cleanerId: "ana", status: "ACCEPTED" };
    expect([...takenOffOfferIds(job, [accepted], [])]).toEqual(["ana"]);
    const back = { ...job, operationalStatus: "ASSIGNED", assignedCleanerIds: ["ana"] };
    expect([...takenOffOfferIds(back, [accepted, closed("ana", 5)], [left("ana")])]).toEqual([]);
  });

  it("names what is known when choosing whom to invite", () => {
    const offers = [{ cleanerId: "ana", status: "DECLINED" }, { cleanerId: "bia", status: "DECLINED" }, { cleanerId: "cida", status: "PENDING" }];
    const assignments = [left("bia"), left("duda"), { cleanerId: "eva", isActive: true }];
    expect(Object.fromEntries(earlierAnswers(offers, assignments)))
      .toEqual({ ana: "offers.answeredNo", bia: "offers.takenOff", duda: "offers.takenOff" });
  });
});

describe("assignedCleanerSummary", () => {
  it("uses the fallback for a v2 Job without assigned cleaners", () => {
    expect(
      assignedCleanerSummary(
        { schemaVersion: 2, assignedCleanerIds: [] },
        {},
        translate,
        fallback,
      ),
    ).toBe(fallback);
  });

  it("prefers the current cleaner display name for a v2 Job", () => {
    expect(
      assignedCleanerSummary(
        { schemaVersion: 2, assignedCleanerIds: ["cleaner-1"] },
        { "cleaner-1": "Current Cleaner" },
        translate,
        fallback,
      ),
    ).toBe("Current Cleaner");
  });

  it("summarizes multiple assigned cleaners for a v2 Job", () => {
    expect(
      assignedCleanerSummary(
        {
          schemaVersion: 2,
          assignedCleanerIds: ["cleaner-1", "cleaner-2", "cleaner-1"],
        },
        {},
        translate,
        fallback,
      ),
    ).toBe("jobs.cleanersAssignedMany:2");
  });

  it("keeps the count fallback when v2 cleaner names are unavailable", () => {
    expect(
      assignedCleanerSummary(
        { schemaVersion: 2, assignedCleanerIds: ["cleaner-1"] },
        {},
        translate,
        fallback,
      ),
    ).toBe("jobs.cleanerAssignedOne:1");
  });

  it("keeps the legacy cleaner-name fallback behavior", () => {
    expect(
      assignedCleanerSummary(
        {
          assignedCleanerId: "cleaner-1",
          assignedCleanerName: "Legacy Cleaner",
        },
        { "cleaner-1": "Current Cleaner" },
        translate,
        fallback,
      ),
    ).toBe("Current Cleaner");
  });
});

describe("assignment acknowledgment presentation", () => {
  it("shows manager-direct assignments truthfully without an Offer confirmation", () => {
    const offers = [{ id: "offer-other", cleanerId: "cleaner-b", status: "INTERESTED" }];
    expect(getAssignmentAcknowledgmentState({
      cleanerId: "cleaner-a",
      source: "MANAGER_DIRECT",
      isActive: true,
    }, offers)).toBe("ASSIGNED_DIRECTLY");
    expect(getAssignmentAcknowledgmentState({
      cleanerId: "cleaner-a",
      source: "MANAGER_DIRECT",
      isActive: false,
    }, offers)).toBeNull();
  });

  it("shows awaiting and confirmed only for an acknowledgment tied to its source Offer", () => {
    const offers = [{ id: "offer-a", cleanerId: "cleaner-a", status: "INTERESTED" }];
    expect(getAssignmentAcknowledgmentState({
      sourceOfferId: "offer-a",
      cleanerId: "cleaner-a",
      isActive: true,
    }, offers))
      .toBe("AWAITING_CONFIRMATION");
    expect(getAssignmentAcknowledgmentState({
      isActive: true,
      cleanerId: "cleaner-a",
      sourceOfferId: "offer-a",
      cleanerAcknowledgedOfferId: "offer-a",
      cleanerAcknowledgedAt: { seconds: 10 },
    }, offers)).toBe("CONFIRMED");
    expect(getAssignmentAcknowledgmentState({
      isActive: true,
      cleanerId: "cleaner-a",
      sourceOfferId: "offer-b",
      cleanerAcknowledgedOfferId: "offer-a",
      cleanerAcknowledgedAt: { seconds: 10 },
    }, offers)).toBeNull();
    expect(getAssignmentAcknowledgmentState({ sourceOfferId: "offer-a", cleanerId: "cleaner-b", isActive: true }, offers)).toBeNull();
    expect(getAssignmentAcknowledgmentState({ sourceOfferId: "offer-a", cleanerId: "cleaner-a", isActive: false }, offers)).toBeNull();
    expect(getAssignmentAcknowledgmentState({})).toBeNull();
  });
});
