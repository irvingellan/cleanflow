import { useEffect, useState } from "react";
import { validAdjustedPayCents } from "../../../functions/src/cleanerPayAmount.js";
import { LoadError } from "../../components/LoadError.jsx";
import { MoneyInput } from "../../components/MoneyInput.jsx";
import { formatPrice } from "../../lib/presentation.js";
import { useReturnRefresh } from "../../lib/returnRefresh.js";
import { centsFromDollars } from "../billing/billingStatementModel.js";
import { cleanerPayMessages } from "./cleanerPayMessages.js";
import { cleanerPayRows } from "./cleanerPayRows.js";
import { pricingMessage } from "./pricingMessages.js";
import { adjustCleanerPay, askCleanerPayChange } from "./cleanerPayService.js";
import "./cleanerPay.css";

const adjustableStatuses = ["ASSIGNED", "IN_PROGRESS", "COMPLETED"];

function CleanerPayRow({ job, assignment, pay, accepted, differs, name, t, translate, language, onRefresh }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const paid = Boolean(job.payoutId || job.payoutPaidAt || job.payoutIdsByCleaner?.[assignment.cleanerId]);
  const money = (cents) => formatPrice(cents / 100, translate);
  const canAdjust = !pay.unverified && !pay.needsHours && !paid && !job.archivedAt && adjustableStatuses.includes(job.operationalStatus);
  const terms = ({ mode, cents }) => (mode === "HOURLY" ? pricingMessage(language, "perHour", { value: money(cents) }) : money(cents));
  // A manual adjustment already decides this cleaner's amount, and a paid amount is history.
  const showDiffers = differs && !paid && !job.archivedAt && (pay.adjustedCents === null || accepted);
  // The agreed amount only changes if the cleaner says yes. A question stays open until it is answered or
  // cancelled, or until what she earns changes for another reason: then the server refuses the answer.
  const question = assignment.payProposal;
  const isWaiting = question?.state === "PENDING" && question.fromCents === pay.cents && !paid && !job.archivedAt;
  const isDeclined = showDiffers && question?.state === "DECLINED" && question.amountCents === differs.current.cents;
  const canAsk = showDiffers && canAdjust && ![differs.agreed.mode, differs.current.mode].includes("HOURLY")
    && !isDeclined && !(isWaiting && question.amountCents === differs.current.cents);
  // Her answer says more than "Question sent."
  useEffect(() => {
    if (["ACCEPTED", "DECLINED"].includes(question?.state)) setFeedback(null);
  }, [question?.proposalId, question?.state]);
  const aboutHer = (text, cents) => text.replace("{name}", name).replace("{amount}", money(cents));

  async function ask(amountCents) {
    setSaving(true);
    setFeedback(null);
    try {
      await askCleanerPayChange({ jobId: job.id, assignmentId: assignment.id, amountCents });
      setFeedback({ status: amountCents === null ? t.cancelled : t.sent });
      await onRefresh?.();
    } catch (error) {
      setFeedback({ error: error?.details?.reason === "cleaner-already-paid" ? t.alreadyPaid : t.failed });
    } finally {
      setSaving(false);
    }
  }

  async function save(amountCents) {
    const reason = draft.reason.trim();
    if (amountCents !== null && !validAdjustedPayCents(amountCents)) return setFeedback({ error: t.invalidAmount });
    if (reason.length < 3 || reason.length > 200) return setFeedback({ error: t.invalidReason });
    setSaving(true);
    setFeedback(null);
    try {
      const result = await adjustCleanerPay({ jobId: job.id, assignmentId: assignment.id, amountCents, reason });
      setDraft(null);
      setFeedback({ status: result?.unchanged ? t.unchanged : t.saved });
      await onRefresh?.();
    } catch (error) {
      setFeedback({ error: error?.details?.reason === "cleaner-already-paid" ? t.alreadyPaid : t.failed });
    } finally {
      setSaving(false);
    }
  }

  // Null means "return to the calculated amount", so an invalid typed amount must never become null.
  function saveTyped() {
    const cents = draft.amount.trim() ? centsFromDollars(Number(draft.amount)) : null;
    return cents === null ? setFeedback({ error: t.invalidAmount }) : save(cents);
  }

  return (
    <li className="cleaner-pay__row">
      <div className="cleaner-pay__person">
        <strong>{name}</strong>
        {pay.needsHours && <small>{t.needsHours}</small>}
        {pay.unverified && <small>{t.review}</small>}
        {pay.cents !== null && pay.adjustedCents !== null && pay.calculatedCents !== null
          && <small>{t.calculated}: {money(pay.calculatedCents)}</small>}
      </div>
      <div className="cleaner-pay__value">
        {!pay.needsHours && !pay.unverified && <strong>{pay.cents === null ? t.unknown : money(pay.cents)}</strong>}
        {paid && <span className="cleaner-pay__chip" data-tone="success">{t.paid}</span>}
        {!paid && pay.cents !== null && pay.adjustedCents !== null
          && <span className="cleaner-pay__chip" data-tone="info">{accepted ? t.agreed : t.adjusted}</span>}
      </div>
      {(showDiffers || isWaiting) && (
        <div className="cleaner-pay__notice">
          {showDiffers && <p>{t.agreedDiffers.replace("{agreed}", terms(differs.agreed)).replace("{current}", terms(differs.current))}</p>}
          {isDeclined && <p>{aboutHer(t.declined, question.amountCents)}</p>}
          {isWaiting && <p>{aboutHer(t.waiting, question.amountCents)}</p>}
          {canAsk && (
            <button className="button button--secondary" type="button" disabled={saving} onClick={() => ask(differs.current.cents)}>
              {aboutHer(t.ask, differs.current.cents)}
            </button>
          )}
          {isWaiting && (
            <button className="button button--text" type="button" disabled={saving} aria-label={`${t.cancelQuestion}: ${name}`}
              onClick={() => ask(null)}>{t.cancelQuestion}</button>
          )}
        </div>
      )}
      {canAdjust && !draft && (
        <button className="button button--secondary cleaner-pay__adjust" type="button" aria-label={`${t.adjust}: ${name}`}
          onClick={() => { setFeedback(null); setDraft({ amount: pay.cents == null ? "" : (pay.cents / 100).toFixed(2), reason: "" }); }}>
          {t.adjust}
        </button>
      )}
      {canAdjust && draft && (
        <form className="cleaning-form cleaner-pay__form" noValidate aria-label={`${t.adjust}: ${name}`}
          onSubmit={(event) => { event.preventDefault(); saveTyped(); }}>
          <div className="cleaner-pay__fields">
            <label>{t.amount}
              <MoneyInput min="0.01" value={draft.amount} disabled={saving}
                onChange={(event) => setDraft({ ...draft, amount: event.target.value })} />
            </label>
            <label>{t.reason}
              <input type="text" minLength={3} maxLength={200} required value={draft.reason} disabled={saving}
                onChange={(event) => setDraft({ ...draft, reason: event.target.value })} />
            </label>
          </div>
          <p className="form-hint">{t.scope} {t.visible}</p>
          <div className="button-row">
            <button className="button button--primary" type="submit" disabled={saving}>{saving ? t.saving : t.save}</button>
            {pay.adjustedCents !== null && (
              <button className="button" type="button" disabled={saving} onClick={() => save(null)}>
                {t.reset}{pay.calculatedCents !== null && ` (${money(pay.calculatedCents)})`}
              </button>
            )}
            <button className="button" type="button" disabled={saving}
              onClick={() => { setDraft(null); setFeedback(null); }}>{t.cancel}</button>
          </div>
        </form>
      )}
      {feedback?.error && <p className="form-error" role="alert">{feedback.error}</p>}
      {feedback?.status && <p className="form-success" role="status">{feedback.status}</p>}
    </li>
  );
}

