import { useEffect, useMemo, useRef } from "react";
import { Icon } from "../../components/Icon.jsx";
import { BackButton, StateCard } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatServiceTime } from "../../lib/presentation.js";
import { dayWithWeekday, PastedServiceRow } from "./PastedServiceRow.jsx";
import { Banner, PasteText, usePasteText } from "./PasteText.jsx";
import { schedulePasteCount, schedulePasteMessage } from "./schedulePasteMessages.js";
import { usePastedSchedule } from "./usePastedSchedule.js";
import "./schedulePaste.css";

const examples = [["message", "exampleMessage"], ["grid", "exampleTable"], ["edit", "exampleList"]];
const countedStates = [["ready", "countReady"], ["scheduled", "countScheduled"], ["check", "countCheck"], ["question", "countQuestion"]];

// Shown once a cleaner is involved, with the same words as the services list.
const progress = { OFFERED: ["info", "clock"], ASSIGNED: ["success", "check"], IN_PROGRESS: ["success", "check"], COMPLETED: ["success", "check"] };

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
  const t = (key, values) => schedulePasteMessage(language, key, values);
  const isBusy = ["checking", "creating", "undoing"].includes(run.status);
  const isCreated = run.created.length > 0 && ["done", "undoing"].includes(run.status);
  const hasText = Boolean(text.trim());
  const paste = usePasteText({ setText: schedule.setText, addText: schedule.addText, isBusy, hasResults: rows.length > 0 });
  const houses = useMemo(() => properties.filter((property) => property.active !== false && !property.archivedAt)
    .sort((first, second) => (first.name ?? "").localeCompare(second.name ?? "", language, { numeric: true })), [properties, language]);

  function startOver() {
    schedule.startOver();
    paste.reset();
  }

  const counts = countedStates
    .map(([status, key]) => [key, rows.filter((row) => row.status === status).length])
    .filter(([, count]) => count > 0)
    .map(([key, count]) => schedulePasteCount(language, key, count));

  return (
    <section className={`paste-schedule${paste.isCollapsed ? " is-read" : ""}`} aria-labelledby="paste-schedule-title">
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
          <PasteText paste={paste} text={text} label={t("textLabel")} placeholder={t("placeholder")} privacy={t("privacy")}
            isBusy={isBusy} onChange={schedule.setText} onClear={startOver} />

          <div className="paste-results" ref={paste.resultsRef} tabIndex={-1} aria-label={t("title")} role="region">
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
