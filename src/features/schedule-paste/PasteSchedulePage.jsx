import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { BackButton, StateCard } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatServiceTime } from "../../lib/presentation.js";
import { clipboardText } from "./clipboardTable.js";
import { dayWithWeekday, PastedServiceRow } from "./PastedServiceRow.jsx";
import { schedulePasteCount, schedulePasteMessage } from "./schedulePasteMessages.js";
import { usePastedSchedule } from "./usePastedSchedule.js";
import "./schedulePaste.css";

const examples = [["message", "exampleMessage"], ["grid", "exampleTable"], ["edit", "exampleList"]];
const countedStates = [["ready", "countReady"], ["scheduled", "countScheduled"], ["check", "countCheck"], ["question", "countQuestion"]];

// Shown once a cleaner is involved, with the same words as the services list.
const progress = { OFFERED: ["info", "clock"], ASSIGNED: ["success", "check"], IN_PROGRESS: ["success", "check"], COMPLETED: ["success", "check"] };

function Banner({ tone = "", children }) {
  return (
    <div className={`cf-banner${tone && ` cf-banner--${tone}`}`} role={tone === "risk" ? "alert" : "status"}>
      <Icon name={tone ? "alert" : "info"} size={18} />
      <div>{children}</div>
    </div>
  );
}

/** What was created, the way back, and the step that is still missing: choosing the cleaners, one service after the other. */
function CreatedServices({ schedule, onOpenJob, onStartOver }) {
  const { language, translate } = useTranslation();
  const headingRef = useRef(null);
  const { run, remainingCount, isSlow } = schedule;
  const t = (key, values) => schedulePasteMessage(language, key, values);
  const isUndoing = run.status === "undoing";
  const waiting = run.created.filter((job) => job.operationalStatus === "UNASSIGNED");
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  function openCreated(job) {
    schedule.keepForReturn();
    onOpenJob(job);
  }

  return (
    <section className="paste-card paste-created" aria-labelledby="paste-created-title">
      <h3 id="paste-created-title" ref={headingRef} tabIndex={-1}>
        <Icon name="checkCircle" size={22} />{schedulePasteCount(language, "created", run.created.length)}
      </h3>
      {waiting.length > 0 && <p>{waiting.length === run.created.length && t("createdHint")} {schedulePasteCount(language, "waiting", waiting.length)}</p>}
      {run.failedCount > 0 && <Banner tone="risk">{schedulePasteCount(language, "failed", run.failedCount)}</Banner>}
      {run.undoFailed && <Banner tone="risk">{t("undoFailed")}</Banner>}
      <ul className="paste-created__list">
        {run.created.map((job) => {
          const house = job.propertyName || translate("properties.unnamed");
          const [tone, icon] = progress[job.operationalStatus] ?? [];
          return (
            <li key={job.id}>
              <div>
                <strong>{house}</strong> <span>{dayWithWeekday(job.scheduledDate, language)} · {formatServiceTime(job.scheduledStart, language)}</span>
                {tone && <span className={`cf-tone--${tone}`}><span className="cf-state"><Icon name={icon} size={14} />{translate(`lifecycle.stage.${job.operationalStatus}`)}</span></span>}
              </div>
              <button className="button button--small" type="button" disabled={isUndoing} aria-label={`${t("open")} ${house}`} onClick={() => openCreated(job)}>{t("open")}</button>
            </li>
          );
        })}
      </ul>
      {remainingCount > 0 && <p>{schedulePasteCount(language, "remaining", remainingCount)}</p>}
      <div className="button-row">
        {waiting.length > 0 && (
          <button className="button button--primary" type="button" disabled={isUndoing} onClick={() => openCreated(waiting[0])}>{t("chooseCleaners")}</button>
        )}
        {remainingCount > 0
          ? <button className="button" type="button" disabled={isUndoing} onClick={schedule.backToList}>{t("backToList")}</button>
          : <button className="button" type="button" disabled={isUndoing} onClick={onStartOver}>{t("pasteAnother")}</button>}
        {(schedule.canUndo || isUndoing) && (
          <button className="button" type="button" disabled={isUndoing} onClick={schedule.undo}>
            {isUndoing ? t("undoing", { done: run.done, total: run.total }) : t("undo")}
          </button>
        )}
      </div>
      {isSlow && <Banner>{t("slow")}</Banner>}
    </section>
  );
}