/** What each assigned cleaner receives for this Job, with an adjustment until that cleaner is paid. */
export function JobCleanerPay({ job, assignments, roster, offers, names, language, translate, loading, failed, onRetry, onRefresh }) {
  const t = cleanerPayMessages(language);
  // The answer comes while the manager is somewhere else. A failed read leaves what was there.
  useReturnRefresh(() => { onRefresh?.().catch(() => {}); }, assignments.some(({ payProposal }) => payProposal?.state === "PENDING"));
  if (!roster.length) return null;
  const rows = cleanerPayRows({ job, assignments, roster, offers });
  if (!loading && !failed && !rows.length) return null;
  return (
    <section className="cleaner-pay" aria-labelledby="cleaner-pay-title">
      <h3 id="cleaner-pay-title">{t.title}</h3>
      {loading && !rows.length ? <p role="status">{t.loading}</p> : failed ? <LoadError message={t.unavailable} onRetry={onRetry} /> : (
        <ul className="cleaner-pay__list">
          {rows.map(({ index, assignment, pay, accepted, differs }) => (
            <CleanerPayRow key={assignment.id} job={job} assignment={assignment} pay={pay} accepted={accepted} differs={differs} name={names[index]} t={t}
              translate={translate} language={language} onRefresh={onRefresh} />
          ))}
        </ul>
      )}
    </section>
  );
}
