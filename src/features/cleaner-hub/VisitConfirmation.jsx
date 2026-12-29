import { HubIcon } from "./HubIcon.jsx";
import { addDaysToKey } from "./cleanerAgendaModel.js";

/** Asks who has a service today or tomorrow to say they are coming. A new time is answered first. */
export function VisitConfirmation({ t, entry, today }) {
  if (entry.kind !== "ASSIGNED" || entry.jobStatus !== "ASSIGNED" || entry.reschedule?.state === "PENDING"
    || ![today, addDaysToKey(today, 1)].includes(entry.scheduledDate)) return null;
  if (entry.visitConfirmed || entry.visitState === "confirmed") {
    return <p className="hb-reschedule-result hb-visit-done" role="status"><HubIcon name="check" size={16} />{t("hb.visit.done")}</p>;
  }
  const isSending = entry.visitState === "sending";
  return (
    <div className="hb-reschedule">
      <strong className="hb-reschedule-heading">{t(entry.scheduledDate === today ? "hb.visit.today" : "hb.visit.tomorrow")}</strong>
      <div className="hb-reschedule-actions">
        <button type="button" className="button button--primary" disabled={isSending} onClick={entry.confirmVisit}>
          {t(isSending ? "hb.visit.sending" : "hb.visit.confirm")}
        </button>
      </div>
      {["error", "stale"].includes(entry.visitState)
        ? <p role="alert">{t(`hb.visit.${entry.visitState}`)}</p>
        : <p>{t("hb.visit.cannot")}</p>}
    </div>
  );
}
