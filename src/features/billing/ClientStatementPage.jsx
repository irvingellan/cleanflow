import { useEffect, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { LoadError } from "../../components/LoadError.jsx";
import { LoadingList } from "../../components/LoadingList.jsx";
import { BackButton, StateCard } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatDate } from "../../lib/presentation.js";
import { clientReportWhatsappUrl } from "../checklists/clientReportShare.js";
import { getServerJobById } from "../jobs/jobService.js";
import { ServicesToSortOut } from "../jobs/ServicesToSortOut.jsx";
import { useOpenJobById } from "../jobs/useOpenJobById.js";
import { WeeklyClosePeriod } from "../weekly-close/WeeklyClosePeriod.jsx";
import { periodMessage } from "../weekly-close/weeklyClosePeriodMessages.js";
import { loadClientStatement, readStatementCompany, saveStatementCompany } from "./clientStatementService.js";
import { deliverPdf, sharesFiles } from "./deliverPdf.js";
import { statementDocument, statementFileName, statementLanguages, statementText } from "./statementDocument.js";
import { statementPdf } from "./statementPdf.js";
import { StatementSheet } from "./StatementSheet.jsx";
import "./clientStatement.css";

const noteMaximum = 500;
const missingReason = { fee_invalid: "fee", fee_reason_missing: "fee" };

/**
 * One client's completed jobs of a week, ready to send as a WhatsApp message or a PDF. It is
 * built from the records each time: nothing is stored, sent or marked as paid here.
 */
export function ClientStatementPage({ statement, onBack, onOpenJob }) {
  const { clientId, clientName } = statement;
  const { language: appLanguage, translate } = useTranslation();
  const [period, setPeriod] = useState(statement.period);
  const [language, setLanguage] = useState(statement.language ?? "en");
  const [note, setNote] = useState(statement.note ?? "");
  const [company, setCompany] = useState(readStatementCompany);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ state: "loading" });
  const [isWithoutThem, setIsWithoutThem] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    setResult({ state: "loading" });
    setIsWithoutThem(false);
    loadClientStatement({ clientId, clientName }, period).then(
      (loaded) => { if (isCurrent) setResult({ state: "ready", ...loaded }); },
      () => { if (isCurrent) setResult({ state: "error" }); },
    );
    return () => { isCurrent = false; };
  }, [clientId, clientName, period, attempt]);

  const { state, draft, phone } = result;
  const leftOut = state === "ready" ? [
    ...draft.pending.map((job) => ({ ...job, missing: missingReason[job.pending] ?? job.pending })),
    ...draft.waiting.map((job) => ({ ...job, missing: "waiting" })),
  ].sort((one, other) => one.date.localeCompare(other.date)) : [];
  const { openJob, openingId, failedId } = useOpenJobById(getServerJobById, (job) => onOpenJob(job, { period, language, note }));
  const t = (key) => periodMessage(appLanguage, key);
  const isHeld = leftOut.length > 0 && !isWithoutThem;
  const paper = draft?.lines.length > 0 ? statementDocument(draft, { language, company, note }) : null;

  return (
    <section className="period-page client-statement" aria-labelledby="client-statement-title">
      <BackButton onClick={onBack} />
      <header className="period-page__head">
        <h2 id="client-statement-title" className="panel__title">
          {translate("clientStatement.title", { client: draft?.clientName || clientName || translate("weeklyClose.unnamedClient") })}
        </h2>
      </header>
      <WeeklyClosePeriod period={period} onChange={setPeriod} language={appLanguage} translate={translate} t={t} />
      {state === "loading" && <LoadingList message={translate("clientStatement.loading")} rows={3} />}
      {state === "error" && <LoadError message={translate("clientStatement.error")} onRetry={() => setAttempt((count) => count + 1)} />}
      {isHeld && (
        <div className="client-statement__left-out">
          <ServicesToSortOut title={translate("clientStatement.leftOut", { count: leftOut.length })}
            hint={paper && translate("clientStatement.leftOutHint")}
            onOpen={openJob} openLabel={t("openService")} openingId={openingId} openingLabel={t("openingService")}
            failedId={failedId} failedLabel={t("openServiceError")}
            rows={leftOut.map((job) => ({
              id: job.jobId,
              place: job.propertyName || translate("weeklyClose.unnamedProperty"),
              detail: formatDate(job.date, translate, appLanguage),
              missing: [translate(`clientStatement.missing.${job.missing}`)],
            }))} />
          {paper && (
            <button className="button button--secondary" type="button" onClick={() => setIsWithoutThem(true)}>
              {translate("clientStatement.continue")}
            </button>
          )}
        </div>
      )}
      {state === "ready" && !paper && <StateCard message={translate("clientStatement.empty")} status="status" />}
      {paper && (
        <div className="client-statement__body">
          <div className="client-statement__paper">
            <StatementSheet document={paper} />
            <CopyStatement message={statementText(paper)} isHeld={isHeld} translate={translate} />
            {draft.withoutAddress.length > 0 && (
              <p className="client-statement__remark">
                {translate("clientStatement.withoutAddress", { names: draft.withoutAddress.filter(Boolean).join(", ") || translate("weeklyClose.unnamedProperty") })}
              </p>
            )}
          </div>
          <div className="client-statement__side">
            <StatementDetails language={language} onLanguage={setLanguage} company={company} note={note} onNote={setNote}
              onCompany={(name) => { setCompany(name); saveStatementCompany(name); }} phone={phone} translate={translate} />
            <StatementActions paper={paper} count={draft.lines.length} phone={phone} isHeld={isHeld}
              fileName={statementFileName(draft)} translate={translate} />
          </div>
        </div>
      )}
    </section>
  );
}

