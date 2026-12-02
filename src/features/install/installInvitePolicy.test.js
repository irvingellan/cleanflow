import { beforeEach, describe, expect, it } from "vitest";
import { dismissInvite, markInstalled, readInviteState, recordVisit, shouldOfferInvite } from "./installInvitePolicy.js";

const day = 24 * 60 * 60 * 1000;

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
  it("never appears on the first visit, and appears from the second", () => {
    const now = 1_000 * day;
    let state = recordVisit("cleaner", { storage, session });
    expect(shouldOfferInvite(state, { audience: "cleaner", now })).toBe(false);
    state = recordVisit("cleaner", { storage, session });
    expect(state.visits).toBe(1); // a reload is the same visit
    newSession();
    state = recordVisit("cleaner", { storage, session });
    expect(state.visits).toBe(2);
    expect(shouldOfferInvite(state, { audience: "cleaner", now })).toBe(true);
  });

  it("stays away while busy, in the installed app, or once installed", () => {
    const state = { visits: 5, dismissals: 0, dismissedAt: 0, doneAt: 0 };
    expect(shouldOfferInvite(state, { audience: "manager", busy: true })).toBe(false);
    expect(shouldOfferInvite(state, { audience: "manager", standalone: true })).toBe(false);
    expect(shouldOfferInvite(state, { audience: "manager", installed: true })).toBe(false);
    expect(shouldOfferInvite({ ...state, doneAt: 1 }, { audience: "manager" })).toBe(false);
    expect(shouldOfferInvite(state, { audience: "unknown" })).toBe(false);
  });

  it("comes back after 14 days for cleaners and 30 for the manager and owners", () => {
    const start = 2_000 * day;
    for (const [audience, days] of [["cleaner", 14], ["manager", 30], ["client", 30]]) {
      const state = { ...dismissInvite(audience, { now: start, storage }), visits: 3 };
      expect(shouldOfferInvite(state, { audience, now: start + (days - 1) * day })).toBe(false);
      expect(shouldOfferInvite(state, { audience, now: start + days * day })).toBe(true);
    }
  });

  it("stops asking after three dismissals", () => {
    const now = 3_000 * day;
    dismissInvite("cleaner", { now: now - 100 * day, storage });
    dismissInvite("cleaner", { now: now - 60 * day, storage });
    const state = { ...dismissInvite("cleaner", { now: now - 30 * day, storage }), visits: 9 };
    expect(state.dismissals).toBe(3);
    expect(shouldOfferInvite(state, { audience: "cleaner", now })).toBe(false);
  });

  it("remembers that the person added the app", () => {
    markInstalled("client", { now: 5, storage });
    expect(readInviteState("client", storage).doneAt).toBe(5);
  });

  it("treats unreadable storage as a first visit", () => {
    storage.setItem("cleanflow.installInvite.cleaner", "{not json");
    expect(readInviteState("cleaner", storage)).toEqual({ visits: 0, dismissals: 0, dismissedAt: 0, doneAt: 0 });
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(recordVisit("cleaner", { storage: broken, session: broken }).visits).toBe(1);
  });
});
