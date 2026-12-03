import { demoPhoneMessages, isDemoPhoneFrame } from "./demoAccess.js";

/**
 * The phone side of the demo bridge. It talks only to its own parent, on the
 * same origin, and accepts answers only from that parent.
 */
function fromParent(event) {
  return event.source === window.parent && event.origin === window.location.origin;
}

/** Asks the demo manager page for a cleaner session; resolves with a sign-in token. */
export function requestDemoPhoneSession({ timeoutMs = 20000 } = {}) {
  if (!isDemoPhoneFrame()) return Promise.reject(new Error("Not a demo phone."));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(reject, new Error("The demo phone did not get a session.")), timeoutMs);
    function finish(settle, value) {
      clearTimeout(timer);
      window.removeEventListener("message", listen);
      settle(value);
    }
    function listen(event) {
      if (!fromParent(event)) return;
      if (event.data?.type === demoPhoneMessages.session && typeof event.data.token === "string") finish(resolve, event.data.token);
      if (event.data?.type === demoPhoneMessages.sessionFailed) finish(reject, new Error("The demo phone did not get a session."));
    }
    window.addEventListener("message", listen);
    window.parent.postMessage({ type: demoPhoneMessages.needSession }, window.location.origin);
  });
}

/** Tells the demo manager page about a new offer or service, to show it as a simulated notification. */
export function postDemoPhoneNotice(notice) {
  if (!isDemoPhoneFrame()) return;
  window.parent.postMessage({ type: demoPhoneMessages.notice, notice }, window.location.origin);
}

/** Entries that were not in the previous agenda: the ones a real push would have announced. */
export function newAgendaNotices(previousKeys, entries) {
  const notices = [];
  for (const entry of entries || []) {
    const key = noticeKey(entry);
    if (!key || previousKeys.has(key)) continue;
    notices.push({
      key,
      kind: entry.kind === "OFFER" ? "OFFER" : "ASSIGNED",
      propertyName: typeof entry.propertyName === "string" ? entry.propertyName.slice(0, 80) : "",
      scheduledDate: typeof entry.scheduledDate === "string" ? entry.scheduledDate : "",
      scheduledStart: typeof entry.scheduledStart === "string" ? entry.scheduledStart : "",
    });
  }
  return notices;
}

export function noticeKey(entry) {
  if (!entry?.jobId) return null;
  if (entry.kind === "OFFER") return entry.offerStatus === "PENDING" ? `OFFER:${entry.jobId}` : null;
  return entry.kind === "ASSIGNED" ? `ASSIGNED:${entry.jobId}` : null;
}
