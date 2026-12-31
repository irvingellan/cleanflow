import { automaticOfferState } from "./firstAcceptWins.js";

// At most one reminder a day: yesterday afternoon's can be repeated today at noon.
const quietMs = 20 * 60 * 60 * 1000;

const lastHeardMs = (offer) => Math.max(...[offer.createdAt, offer.remindedAt].map((time) => time?.toMillis?.() ?? 0));

/** Whether this cleaner can be reminded now: her invitation is open, unanswered and quiet since yesterday. */
export function offerReminderIsDue(offer, job, now) {
  return offer.status === "PENDING" && automaticOfferState(offer, job, new Date(now)) === "available"
    && now - lastHeardMs(offer) >= quietMs;
}
