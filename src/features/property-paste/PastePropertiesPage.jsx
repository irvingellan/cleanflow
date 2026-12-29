import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { LoadError } from "../../components/LoadError.jsx";
import { BackButton, StateCard } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { Banner, PasteText, usePasteText } from "../schedule-paste/PasteText.jsx";
import { schedulePasteMessage } from "../schedule-paste/schedulePasteMessages.js";
import "../schedule-paste/schedulePaste.css";
import { PastedPropertyRow } from "./PastedPropertyRow.jsx";
import { columnRoles } from "./propertyListColumns.js";
import { maximumPastedProperties } from "./propertyListParser.js";
import { newClientsOf } from "./propertyListReview.js";
import { propertyPasteCount, propertyPasteMessage } from "./propertyPasteMessages.js";
import "./propertyPaste.css";

const examples = [["grid", "exampleSheet"], ["list", "exampleApp"], ["edit", "exampleNotes"]];
const countedStates = [["ready", "countReady"], ["registered", "countRegistered"], ["check", "countCheck"], ["question", "countQuestion"]];

/** What each column of the table is. The titles say it most of the time; the rest is one choice away. */
function Columns({ columns, isOpen, disabled, onChoose }) {
  const { language } = useTranslation();
  const id = useId();
  const t = (key, values) => propertyPasteMessage(language, key, values);
  const used = [...new Set(columns.map(({ role }) => role).filter(Boolean))].map((role) => t(role));
  const unusedCount = columns.filter(({ role }) => !role).length;
  if (unusedCount) used.push(propertyPasteCount(language, "unused", unusedCount));

  return (
    <details className="paste-card property-columns" open={isOpen || undefined}>
      <summary><strong>{t("columns")}</strong> <span>{used.join(" · ")}</span><Icon name="chevronD" size={18} /></summary>
      <p>{t("columnsHint")}</p>
      <ul>
        {columns.map(({ index, title, sample, role }) => (
          <li key={index}>
            <span className="property-columns__name">
              <strong id={`${id}-${index}`}>{title || t("untitled", { number: index + 1 })}</strong>
              {sample && <span id={`${id}-${index}-sample`}>{role === "code" ? "••••" : sample}</span>}
            </span>
            <select value={role ?? ""} disabled={disabled} aria-labelledby={`${id}-${index}`} aria-describedby={sample ? `${id}-${index}-sample` : undefined}
              onChange={(event) => onChoose(index, event.target.value || null)}>
              <option value="">{t("none")}</option>
              {columnRoles.map((option) => <option key={option} value={option}>{t(option)}</option>)}
            </select>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** One answer for every property whose client the list does not say. */
function OwnerQuestion({ count, clients, ownerName, disabled, onUse }) {
  const { language } = useTranslation();
  const [isAsking, setIsAsking] = useState(!ownerName);
  const [choice, setChoice] = useState("");
  const [name, setName] = useState("");
  const t = (key, values) => propertyPasteMessage(language, key, values);
  const isWritten = !clients.length || choice === "new";
  const answer = isWritten ? name.trim() : clients.find(({ id }) => id === choice)?.name;

  if (!isAsking) {
    return (
      <div className="paste-card property-owner property-owner--set">
        <p>{t("ownerSet", { name: ownerName })}</p>
        <button className="button button--small" type="button" disabled={disabled} onClick={() => setIsAsking(true)}>{t("ownerChange")}</button>
      </div>
    );
  }
  return (
    <form className="paste-card property-owner" onSubmit={(event) => { event.preventDefault(); if (answer) { onUse(answer); setIsAsking(false); } }}>
      <h3>{propertyPasteCount(language, "askOwner", count)}</h3>
      {clients.length > 0 && (
        <label>
          {t("ownerLabel")}
          <select value={choice} disabled={disabled} onChange={(event) => setChoice(event.target.value)}>
            <option value="">{t("ownerChoose")}</option>
            {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
            <option value="new">{t("ownerNew")}</option>
          </select>
        </label>
      )}
      {isWritten && <label>{t("ownerName")}<input value={name} disabled={disabled} autoComplete="off" onChange={(event) => setName(event.target.value)} /></label>}
      <button className="button button--primary" type="submit" disabled={disabled || !answer}>{t(count === 1 ? "ownerUseOne" : "ownerUse")}</button>
    </form>
  );
}

function AddedProperties({ list, onSeeProperties, onStartOver }) {
  const { language, translate } = useTranslation();
  const headingRef = useRef(null);
  const { run, remainingCount, isSlow } = list;
  const t = (key, values) => propertyPasteMessage(language, key, values);
  const shared = (key, values) => schedulePasteMessage(language, key, values);
  const isUndoing = run.status === "undoing";
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  return (
    <section className="paste-card paste-created" aria-labelledby="paste-added-title">
      <h3 id="paste-added-title" ref={headingRef} tabIndex={-1}><Icon name="checkCircle" size={22} />{propertyPasteCount(language, "created", run.properties.length)}</h3>
      {run.clients.length > 0 && <p>{propertyPasteCount(language, "createdClients", run.clients.length)}</p>}
      {run.failedCount > 0 && <Banner tone="risk">{propertyPasteCount(language, "failed", run.failedCount)}</Banner>}
      {run.undoFailed && <Banner tone="risk">{t("undoFailed")}</Banner>}
      <ul className="paste-created__list">
        {run.properties.map((property) => (
          <li key={property.id}><div><strong>{property.name || translate("properties.unnamed")}</strong> <span>{property.clientName}</span></div></li>
        ))}
      </ul>
      {remainingCount > 0 && !run.failedCount && <p>{propertyPasteCount(language, "remaining", remainingCount)}</p>}
      <div className="button-row">
        <button className="button button--primary" type="button" disabled={isUndoing} onClick={onSeeProperties}>{t("seeProperties")}</button>
        {remainingCount > 0
          ? <button className="button" type="button" disabled={isUndoing} onClick={list.backToList}>{shared("backToList")}</button>
          : <button className="button" type="button" disabled={isUndoing} onClick={onStartOver}>{t("pasteAnother")}</button>}
        <button className="button" type="button" disabled={isUndoing} onClick={list.undo}>
          {isUndoing ? shared("undoing", { done: run.done, total: run.total }) : shared("undo")}
        </button>
      </div>
      {isSlow && <Banner>{shared("slow")}</Banner>}
    </section>
  );
}

function AddBar({ list }) {
  const { language } = useTranslation();
  const { run, selected, clientsStatus, isSlow } = list;
  const t = (key, values) => propertyPasteMessage(language, key, values);
  const isCreating = run.status === "creating";
  const newClientCount = newClientsOf(selected).length;
  const label = isCreating ? t("creating", { done: run.done, total: run.total })
    : clientsStatus === "loading" ? t("clientsLoading")
      : selected.length ? propertyPasteCount(language, "create", selected.length) : t("createNone");

  return (
    <div className="action-bar">
      {isSlow && <p role="status">{schedulePasteMessage(language, "slow")}</p>}
      {!isSlow && !isCreating && newClientCount > 0 && <p>{propertyPasteCount(language, "withClients", newClientCount)}</p>}
      <button className="button button--primary" type="button" disabled={isCreating || clientsStatus !== "ready" || !selected.length} onClick={list.create}>{label}</button>
    </div>
  );
}

/** A pasted list of properties (`usePastedProperties`) compared with the registered ones. The manager marks what is added, with the new clients. */
export function PastePropertiesPage({ list, hasProperties, isLoadingProperties = false, hasPropertyError = false, onRetryProperties, onBack, onSeeProperties = onBack }) {
  const { language, translate } = useTranslation();
  const { text, rows, run, columns, clients, ignoredLines, clientsStatus } = list;
  const t = (key, values) => propertyPasteMessage(language, key, values);
  const isBusy = ["creating", "undoing"].includes(run.status);
  const isAdded = run.properties.length > 0 && ["done", "undoing"].includes(run.status);
  const hasText = Boolean(text.trim());
  // Without the registered ones, everything would look new.
  const isUnknown = !hasProperties && (isLoadingProperties || hasPropertyError);
  const paste = usePasteText({ setText: list.setText, addText: list.addText, isBusy, hasResults: rows.length > 0 });
  const ownerless = rows.filter((row) => row.isOwnerAsked).length;
  const sortedClients = [...clients].sort((first, second) => (first.name ?? "").localeCompare(second.name ?? "", language, { numeric: true }));

  function startOver() {
    list.startOver();
    paste.reset();
  }

  const counts = countedStates
    .map(([status, key]) => [key, rows.filter((row) => row.status === status).length])
    .filter(([, count]) => count > 0)
    .map(([key, count]) => propertyPasteCount(language, key, count));
  const columnChoices = (isOpen) => columns.length > 0 && <Columns columns={columns} isOpen={isOpen} disabled={isBusy} onChoose={list.chooseColumn} />;

  return (
    <section className={`paste-schedule${paste.isCollapsed ? " is-read" : ""}`} aria-labelledby="paste-properties-title">
      <BackButton onClick={onBack} />
      <header className="cf-page-header">
        <div className="cf-page-header__text">
          <h2 id="paste-properties-title" className="cf-page-title">{t("title")}</h2>
          <p className="cf-page-context">{t("intro")}</p>
        </div>
      </header>

      {isAdded ? <AddedProperties list={list} onSeeProperties={onSeeProperties} onStartOver={startOver} /> : (
        <div className="paste-schedule__columns">
          <PasteText paste={paste} text={text} label={t("textLabel")} placeholder={t("placeholder")} privacy={t("privacy")}
            isBusy={isBusy} onChange={list.setText} onClear={startOver} />

          <div className="paste-results" ref={paste.resultsRef} tabIndex={-1} aria-label={t("title")} role="region">
            {run.status === "undone" && (run.clients.length > 0
              ? <Banner tone="risk">{propertyPasteCount(language, "undoneClients", run.clients.length, { names: run.clients.map(({ name }) => name).join(", ") })}</Banner>
              : <Banner>{t("undone")}</Banner>)}
            {run.status === "done" && run.failedCount > 0 && <Banner tone="risk">{propertyPasteCount(language, "failed", run.failedCount)}</Banner>}

            {!hasText ? (
              <div className="paste-card paste-examples">
                <h3>{schedulePasteMessage(language, "examplesTitle")}</h3>
                <ul>
                  {examples.map(([icon, key]) => (
                    <li key={key}><Icon name={icon} size={20} /><span><strong>{t(key)}</strong> <span>{t(`${key}Text`)}</span></span></li>
                  ))}
                </ul>
              </div>
            ) : isUnknown ? (
              hasPropertyError ? <LoadError message={translate("properties.error")} onRetry={onRetryProperties} /> : <StateCard message={translate("properties.loading")} status="status" />
            ) : !rows.length ? (
              <>
                <div className="state-card" role="status"><strong>{t("nothingFound")}</strong> {t(columns.length ? "nothingFoundColumns" : "nothingFoundHint")}</div>
                {columnChoices(true)}
              </>
            ) : (
              <>
                <div className="paste-results__head" role="status">
                  <h3>{propertyPasteCount(language, "found", rows.length)}</h3>
                  <p>{counts.join(" · ")}</p>
                </div>
                {list.isCut && <Banner>{t("cut", { count: maximumPastedProperties })}</Banner>}
                {clientsStatus === "error" && (
                  <Banner tone="risk">
                    <p>{t("clientsError")}</p>
                    <button className="button button--small" type="button" onClick={list.retryClients}>{schedulePasteMessage(language, "retry")}</button>
                  </Banner>
                )}
                {columnChoices(false)}
                {ownerless > 0 && <OwnerQuestion count={ownerless} clients={sortedClients} ownerName={list.ownerName} disabled={isBusy} onUse={list.setOwnerName} />}
                <ul className="paste-results__list">
                  {rows.map((row) => <PastedPropertyRow key={row.key} row={row} clients={sortedClients} disabled={isBusy} onChange={(changes) => list.changeRow(row, changes)} />)}
                </ul>
              </>
            )}
            {hasText && ignoredLines.length > 0 && (
              <details className="paste-ignored">
                <summary>{schedulePasteMessage(language, ignoredLines.length === 1 ? "ignoredOne" : "ignored", { count: ignoredLines.length })}</summary>
                <ul>{ignoredLines.map((line, index) => <li key={index}>{line}</li>)}</ul>
              </details>
            )}
            {rows.length > 0 && !isUnknown && clientsStatus !== "error" && <AddBar list={list} />}
          </div>
        </div>
      )}
    </section>
  );
}