/** What the manager may add to the sheet: it changes while they type. */
function StatementDetails({ language, onLanguage, company, onCompany, note, onNote, phone, translate }) {
  return (
    <section className="period-page__card client-statement__details" aria-labelledby="client-statement-details">
      <h3 id="client-statement-details">{translate("clientStatement.details")}</h3>
      <label>{translate("clientStatement.language")}
        <select value={language} onChange={(event) => onLanguage(event.target.value)}>
          {statementLanguages.map((code) => <option key={code} value={code}>{translate(`clientReport.language.${code}`)}</option>)}
        </select>
      </label>
      <label htmlFor="client-statement-company">{translate("clientStatement.company")}</label>
      <input id="client-statement-company" type="text" value={company} maxLength={80} autoComplete="organization"
        aria-describedby="client-statement-company-hint" onChange={(event) => onCompany(event.target.value)} />
      <small id="client-statement-company-hint">{translate("clientStatement.companyHint")}</small>
      <label>{translate("clientStatement.note")}
        <textarea rows={2} maxLength={noteMaximum} value={note} placeholder={translate("clientStatement.notePlaceholder")}
          onChange={(event) => onNote(event.target.value)} />
      </label>
      <p>{translate(phone ? "clientStatement.whatsappHint" : "clientStatement.noPhone")}</p>
    </section>
  );
}

function CopyStatement({ message, isHeld, translate }) {
  const [outcome, setOutcome] = useState(null);
  useEffect(() => { setOutcome(null); }, [message]);

  async function copy() {
    setOutcome(null);
    try {
      await navigator.clipboard.writeText(message);
      setOutcome("copied");
    } catch {
      setOutcome("failed");
    }
  }

  return (
    <div className="client-statement__copy">
      <button className="button button--small" type="button" disabled={isHeld} onClick={copy}>
        {outcome === "copied" && <Icon name="check" size={16} />}
        {translate(outcome === "copied" ? "clientStatement.copied" : "clientStatement.copy")}
      </button>
      {outcome === "failed" && <p className="form-error" role="alert">{translate("clientStatement.failed")}</p>}
    </div>
  );
}

/** The total and the two ways to send it, in reach along the whole sheet on a phone. */
function StatementActions({ paper, count, phone, isHeld, fileName, translate }) {
  const [hasFailed, setHasFailed] = useState(false);

  async function sendPdf() {
    setHasFailed(false);
    try { await deliverPdf(statementPdf(paper), fileName); }
    catch { setHasFailed(true); }
  }

  return (
    <div className="action-bar client-statement__actions">
      <p className="client-statement__total">
        <span>{translate(count === 1 ? "weeklyClose.serviceOne" : "weeklyClose.services", { count })}</span>
        <strong>{paper.total}</strong>
      </p>
      <div className="client-statement__buttons">
        {isHeld
          ? <button className="button button--primary" type="button" disabled>{translate("clientStatement.whatsapp")}</button>
          : (
            <a className="button button--primary" href={clientReportWhatsappUrl({ phone, message: statementText(paper) })} target="_blank" rel="noopener noreferrer">
              {translate("clientStatement.whatsapp")}
            </a>
          )}
        <button className="button button--secondary" type="button" disabled={isHeld} onClick={sendPdf}>
          {translate(sharesFiles() ? "clientStatement.sharePdf" : "clientStatement.downloadPdf")}
        </button>
      </div>
      {hasFailed && <p className="form-error" role="alert">{translate("clientStatement.failed")}</p>}
    </div>
  );
}
