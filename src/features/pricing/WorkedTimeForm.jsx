import { useState } from "react";
import { hourlyAmountCents } from "../../../functions/src/hourlyAmount.js";
import { leaveOnScroll } from "../../components/leaveOnScroll.js";
import { formatPrice } from "../../lib/presentation.js";
import { workedTimeMessages } from "./workedTimeMessages.js";
import { clockDuration, endsNextDay, formatClockRange } from "./workClock.js";
import "./workedTime.css";

const managerButtons = { primary: "button button--primary", secondary: "button button--secondary" };

/** 125 → "2 h 05 min", 45 → "45 min", 120 → "2 h". */
export function formatWorkedMinutes(total) {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!hours) return `${minutes} min`;
  return minutes ? `${hours} h ${String(minutes).padStart(2, "0")} min` : `${hours} h`;
}

function split(total) {
  return Number.isInteger(total) && total >= 0
    ? { hours: String(Math.floor(total / 60)), minutes: String(total % 60) }
    : { hours: "", minutes: "" };
}

/**
 * `detail` goes right under the reported hours, e.g. the manager's view of the app's own record.
 * `completesJob`: this save also completes the service, so the button says it.
 * `rateCents`: what an hour is worth, to show the pay of the typed hours before saving.
 */
export function WorkedTimeForm({ language, work, onSave, onRemoveApproval, detail = null, allowSave = true, manager = false, completesJob = false,
  rateCents = null, touchUp = false, paid = false, buttons = managerButtons }) {
  const [draft, setDraft] = useState(null);
  const [result, setResult] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const t = workedTimeMessages(language);
  const approvedMinutes = manager ? result?.minutes ?? work?.approvedMinutes : work?.approvedMinutes;
  const reportedMinutes = manager ? work?.reportedMinutes : result?.minutes ?? work?.reportedMinutes;
  const reportedStart = manager ? work?.reportedStart : result?.start ?? work?.reportedStart;
  const reportedEnd = manager ? work?.reportedEnd : result?.end ?? work?.reportedEnd;
  // "9:05 AM – 12:20 PM · 3 h 15 min" when she sent clock times; older reports only have the total.
  const reported = minutes => [formatClockRange(reportedStart, reportedEnd, language, t.nextDay), formatWorkedMinutes(minutes)]
    .filter(Boolean).join(" · ");
  const canEdit = allowSave && !paid && (manager || reportedMinutes == null);

  async function removeApproval() {
    setSaving(true);
    setError(false);
    try {
      await onRemoveApproval();
      setResult(null);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (approvedMinutes != null && !correcting) {
    const payoutCents = (manager ? result?.payoutCents : undefined) ?? work?.payoutCents;
    const money = payoutCents == null ? "" : formatPrice(payoutCents / 100);
    return <>
      {reportedMinutes != null && <p className="worked-time__note">{manager ? t.reportedByCleaner : t.submitted} · {reported(reportedMinutes)}</p>}
      {detail}
      <p role="status" className="worked-time__note">{t.approved} · {formatWorkedMinutes(approvedMinutes)}{money && ` · ${money}`}{money && work?.adjusted && ` (${t.adjusted})`}</p>
      {manager && !paid && (canEdit || onRemoveApproval) && <div className="worked-time__actions">
        {canEdit && <button type="button" className={buttons.secondary} disabled={saving}
          onClick={() => { setError(false); setDraft(split(approvedMinutes)); setCorrecting(true); }}>{t.correct}</button>}
        {onRemoveApproval && <button type="button" className={buttons.secondary}
          disabled={saving} onClick={removeApproval}>{t.removeApproval}</button>}
      </div>}
      {error && <p role="alert">{error === "submitted" ? t.alreadySubmitted : t.failed}</p>}
    </>;
  }

  // The manager approves or corrects a total; the cleaner types when she started and finished.
  const value = draft ?? (manager ? split(reportedMinutes ?? (touchUp ? 120 : null)) : { start: "", end: "" });
  const total = manager ? (Number(value.hours) || 0) * 60 + (Number(value.minutes) || 0) : clockDuration(value.start, value.end);
  const empty = manager ? value.hours === "" && value.minutes === "" : !value.start || !value.end;
  // The server rounds to 5 minutes, so a cleaner's 1 or 2 minutes would become 0 h.
  const tooShort = !manager && !empty && total !== null && total < 3;
  const invalid = empty || total === null || total > 1440 || tooShort;
  // The server saves multiples of 5 minutes: the manager sees that total and its pay, never the raw one.
  const savedTotal = Math.round(total / 5) * 5;
  const pay = manager && rateCents !== null && !invalid ? hourlyAmountCents(rateCents, savedTotal) : null;
  const typesFirst = manager && canEdit && reportedMinutes == null;
  const change = field => event => setDraft({ ...value, [field]: manager ? event.target.value : event.target.value.slice(0, 5) });

  async function submit(event) {
    event.preventDefault();
    if (invalid || !canEdit || saving) return;
    if (!manager && !confirming) {
      setConfirming(true);
      setError(false);
      return;
    }
    setSaving(true);
    setError(false);
    try {
      const times = manager ? null : { start: value.start, end: value.end };
      setResult({ ...await onSave(manager ? total : times), ...times });
      setDraft(null);
      setConfirming(false);
      setCorrecting(false);
    } catch (error) {
      setError(error.details?.reason === "worked-time-already-submitted" ? "submitted" : true);
    } finally {
      setSaving(false);
    }
  }

  // The manager approves what a cleaner sent, or simply saves what she typed herself.
  const managerAction = reportedMinutes == null && !correcting
    ? completesJob ? t.saveAndComplete : t.saveHours
    : completesJob ? t.approveAndComplete : t.approve;

  return <>
    {!(typesFirst && correcting) && <p role="status" className="worked-time__note">
      {reportedMinutes != null ? `${t.waiting} · ${reported(reportedMinutes)}` : typesFirst ? t.typeThem : t.unreported}
    </p>}
    {detail}
    {canEdit && <form onSubmit={submit} className="worked-time-form">
      {manager ? <div className="worked-time-form__fields">
        <label>{t.hours}<input type="number" inputMode="numeric" min="0" max="24" step="1" onWheel={leaveOnScroll}
          value={value.hours} onChange={change("hours")} disabled={saving || confirming} /></label>
        <label>{t.minutes}<input type="number" inputMode="numeric" min="0" max="59" step="1" onWheel={leaveOnScroll}
          value={value.minutes} onChange={change("minutes")} disabled={saving || confirming} /></label>
      </div> : <div className="worked-time-form__fields">
        <label>{t.startedAt}<input type="time" step="60" value={value.start} onChange={change("start")} disabled={saving || confirming} /></label>
        <label>{t.endedAt}<input type="time" step="60" value={value.end} onChange={change("end")} disabled={saving || confirming} /></label>
      </div>}
      {!empty && !tooShort && total > 0 && <p>{t.total}: {formatWorkedMinutes(manager ? savedTotal : total)}{pay !== null && ` · ${formatPrice(pay / 100)}`}
        {!manager && endsNextDay(value.start, value.end) && ` (${t.nextDay})`}</p>}
      {tooShort && <p role="alert">{t.sameTime}</p>}
      {touchUp && manager ? <p>{t.touchUp}</p> : !empty && savedTotal !== total && <p>{t.rounding}</p>}
      {confirming && <p role="status">{t.confirmSubmission}</p>}
      {completesJob && <p>{t.completesJob}</p>}
      <div className="worked-time__actions">
        <button type="submit" className={buttons.primary} disabled={saving || invalid}>
          {saving ? t.saving : manager ? managerAction : confirming ? t.send : t.save}
        </button>
        {confirming && <button type="button" className={buttons.secondary} disabled={saving}
          onClick={() => { setConfirming(false); setError(false); }}>{t.cancel}</button>}
        {correcting && <button type="button" className={buttons.secondary} disabled={saving}
          onClick={() => { setDraft(null); setCorrecting(false); }}>{t.cancel}</button>}
      </div>
      {error && <p role="alert">{error === "submitted" ? t.alreadySubmitted : t.failed}</p>}
    </form>}
  </>;
}
