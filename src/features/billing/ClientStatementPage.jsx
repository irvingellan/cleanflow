import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { LoadError } from "../../components/LoadError.jsx";
import { LoadingList } from "../../components/LoadingList.jsx";
import { BackButton, StateCard } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatDate, formatPrice } from "../../lib/presentation.js";
import { clientReportWhatsappUrl } from "../checklists/clientReportShare.js";
import { getServerJobById } from "../jobs/jobService.js";
import { ServicesToSortOut } from "../jobs/ServicesToSortOut.jsx";
import { useOpenJobById } from "../jobs/useOpenJobById.js";
import { WeeklyClosePeriod } from "../weekly-close/WeeklyClosePeriod.jsx";
import { serviceToday } from "../weekly-close/weeklyCloseModel.js";
import { periodMessage } from "../weekly-close/weeklyClosePeriodMessages.js";
import { AdditionalFees } from "./AdditionalFees.jsx";
import { loadClientStatement } from "./clientStatementService.js";
import { deliverPdf, sharesFiles } from "./deliverPdf.js";
import { StatementCompany } from "./StatementCompany.jsx";
import { linesToCheck } from "./statementChecks.js";
import {
  isPaymentDate, nextPaymentDay, statementDocument, statementFileName, statementLanguages, statementText,
} from "./statementDocument.js";
import { StatementPaymentDay } from "./StatementPaymentDay.jsx";
import { statementPdf } from "./statementPdf.js";
import { StatementSheet } from "./StatementSheet.jsx";
import "./clientStatement.css";

const noteMaximum = 500;
const missingReason = { fee_invalid: "fee" };

/** The client's jobs of these dates. `refresh` reads them again, and a failure leaves the sheet on screen. */
function useClientStatement(clientId, clientName, period) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ state: "loading" });
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const reading = latest.current + 1;
    latest.current = reading;
    const loaded = await loadClientStatement({ clientId, clientName }, period);
    if (reading === latest.current) setResult({ state: "ready", ...loaded });
  }, [clientId, clientName, period]);

  useEffect(() => {
    let isLeft = false;
    setResult({ state: "loading" });
    refresh().catch(() => { if (!isLeft) setResult({ state: "error" }); });
    return () => { isLeft = true; latest.current += 1; }; // An answer that is late belongs to the dates that were left.
  }, [refresh, attempt]);

  return {
    ...result, refresh,
    retry: () => setAttempt((count) => count + 1),
    onSettings: (settings) => setResult((current) => ({ ...current, settings })),
    onPaymentWeekday: (paymentWeekday) => setResult((current) => ({ ...current, paymentWeekday })),
  };
}

/**
 * One client's completed jobs of some dates, ready to send as a WhatsApp message or a PDF. The
 * invoice is built from the records each time: it is not stored, sent or marked as paid here.
 */
