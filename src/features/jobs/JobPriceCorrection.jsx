import { useEffect, useState } from "react";
import { formatCreatedAt, formatPrice } from "../../lib/presentation.js";
import { cleanerPayMessages } from "../pricing/cleanerPayMessages.js";
import { formatPricingRate } from "../pricing/pricingMessages.js";
import { resolveJobPricing } from "../pricing/pricingModel.js";
import { formatWorkedMinutes } from "../pricing/WorkedTimeForm.jsx";
import { JobDetailSection } from "./JobDetailSection.jsx";
import { JobPriceFields } from "./JobPriceFields.jsx";
import { jobPriceFormValues, readClientPriceCorrection } from "./jobPricingForm.js";
import { subscribeToJobPriceCorrections } from "./jobPriceCorrectionService.js";
import "../pricing/cleanerPay.css";

export function JobPriceCorrectionForm({ job, translate, onCorrectPrice }) {
  const [values, setValues] = useState(null);
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);

  function start() {
    setValues(jobPriceFormValues(resolveJobPricing(job), job));
    setReason("");
    setFeedback(null);
  }

  async function save(event) {
    event.preventDefault();
    const clientPricing = readClientPriceCorrection(values);
    const note = reason.trim();
    if (!clientPricing || note.length < 3 || note.length > 200 || /[\p{Cc}\p{Cs}]/u.test(note)) {
      setFeedback({ error: clientPricing ? "jobs.correctionReasonInvalid" : "jobs.priceInvalid" });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const result = await onCorrectPrice({ clientPricing, reason: note });
      setValues(null);
      setFeedback({ status: result?.unchanged ? "jobs.correctionUnchanged" : "jobs.pricesSaved" });
    } catch {
      setFeedback({ error: "jobs.priceUpdateError" });
    } finally {
      setSaving(false);
    }
  }

  if (!values) {
    return <>
      <button className="button" type="button" onClick={start}>{translate("jobs.correctPrice")}</button>
      {feedback?.status && <p className="form-success" role="status">{translate(feedback.status)}</p>}
    </>;
  }
  return (
    <form className="cleaning-form" noValidate onSubmit={save}>
      <JobPriceFields clientOnly values={values} disabled={saving}
        onChange={({ target: { name, value } }) => setValues((current) => ({ ...current, [name]: value }))} />
      <label>
        {translate("jobs.correctionReason")}
        <input name="reason" value={reason} required minLength={3} maxLength={200} disabled={saving}
          onChange={(event) => setReason(event.target.value)} />
      </label>
      {feedback?.error && <p className="form-error" role="alert">{translate(feedback.error)}</p>}
      <div className="button-row">
        <button className="button" type="button" disabled={saving} onClick={() => setValues(null)}>
          {translate("common.cancel")}
        </button>
        <button className="button button--primary" type="submit" disabled={saving}>
          {translate(saving ? "jobs.savingPrices" : "jobs.savePrices")}
        </button>
      </div>
    </form>
  );
}

function formatCorrectionPrice(pricing, language, translate) {
  const amount = pricing.hourlyRateCents ?? pricing.amountCents;
  return formatPricingRate({
    ...pricing,
    rateCents: pricing.hourlyRateCents,
    state: amount == null ? "needs_review" : "ready",
  }, language, translate);
}

/** The reason is shown only when the manager wrote it. The server's own notes are fixed English text. */
function correctionSummary({ kind, acceptedByCleaner, before = {}, after = {}, reason }, { t, language, translate }) {
  const amount = (cents) => Number.isSafeInteger(cents) ? formatPrice(cents / 100, translate) : t.unknown;
  const minutes = (value) => Number.isInteger(value) ? formatWorkedMinutes(value) : t.unknown;
  switch (kind) {
    case "CLIENT_PRICE": return { title: t.clientPrice, reason,
      change: `${formatCorrectionPrice(before, language, translate)} → ${formatCorrectionPrice(after, language, translate)}` };
    case "PAY_ADJUSTMENT": return { title: t.history, reason: acceptedByCleaner ? t.accepted : reason, change: `${amount(before.payoutCents)} → ${amount(after.payoutCents)}` };
    case "PAY_ADJUSTMENT_CLEARED": return { title: t.adjustmentCleared, change: amount(before.payoutCents) };
    case "CLEANER_PAY": return { title: t.recalculated, change: `${amount(before.payoutCents)} → ${amount(after.payoutCents)}` };
    case "WORKED_TIME": return { title: t.hours, change: `${minutes(before.minutes)} → ${minutes(after.minutes)}` };
    case "APPROVAL_REMOVED": return { title: t.approvalRemoved, change: minutes(before.minutes) };
    default: return null;
  }
}

export function JobPriceCorrections({ jobId, translate, language, assignments = [], cleanerNamesById = {} }) {
  const [corrections, setCorrections] = useState([]);
  useEffect(() => subscribeToJobPriceCorrections(jobId, setCorrections, () => setCorrections([])), [jobId]);
  const t = cleanerPayMessages(language);
  const cleanerName = ({ before }) => {
    if (!before?.assignmentId) return "";
    const cleanerId = before.cleanerId || assignments.find((item) => item.id === before.assignmentId)?.cleanerId;
    return cleanerNamesById[cleanerId] || t.formerCleaner;
  };
  const entries = corrections.flatMap((correction) => {
    const summary = correctionSummary(correction, { t, language, translate });
    return summary ? [{ ...summary, id: correction.id, at: correction.at, name: cleanerName(correction) }] : [];
  });
  if (!entries.length) return null;
  return (
    <JobDetailSection jobId={jobId} title={translate("jobs.corrections")}>
      <ul className="job-corrections">
        {entries.map(({ id, at, title, name, change, reason }) => (
          <li key={id}>
            <strong>{name ? `${title} · ${name}` : title}</strong>
            <p>{change}</p>
            {reason && <p>{reason}</p>}
            <small>{formatCreatedAt(at, language)}</small>
          </li>
        ))}
      </ul>
    </JobDetailSection>
  );
}
