import { useEffect, useRef, useState } from "react";
import { MoneyInput } from "../../components/MoneyInput.jsx";
import { formatPrice } from "../../lib/presentation.js";
import { centsFromDollars, validFeeCents } from "./billingStatementModel.js";
import { addAdditionalFee, removeAdditionalFee } from "./statementRecords.js";
import "./additionalFees.css";

const reasonMaximum = 120;

/**
 * What the client pays on top of a job, such as a house far dirtier than usual. Each of `jobs` is
 * `{ id, name, fees }`, the fees as they are stored. The cleaner's pay does not change with it.
 */
export function AdditionalFees({ jobs, onChanged, translate }) {
  const [draft, setDraft] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState(null);
  const amount = useRef(null);
  const open = useRef(null);
  const wasOpen = useRef(false);
  const isOpen = Boolean(draft);
  useEffect(() => {
    if (isOpen === wasOpen.current || isSaving) return; // The button takes the focus once it can be used again.
    wasOpen.current = isOpen;
    (isOpen ? amount.current?.querySelector("input") : open.current)?.focus();
  }, [isOpen, isSaving]);
  const change = (values) => setDraft((current) => ({ ...current, ...values }));

  async function write(record) {
    setIsSaving(true);
    setError(null);
    let isSaved = false;
    try {
      await record();
      isSaved = true;
      setDraft(null);
      await onChanged();
    } catch {
      setError(isSaved ? "notShown" : "failed");
    }
    setIsSaving(false);
  }

  function save(event) {
    event.preventDefault();
    const amountCents = draft.amount.trim() ? centsFromDollars(Number(draft.amount)) : null;
    if (!validFeeCents(amountCents)) return setError("invalid");
    return write(() => addAdditionalFee(draft.jobId, { id: draft.id, amountCents, reason: draft.reason.trim() }));
  }

  const stored = jobs.flatMap(({ id, name, fees }) => fees.map((fee, index) => ({
    key: `${id}:${fee?.id ?? index}`, jobId: id, feeId: fee?.id,
    detail: [name, fee?.reason].filter(Boolean).join(" · "),
    value: validFeeCents(fee?.amountCents) ? formatPrice(fee.amountCents / 100) : translate("additionalFee.unreadable"),
  })));

  return (
    <div className="additional-fees" data-open={isOpen || undefined} role="group" aria-label={translate("additionalFee.title")}>
      {stored.length > 0 && (
        <ul>
          {stored.map(({ key, jobId, feeId, detail, value }) => (
            <li key={key}>
              <span>{translate("additionalFee.title")}{detail && <small>{detail}</small>}</span>
              <b>{value}</b>
              {feeId && (
                <button className="button button--text" type="button" disabled={isSaving}
                  aria-label={[translate("additionalFee.remove"), detail, value].filter(Boolean).join(" · ")}
                  onClick={() => write(() => removeAdditionalFee(jobId, feeId))}>
                  {translate("additionalFee.remove")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!isOpen && (
        <button ref={open} className="button button--small" type="button" disabled={isSaving}
          onClick={() => { setError(null); setDraft({ id: crypto.randomUUID(), jobId: jobs[0].id, amount: "", reason: "" }); }}>
          {translate("additionalFee.add")}
        </button>
      )}
      {isOpen && (
        <form className="additional-fees__form" noValidate onSubmit={save} aria-label={translate("additionalFee.add")}>
          {jobs.length > 1 && (
            <label>{translate("additionalFee.job")}
              <select value={draft.jobId} disabled={isSaving} onChange={(event) => change({ jobId: event.target.value })}>
                {jobs.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
          )}
          <div className="additional-fees__fields">
            <label ref={amount}>{translate("additionalFee.amount")}
              <MoneyInput min="0.01" value={draft.amount} disabled={isSaving} onChange={(event) => change({ amount: event.target.value })} />
            </label>
            <label>{translate("additionalFee.reason")}
              <input type="text" maxLength={reasonMaximum} value={draft.reason} disabled={isSaving}
                placeholder={translate("additionalFee.reasonPlaceholder")} onChange={(event) => change({ reason: event.target.value })} />
            </label>
          </div>
          <small>{translate("additionalFee.hint")}</small>
          <div className="button-row">
            <button className="button button--primary" type="submit" disabled={isSaving}>
              {translate(isSaving ? "additionalFee.saving" : "additionalFee.save")}
            </button>
            <button className="button" type="button" disabled={isSaving} onClick={() => { setDraft(null); setError(null); }}>{translate("common.cancel")}</button>
          </div>
        </form>
      )}
      {error && <p className="form-error" role="alert">{translate(`additionalFee.${error}`)}</p>}
    </div>
  );
}