export function ClientStatementPage({ statement, onBack, onOpenJob }) {
  const { clientId, clientName } = statement;
  const { language: appLanguage, translate } = useTranslation();
  const [period, setPeriod] = useState(statement.period);
  const [language, setLanguage] = useState(statement.language ?? "en");
  const [note, setNote] = useState(statement.note ?? "");
  const [chosenDue, setChosenDue] = useState(statement.due ?? null);
  const [isWithoutThem, setIsWithoutThem] = useState(false);
  const [charge, setCharge] = useState(null);
  const [isEditingCompany, setIsEditingCompany] = useState(false);
  const companyOpener = useRef(null);
  const wasEditingCompany = useRef(false);
  useEffect(() => {
    if (wasEditingCompany.current && !isEditingCompany) companyOpener.current?.focus();
    wasEditingCompany.current = isEditingCompany;
  }, [isEditingCompany]);
  const {
    state, draft, phone, settings, paymentWeekday, refresh, retry, onSettings, onPaymentWeekday,
  } = useClientStatement(clientId, clientName, period);
  const { openJob, openingId, failedId } = useOpenJobById(getServerJobById, (job) => onOpenJob(job, { period, language, note, due: chosenDue }));
  const t = (key) => periodMessage(appLanguage, key);
  const place = (job) => job.propertyName || translate("weeklyClose.unnamedProperty");
  const day = (job) => formatDate(job.date, translate, appLanguage);
  const opening = {
    onOpen: openJob, openLabel: t("openService"), openingId, openingLabel: t("openingService"), failedId, failedLabel: t("openServiceError"),
  };

  const isReady = state === "ready";
  const leftOut = isReady ? [
    ...draft.pending.map((job) => ({ ...job, missing: missingReason[job.pending] ?? job.pending })),
    ...draft.waiting.map((job) => ({ ...job, missing: "waiting" })),
  ].sort((one, other) => one.date.localeCompare(other.date)) : [];
  const isHeld = leftOut.length > 0 && !isWithoutThem;
  const toCheck = isReady ? linesToCheck(draft.lines) : [];
  const hasCompany = isReady && Boolean(settings.logo || settings.companyName || settings.howToPay);
  const today = serviceToday();
  const due = chosenDue ?? { weekday: paymentWeekday };
  const isDueKnown = due.date === undefined || isPaymentDate(due.date, today);
  const dueOn = isDueKnown ? due.date ?? nextPaymentDay(today, due.weekday) : "";
  const wait = charge ?? (isDueKnown ? null : "dueDate"); // What is on the sheet is not what the client should get yet.
  const isWaiting = isHeld || wait !== null;
  const paper = isReady && draft.lines.length > 0 ? statementDocument(draft, {
    language, company: settings.companyName, logo: settings.logo, howToPay: settings.howToPay, note, issuedOn: today, dueOn,
  }) : null;

  return (
    <section className="period-page client-statement" aria-labelledby="client-statement-title">
      <BackButton onClick={onBack} />
      <header className="period-page__head">
        <h2 id="client-statement-title" className="panel__title">
          {translate("clientStatement.title", { client: draft?.clientName || clientName || translate("weeklyClose.unnamedClient") })}
        </h2>
      </header>
      <fieldset className="client-statement__dates" disabled={charge === "saving"}>
        <WeeklyClosePeriod period={period} onChange={(dates) => { setPeriod(dates); setIsWithoutThem(false); }}
          language={appLanguage} translate={translate} t={t} />
      </fieldset>
      {state === "loading" && <LoadingList message={translate("clientStatement.loading")} rows={3} />}
      {state === "error" && <LoadError message={translate("clientStatement.error")} onRetry={retry} />}
      {isHeld && (
        <div className="client-statement__left-out">
          <ServicesToSortOut {...opening} title={translate("clientStatement.leftOut", { count: leftOut.length })}
            hint={paper && translate("clientStatement.leftOutHint")}
            rows={leftOut.map((job) => ({ id: job.jobId, place: place(job), detail: day(job), missing: [translate(`clientStatement.missing.${job.missing}`)] }))} />
          {paper && (
            <button className="button button--secondary" type="button" onClick={() => setIsWithoutThem(true)}>
              {translate("clientStatement.continue")}
            </button>
          )}
        </div>
      )}
      <ServicesToSortOut {...opening} title={translate("clientStatement.check", { count: toCheck.length })}
        rows={toCheck.map((line) => ({
          id: line.jobId, place: place(line), detail: day(line),
          missing: [translate("clientStatement.checkHourly", { amount: formatPrice(line.baseCents / 100) })],
        }))} />
      {isReady && (
        <div className="client-statement__body">
          <div className="client-statement__paper">
            {paper ? (
              <StatementSheet document={paper} addCompany={!isEditingCompany && (
                <button ref={companyOpener} className="statement-sheet__add" type="button" lang={appLanguage} onClick={() => setIsEditingCompany(true)}>
                  <Icon name="image" size={18} />{translate("clientStatement.company.add")}
                </button>
              )} />
            ) : <StateCard message={translate("clientStatement.empty")} status="status" />}
            {paper && (
              <div className="client-statement__tools">
                <CopyStatement message={statementText(paper)} isWaiting={isWaiting} translate={translate} />
                <AdditionalFees jobs={draft.lines.map((line) => ({ id: line.jobId, name: `${place(line)} · ${day(line)}`, fees: line.fees }))}
                  onChanged={refresh} onStatus={setCharge} translate={translate} />
              </div>
            )}
            {draft.upcoming.length > 0 && (
              <p className="client-statement__remark">
                {translate("clientStatement.upcoming", { names: draft.upcoming.map((job) => `${place(job)} (${day(job)})`).join(", ") })}
              </p>
            )}
            {draft.withoutAddress.length > 0 && (
              <p className="client-statement__remark">
                {translate("clientStatement.withoutAddress", { names: draft.withoutAddress.filter(Boolean).join(", ") || translate("weeklyClose.unnamedProperty") })}
              </p>
            )}
          </div>
          <div className="client-statement__side">
            {(hasCompany || isEditingCompany || !paper) && (
              <StatementCompany settings={settings} isEditing={isEditingCompany} onEditing={setIsEditingCompany} onSaved={onSettings}
                opener={companyOpener} translate={translate} />
            )}
            {paper && (
              <>
                <section className="period-page__card client-statement__card" aria-labelledby="client-statement-details">
                  <h3 id="client-statement-details">{translate("clientStatement.details")}</h3>
                  <label>{translate("clientStatement.language")}
                    <select value={language} onChange={(event) => setLanguage(event.target.value)}>
                      {statementLanguages.map((code) => <option key={code} value={code}>{translate(`clientReport.language.${code}`)}</option>)}
                    </select>
                  </label>
                  <StatementPaymentDay clientId={clientId} due={due} dueOn={dueOn} kept={paymentWeekday} onKept={onPaymentWeekday}
                    today={today} onDue={setChosenDue} language={appLanguage} translate={translate} />
                  <label>{translate("clientStatement.note")}
                    <textarea rows={2} maxLength={noteMaximum} value={note} placeholder={translate("clientStatement.notePlaceholder")}
                      onChange={(event) => setNote(event.target.value)} />
                  </label>
                  <p>{translate(phone ? "clientStatement.whatsappHint" : "clientStatement.noPhone")}</p>
                </section>
                <StatementActions paper={paper} count={draft.lines.length} phone={phone} isWaiting={isWaiting} wait={wait}
                  fileName={statementFileName(draft)} translate={translate} />
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function CopyStatement({ message, isWaiting, translate }) {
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
      <button className="button button--small" type="button" disabled={isWaiting} onClick={copy}>
        {outcome === "copied" && <Icon name="check" size={16} />}
        {translate(outcome === "copied" ? "clientStatement.copied" : "clientStatement.copy")}
      </button>
      {outcome === "failed" && <p className="form-error" role="alert">{translate("clientStatement.failed")}</p>}
    </div>
  );
}

/** The total and the two ways to send it, in reach along the whole sheet on a phone. */
function StatementActions({ paper, count, phone, isWaiting, wait, fileName, translate }) {
  const [hasFailed, setHasFailed] = useState(false);

  async function sendPdf() {
    setHasFailed(false);
    try { await deliverPdf(statementPdf(paper), fileName); }
    catch { setHasFailed(true); }
  }

  return (
    <div className="action-bar client-statement__actions">
      <p className="client-statement__total">
        <span>{wait ? translate(`clientStatement.wait.${wait}`) : translate(count === 1 ? "weeklyClose.serviceOne" : "weeklyClose.services", { count })}</span>
        <strong>{paper.total}</strong>
      </p>
      <div className="client-statement__buttons">
        {isWaiting
          ? <button className="button button--primary" type="button" disabled>{translate("clientStatement.whatsapp")}</button>
          : (
            <a className="button button--primary" href={clientReportWhatsappUrl({ phone, message: statementText(paper) })} target="_blank" rel="noopener noreferrer">
              {translate("clientStatement.whatsapp")}
            </a>
          )}
        <button className="button button--secondary" type="button" disabled={isWaiting} onClick={sendPdf}>
          {translate(sharesFiles() ? "clientStatement.sharePdf" : "clientStatement.downloadPdf")}
        </button>
      </div>
      {hasFailed && <p className="form-error" role="alert">{translate("clientStatement.failed")}</p>}
    </div>
  );
}
