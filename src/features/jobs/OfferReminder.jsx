import { useRef, useState } from "react";
import { offerReminderIsDue } from "../../../functions/src/offerReminderDue.js";
import { formatCreatedAt } from "../../lib/presentation.js";
import { inboxMessage } from "../notifications/notificationInboxMessages.js";
import { offerReminderMessages } from "./offerReminderMessages.js";

function outcomeText({ reminded, missed }, cleanerNamesById, language) {
  if (reminded.length === 0) return offerReminderMessages[language].nobody;
  const count = reminded.length - missed.length;
  const names = new Intl.ListFormat(language).format(missed.map((id) => cleanerNamesById[id]).filter(Boolean));
  return [
    count > 0 && inboxMessage(language, "inbox.reached", { count }),
    names && inboxMessage(language, "inbox.missed", { names }),
  ].filter(Boolean).join(" ");
}

/** One tap reminds every cleaner who has not answered. Only there while somebody can be reminded. */
export function OfferReminder({ job, offers, cleanerNamesById, language, onRemind }) {
  const sending = useRef(false);
  const [state, setState] = useState({ status: "idle" });
  const text = offerReminderMessages[language];
  const waiting = offers.filter((offer) => offer.status === "PENDING" && !offer.revokedAt);
  const isDue = waiting.some((offer) => offerReminderIsDue(offer, job, Date.now()));
  const last = waiting.map((offer) => offer.remindedAt).filter(Boolean)
    .reduce((latest, time) => (latest && latest.toMillis() >= time.toMillis() ? latest : time), null);

  async function remind() {
    if (sending.current) return;
    sending.current = true;
    setState({ status: "sending" });
    try {
      setState({ status: "sent", outcome: await onRemind() });
    } catch {
      setState({ status: "failed" });
    } finally {
      sending.current = false;
    }
  }

  return (
    <>
      {isDue && (
        <button className="button" type="button" onClick={remind} disabled={state.status === "sending"}>{text.remind}</button>
      )}
      {state.status === "sent" && (
        <p className="offer-reminder__note" role="status">{outcomeText(state.outcome, cleanerNamesById, language)}</p>
      )}
      {state.status === "failed" && <p className="offer-reminder__note form-error" role="alert">{text.failed}</p>}
      {state.status === "idle" && !isDue && last && (
        <p className="offer-reminder__note">{text.lastSent.replace("{when}", formatCreatedAt(last, language))}</p>
      )}
    </>
  );
}
