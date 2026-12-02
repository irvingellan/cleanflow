// When the install invite may appear. Pure rules plus small storage helpers, so the
// rules are tested without a browser. Nothing here leaves the device.

const dayMs = 24 * 60 * 60 * 1000;

/** Per audience: from which visit, how long "Not now" lasts, how many times we ask. */
export const invitePolicies = Object.freeze({
  cleaner: Object.freeze({ fromVisit: 2, cooldownDays: 14, maxDismissals: 3 }),
  manager: Object.freeze({ fromVisit: 2, cooldownDays: 30, maxDismissals: 3 }),
  client: Object.freeze({ fromVisit: 2, cooldownDays: 30, maxDismissals: 3 }),
});

const emptyState = Object.freeze({ visits: 0, dismissals: 0, dismissedAt: 0, doneAt: 0 });

function storageKey(audience) {
  return `cleanflow.installInvite.${audience}`;
}

function safeStorage(kind) {
  try {
    return typeof window === "undefined" ? null : window[kind];
  } catch {
    return null;
  }
}

export function readInviteState(audience, storage = safeStorage("localStorage")) {
  try {
    const parsed = JSON.parse(storage?.getItem(storageKey(audience)) || "null");
    if (!parsed || typeof parsed !== "object") return { ...emptyState };
    return {
      visits: Number.isFinite(parsed.visits) ? parsed.visits : 0,
      dismissals: Number.isFinite(parsed.dismissals) ? parsed.dismissals : 0,
      dismissedAt: Number.isFinite(parsed.dismissedAt) ? parsed.dismissedAt : 0,
      doneAt: Number.isFinite(parsed.doneAt) ? parsed.doneAt : 0,
    };
  } catch {
    return { ...emptyState };
  }
}

function writeInviteState(audience, state, storage = safeStorage("localStorage")) {
  try {
    storage?.setItem(storageKey(audience), JSON.stringify(state));
  } catch {
    // Private mode or full storage: the invite simply behaves like a first visit.
  }
  return state;
}

/** Count one visit per browser session (a reload is not a new visit). */
export function recordVisit(audience, { storage = safeStorage("localStorage"), session = safeStorage("sessionStorage") } = {}) {
  const state = readInviteState(audience, storage);
  const marker = `${storageKey(audience)}.counted`;
  try {
    if (session?.getItem(marker)) return state;
    session?.setItem(marker, "1");
  } catch {
    // Without session storage every load counts; that only brings the invite earlier.
  }
  return writeInviteState(audience, { ...state, visits: state.visits + 1 }, storage);
}

export function dismissInvite(audience, { now = Date.now(), storage = safeStorage("localStorage") } = {}) {
  const state = readInviteState(audience, storage);
  return writeInviteState(audience, { ...state, dismissals: state.dismissals + 1, dismissedAt: now }, storage);
}

/** The person said they added it (or the browser confirmed). The card stops for good. */
export function markInstalled(audience, { now = Date.now(), storage = safeStorage("localStorage") } = {}) {
  const state = readInviteState(audience, storage);
  return writeInviteState(audience, { ...state, doneAt: now }, storage);
}

/**
 * Whether the invite card may show now. The menu entry is always available; this
 * only governs the card that appears on its own.
 */
export function shouldOfferInvite(state, { audience, now = Date.now(), standalone = false, installed = false, busy = false } = {}) {
  const policy = invitePolicies[audience];
  if (!policy || standalone || installed || busy) return false;
  if (state.doneAt) return false;
  if (state.visits < policy.fromVisit) return false;
  if (state.dismissals >= policy.maxDismissals) return false;
  if (state.dismissedAt && now - state.dismissedAt < policy.cooldownDays * dayMs) return false;
  return true;
}