function CreateBar({ schedule }) {
  const { language } = useTranslation();
  const { run, selectedCount, agendaStatus, isSlow } = schedule;
  const t = (key, values) => schedulePasteMessage(language, key, values);
  const isChecking = agendaStatus === "loading" || run.status === "checking";
  const isCreating = run.status === "creating";
  const label = isCreating ? t("creating", { done: run.done, total: run.total })
    : isChecking ? t("checking")
      : selectedCount ? schedulePasteCount(language, "create", selectedCount) : t("createNone");

  return (
    <div className="action-bar">
      {isSlow && <p role="status">{t("slow")}</p>}
      {!isSlow && !isCreating && <p>{t("createHint")}</p>}
      <button className="button button--primary" type="button" disabled={isChecking || isCreating || !selectedCount} onClick={schedule.create}>{label}</button>
    </div>
  );
}

/** Reads a pasted message, table or list, compares it with the schedule and creates what the manager marks. */
export function PasteSchedulePage({ properties, isLoadingProperties = false, hasPropertyError = false, actorUid, draft = null, onBack, onOpenJob }) {
  const { language, translate } = useTranslation();
  const schedule = usePastedSchedule({ properties, actorUid, draft });
  const { text, rows, run } = schedule;
  const [isTextOpen, setIsTextOpen] = useState(!rows.length);
  const [pasteProblem, setPasteProblem] = useState(null);
  const fieldRef = useRef(null);
  const resultsRef = useRef(null);
  const id = useId();
  const t = (key, values) => schedulePasteMessage(language, key, values);
  const isBusy = ["checking", "creating", "undoing"].includes(run.status);
  const isCreated = run.created.length > 0 && ["done", "undoing"].includes(run.status);
  const hasText = Boolean(text.trim());
  const isCollapsed = !isTextOpen && rows.length > 0;
  const houses = useMemo(() => properties.filter((property) => property.active !== false && !property.archivedAt)
    .sort((first, second) => (first.name ?? "").localeCompare(second.name ?? "", language, { numeric: true })), [properties, language]);

  function addPasted(pasted) {
    schedule.addText(pasted);
    setPasteProblem(null);
    setIsTextOpen(false);
  }

  useEffect(() => {
    function handlePaste(event) {
      const field = event.target === fieldRef.current ? fieldRef.current : null;
      if (isBusy || (!field && event.target.closest?.("input, select, textarea"))) return;
      const pasted = clipboardText(event.clipboardData);
      if (!pasted.trim()) return;
      if (!field) {
        event.preventDefault();
        addPasted(pasted);
      } else {
        // The browser pastes plain text by itself; a rebuilt table has to be placed.
        if (pasted !== event.clipboardData.getData("text/plain")) {
          event.preventDefault();
          field.setRangeText(pasted, field.selectionStart, field.selectionEnd, "end");
          schedule.setText(field.value);
        }
        setIsTextOpen(false);
      }
    }
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  });

  async function pasteFromButton() {
    try {
      const pasted = await navigator.clipboard.readText();
      if (!pasted.trim()) { setPasteProblem("pasteEmpty"); return; }
      addPasted(pasted);
      resultsRef.current?.focus({ preventScroll: true });
    } catch {
      setPasteProblem("pasteBlocked");
      fieldRef.current?.focus();
    }
  }

  function startOver() {
    schedule.startOver();
    setPasteProblem(null);
    setIsTextOpen(true);
  }

  const counts = countedStates
    .map(([status, key]) => [key, rows.filter((row) => row.status === status).length])
    .filter(([, count]) => count > 0)
    .map(([key, count]) => schedulePasteCount(language, key, count));

  return (
    <section className={`paste-schedule${isCollapsed ? " is-read" : ""}`} aria-labelledby="paste-schedule-title">
      <BackButton onClick={onBack} />
      <header className="cf-page-header">
        <div className="cf-page-header__text">
          <h2 id="paste-schedule-title" className="cf-page-title">{t("title")}</h2>
          <p className="cf-page-context">{t("intro")}</p>
        </div>
      </header>

      {isCreated ? (
        <CreatedServices schedule={schedule} onOpenJob={onOpenJob} onStartOver={startOver} />
      ) : (
        <div className="paste-schedule__columns">
          <div className="paste-card paste-text">
            <div className="paste-text__head">
              <label htmlFor={`${id}-text`}>{t("textLabel")}</label>
              {isCollapsed && <span className="paste-text__summary">{schedulePasteCount(language, "lines", text.trim().split(/\n+/).length)}</span>}
              <div className="paste-text__actions">
                <button className={`button button--small paste-text__paste${hasText ? "" : " button--primary"}`} type="button" disabled={isBusy} onClick={pasteFromButton}>
                  <Icon name="clipboard" size={16} />{t("paste")}
                </button>
                {isCollapsed && <button className="button button--small paste-text__open" type="button" onClick={() => setIsTextOpen(true)}>{t("editText")}</button>}
                {hasText && <button className="button button--small" type="button" disabled={isBusy} onClick={startOver}>{t("clear")}</button>}
              </div>
            </div>
            <textarea id={`${id}-text`} ref={fieldRef} value={text} placeholder={t("placeholder")} aria-describedby={`${id}-privacy`}
              readOnly={isBusy} spellCheck={false} autoCapitalize="sentences" onChange={(event) => schedule.setText(event.target.value)} />
            {pasteProblem && <p className="paste-text__problem" role="status">{t(pasteProblem)}</p>}
            <p id={`${id}-privacy`} className="paste-text__privacy">{t("privacy")}</p>
          </div>

          <div className="paste-results" ref={resultsRef} tabIndex={-1} aria-label={t("title")} role="region">
            {run.status === "undone" && <Banner>{t("undone")}</Banner>}
            {run.status === "unchecked" && <Banner tone="risk">{t("unchecked")}</Banner>}
            {run.status === "changed" && <Banner tone="risk">{t("changed")}</Banner>}
            {run.status === "done" && run.failedCount > 0 && <Banner tone="risk">{schedulePasteCount(language, "failed", run.failedCount)}</Banner>}

            {!hasText ? (
              <div className="paste-card paste-examples">
                <h3>{t("examplesTitle")}</h3>
                <ul>
                  {examples.map(([icon, key]) => (
                    <li key={key}><Icon name={icon} size={20} /><span><strong>{t(key)}</strong> <span>{t(`${key}Text`)}</span></span></li>
                  ))}
                </ul>
              </div>
            ) : isLoadingProperties && !properties.length ? (
              <StateCard message={translate("properties.loading")} status="status" />
            ) : hasPropertyError && !properties.length ? (
              <StateCard message={translate("properties.error")} status="alert" isError />
            ) : !rows.length ? (
              <div className="state-card" role="status"><strong>{t("nothingFound")}</strong> {t("nothingFoundHint")}</div>
            ) : (
              <>
                <div className="paste-results__head" role="status">
                  <h3>{schedulePasteCount(language, "found", rows.length)}</h3>
                  <p>{counts.join(" · ")}</p>
                </div>
                {schedule.isCut && <Banner>{t("cut")}</Banner>}
                {schedule.isAgendaPartial && <Banner>{t("agendaPartial")}</Banner>}
                {schedule.agendaStatus === "error" && (
                  <Banner tone="risk">
                    <p>{t("agendaError")}</p>
                    <button className="button button--small" type="button" onClick={schedule.retryAgenda}>{t("retry")}</button>
                  </Banner>
                )}
                <ul className="paste-results__list">
                  {rows.map((row) => (
                    <PastedServiceRow key={row.key} row={row} houses={houses} disabled={isBusy} onOpenJob={onOpenJob}
                      onChange={(changes) => schedule.changeRow(row, changes)} onChooseDateOrder={schedule.chooseDateOrder} />
                  ))}
                </ul>
              </>
            )}
            {hasText && schedule.ignoredLines.length > 0 && (
              <details className="paste-ignored">
                <summary>{schedulePasteCount(language, "ignored", schedule.ignoredLines.length)}</summary>
                <ul>{schedule.ignoredLines.map((line, index) => <li key={index}>{line}</li>)}</ul>
              </details>
            )}
            {rows.length > 0 && schedule.agendaStatus !== "error" && <CreateBar schedule={schedule} />}
          </div>
        </div>
      )}
    </section>
  );
}
