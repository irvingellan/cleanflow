// When the install invite may appear. Pure rules plus small storage helpers, so the
// rules are tested without a browser. Nothing here leaves the device.
//
// Rule (Irving, 02/12/2026): every visit that is not running as the installed app
// suggests installing. "Not now" (or "I added it") only hides the card for the rest
// of that visit; the next visit in the browser asks again.

export const inviteAudiences = Object.freeze(["cleaner", "manager", "client"]);

const emptyState = Object.freeze({ visits: 0, doneAt: 0, dismissedThisVisit: false });

function storageKey(audience) {
  return `cleanflow.installInvite.${audience}`;
}

function dismissedKey(audience) {
  return `${storageKey(audience)}.dismissed`;
}

function safeStorage(kind) {
  try {
    return typeof window === "undefined" ? null : window[kind];
  } catch {
    return null;
  }
}

function readSessionFlag(session, key) {
  try {
    return Boolean(session?.getItem(key));
  } catch {
    return false;
  }
}

export function readInviteState(audience, storage = safeStorage("localStorage"), session = safeStorage("sessionStorage")) {
  const dismissedThisVisit = readSessionFlag(session, dismissedKey(audience));
  try {
    const parsed = JSON.parse(storage?.getItem(storageKey(audience)) || "null");
    if (!parsed || typeof parsed !== "object") return { ...emptyState, dismissedThisVisit };
    return {
      visits: Number.isFinite(parsed.visits) ? parsed.visits : 0,
      doneAt: Number.isFinite(parsed.doneAt) ? parsed.doneAt : 0,
      dismissedThisVisit,
    };
  } catch {
    return { ...emptyState, dismissedThisVisit };
  }
}

function writeInviteState(audience, state, storage = safeStorage("localStorage")) {
  const { dismissedThisVisit, ...stored } = state;
  try {
    storage?.setItem(storageKey(audience), JSON.stringify(stored));
  } catch {
    // Private mode or full storage: nothing to remember, the invite still works.
  }
  return state;
}

/** Count one visit per browser session (a reload is not a new visit). */
export function recordVisit(audience, { storage = safeStorage("localStorage"), session = safeStorage("sessionStorage") } = {}) {
  const state = readInviteState(audience, storage, session);
  const marker = `${storageKey(audience)}.counted`;
  try {
    if (session?.getItem(marker)) return state;
    session?.setItem(marker, "1");
  } catch {
    // Without session storage every load counts; the count is informational only.
  }
  return writeInviteState(audience, { ...state, visits: state.visits + 1 }, storage);
}

function hideForThisVisit(audience, session) {
  try {
    session?.setItem(dismissedKey(audience), "1");
  } catch {
    // Without session storage the card hides until the screen reloads.
  }
}

/** "Not now": hide until the next visit. */
export function dismissInvite(audience, { storage = safeStorage("localStorage"), session = safeStorage("sessionStorage") } = {}) {
  hideForThisVisit(audience, session);
  return { ...readInviteState(audience, storage, session), dismissedThisVisit: true };
}

/**
 * The person said they added it (or the browser confirmed). Remembered for reference,
 * and the card hides for this visit; if they come back through the browser, it asks again.
 */
export function markInstalled(audience, { now = Date.now(), storage = safeStorage("localStorage"), session = safeStorage("sessionStorage") } = {}) {
  hideForThisVisit(audience, session);
  const state = readInviteState(audience, storage, session);
  return writeInviteState(audience, { ...state, doneAt: now, dismissedThisVisit: true }, storage);
}

/**
 * Whether the invite card may show now. The menu entry is always available; this
 * only governs the card that appears on its own.
 */
export function shouldOfferInvite(state, { audience, standalone = false, installed = false, busy = false } = {}) {
  if (!inviteAudiences.includes(audience) || standalone || installed || busy) return false;
  return !state.dismissedThisVisit;
}
