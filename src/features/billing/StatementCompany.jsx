import { useEffect, useId, useRef, useState } from "react";
import { prepareLogo } from "./statementLogo.js";
import { saveStatementSettings } from "./statementRecords.js";

const nameMaximum = 80;
const howToPayMaximum = 500;

/**
 * The company's logo, name and how to pay. They go on every invoice, so they are saved apart from
 * the one on screen, and the sheet only changes with what was saved. `opener` is the button that
 * opens the form, here or in the place of the logo on the sheet.
 */
export function StatementCompany({ settings, isEditing, onEditing, onSaved, opener, translate }) {
  const titleId = useId();
  const { logo, companyName, howToPay } = settings;
  const isEmpty = !logo && !companyName && !howToPay;
  return (
    <section className="period-page__card client-statement__card statement-company" aria-labelledby={titleId}>
      <h3 id={titleId}>{translate("clientStatement.company.title")}</h3>
      {isEditing ? (
        <CompanyForm settings={settings} translate={translate} onCancel={() => onEditing(false)}
          onSaved={(saved) => { onSaved(saved); onEditing(false); }} />
      ) : (
        <>
          {isEmpty && <p>{translate("clientStatement.company.empty")}</p>}
          {logo && <CompanyLogo logo={logo} translate={translate} />}
          {companyName && <strong>{companyName}</strong>}
          {howToPay && <p className="statement-company__pay">{howToPay}</p>}
          <button ref={opener} className="button button--small" type="button" onClick={() => onEditing(true)}>
            {translate(isEmpty ? "clientStatement.company.add" : "clientStatement.company.change")}
          </button>
        </>
      )}
    </section>
  );
}

function CompanyLogo({ logo, translate }) {
  return <img className="statement-company__logo" src={logo.data} width={logo.width} height={logo.height} alt={translate("clientStatement.company.logo")} />;
}

function CompanyForm({ settings, onSaved, onCancel, translate }) {
  const [draft, setDraft] = useState(settings);
  const [doing, setDoing] = useState(null); // "preparing" the picture or "saving"
  const [error, setError] = useState(null);
  const picker = useRef(null);
  useEffect(() => { picker.current?.focus(); }, []);
  const hintId = useId();
  const change = (values) => setDraft((current) => ({ ...current, ...values }));

  async function pickLogo(event) {
    const [file] = event.target.files;
    event.target.value = ""; // The same file can be picked again.
    if (!file) return;
    setDoing("preparing");
    setError(null);
    try { change({ logo: await prepareLogo(file) }); }
    catch (failure) { setError(failure?.code === "logo-blank" ? "logo-blank" : "logo-unreadable"); }
    setDoing(null);
  }

  async function save(event) {
    event.preventDefault();
    setDoing("saving");
    setError(null);
    try { onSaved(await saveStatementSettings(draft)); }
    catch {
      setError("failed");
      setDoing(null);
    }
  }

  return (
    <form className="statement-company__form" onSubmit={save}>
      <div className="statement-company__picture" role="group" aria-label={translate("clientStatement.company.logo")}>
        {draft.logo && <CompanyLogo logo={draft.logo} translate={translate} />}
        <div className="button-row">
          <label className="button button--small" aria-disabled={Boolean(doing)}>
            <input ref={picker} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp"
              aria-describedby={`${hintId}-logo`} disabled={Boolean(doing)} onChange={pickLogo} />
            {translate(draft.logo ? "clientStatement.company.replace" : "clientStatement.company.pick")}
          </label>
          {draft.logo && (
            <button className="button button--text" type="button" disabled={Boolean(doing)} onClick={() => { change({ logo: null }); setError(null); }}>
              {translate("clientStatement.company.removeLogo")}
            </button>
          )}
        </div>
        {doing === "preparing"
          ? <p role="status">{translate("clientStatement.company.preparing")}</p>
          : <small id={`${hintId}-logo`}>{translate("clientStatement.company.logoHint")}</small>}
      </div>
      <label>{translate("clientStatement.company.name")}
        <input type="text" value={draft.companyName} maxLength={nameMaximum} autoComplete="organization" disabled={doing === "saving"}
          aria-describedby={`${hintId}-name`} onChange={(event) => change({ companyName: event.target.value })} />
      </label>
      <small id={`${hintId}-name`}>{translate("clientStatement.company.nameHint")}</small>
      <label>{translate("clientStatement.company.howToPay")}
        <textarea rows={3} value={draft.howToPay} maxLength={howToPayMaximum} disabled={doing === "saving"}
          placeholder={translate("clientStatement.company.howToPayPlaceholder")} aria-describedby={`${hintId}-pay`}
          onChange={(event) => change({ howToPay: event.target.value })} />
      </label>
      <small id={`${hintId}-pay`}>{translate("clientStatement.company.howToPayHint")}</small>
      {error && <p className="form-error" role="alert">{translate(`clientStatement.company.${error}`)}</p>}
      <div className="button-row">
        <button className="button button--primary" type="submit" disabled={Boolean(doing)}>
          {translate(doing === "saving" ? "clientStatement.company.saving" : "clientStatement.company.save")}
        </button>
        <button className="button" type="button" disabled={doing === "saving"} onClick={onCancel}>{translate("common.cancel")}</button>
      </div>
    </form>
  );
}
