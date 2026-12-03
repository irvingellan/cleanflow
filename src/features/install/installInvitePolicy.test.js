import { beforeEach, describe, expect, it } from "vitest";
import { dismissInvite, markInstalled, readInviteState, recordVisit, shouldOfferInvite } from "./installInvitePolicy.js";

function memoryStorage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), values };
}

let storage;
let session;
beforeEach(() => {
  storage = memoryStorage();
  session = memoryStorage();
});

function newSession() {
  session = memoryStorage();
}

describe("install invite policy", () => {
  it("appears on every browser visit, starting with the first", () => {
    let state = recordVisit("cleaner", { storage, session });
    expect(state.visits).toBe(1);
    expect(shouldOfferInvite(state, { audience: "cleaner" })).toBe(true);
    state = recordVisit("cleaner", { storage, session });
    expect(state.visits).toBe(1); // a reload is the same visit
    newSession();
    state = recordVisit("cleaner", { storage, session });
    expect(state.visits).toBe(2);
    expect(shouldOfferInvite(state, { audience: "cleaner" })).toBe(true);
  });

  it("never appears inside the installed app, when the browser knows it is installed, or while busy", () => {
    const state = { visits: 5, doneAt: 0, dismissedThisVisit: false };
    expect(shouldOfferInvite(state, { audience: "manager", standalone: true })).toBe(false);
    expect(shouldOfferInvite(state, { audience: "manager", installed: true })).toBe(false);
    expect(shouldOfferInvite(state, { audience: "manager", busy: true })).toBe(false);
    expect(shouldOfferInvite(state, { audience: "unknown" })).toBe(false);
  });

  it("Not now hides it only for this visit, however many times it is said", () => {
    for (let visit = 0; visit < 5; visit += 1) {
      newSession();
      expect(shouldOfferInvite(recordVisit("client", { storage, session }), { audience: "client" })).toBe(true);
      const dismissed = dismissInvite("client", { storage, session });
      expect(shouldOfferInvite(dismissed, { audience: "client" })).toBe(false);
      expect(shouldOfferInvite(readInviteState("client", storage, session), { audience: "client" })).toBe(false);
    }
  });

  it("I added it hides it for this visit, and the next browser visit asks again", () => {
    const state = markInstalled("manager", { now: 5, storage, session });
    expect(state.doneAt).toBe(5);
    expect(shouldOfferInvite(state, { audience: "manager" })).toBe(false);
    newSession();
    expect(shouldOfferInvite(recordVisit("manager", { storage, session }), { audience: "manager" })).toBe(true);
  });

  it("treats unreadable storage as a first visit", () => {
    storage.setItem("cleanflow.installInvite.cleaner", "{not json");
    expect(readInviteState("cleaner", storage, session)).toEqual({ visits: 0, doneAt: 0, dismissedThisVisit: false });
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    const state = recordVisit("cleaner", { storage: broken, session: broken });
    expect(state.visits).toBe(1);
    expect(shouldOfferInvite(state, { audience: "cleaner" })).toBe(true);
  });
});
