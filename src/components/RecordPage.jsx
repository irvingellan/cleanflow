import { isArchived } from "../lib/archiveState.js";
import { formatDate, formatOperationalStatus } from "../lib/presentation.js";
import { useTranslation } from "../i18n/translations.js";
import { DataProvenanceBadge } from "./DataProvenanceBadge.jsx";
import { DataProvenanceReview } from "./DataProvenanceReview.jsx";
import { RecordArchiveControl } from "./RecordArchiveControl.jsx";
import { BackButton } from "./UiPrimitives.jsx";

/**
 * Shared frame of the property, client and cleaner pages: name, status and
 * actions first; information cards beside the services; and the rarely used
 * record controls (source and delete) closed at the end.
 */
export function RecordPage({
  titleId, title, status, isActive, record, actions, services, children,
  onBack, onSaveDataProvenance, onArchive, onRestore, canRestore,
}) {
  const { translate } = useTranslation();
  const archived = isArchived(record);
  const archiveControl = (
    <RecordArchiveControl record={record} canRestore={canRestore} onArchive={onArchive} onRestore={onRestore} />
  );

  return (
    <section className="record-page" aria-labelledby={titleId}>
      <BackButton onClick={onBack} />
      <header className="record-page__head">
        <div className="record-page__heading">
          <h2 id={titleId} className="panel__title">{title}</h2>
          <p className="record-page__status">
            <span className={`status-badge${isActive ? " is-active" : ""}`}>
              <span className="visually-hidden">{translate("common.status")}: </span>{status}
            </span>
            <DataProvenanceBadge record={record} />
          </p>
        </div>
        <div className="record-page__actions">{actions}</div>
      </header>

      {archived && archiveControl}

      <div className="record-page__grid">
        <div className="record-page__info">{children}</div>
        {services}
      </div>

      <details className="record-page__manage">
        <summary>{translate("records.manage")}</summary>
        <div className="record-page__manage-content">
          <DataProvenanceReview record={record} onSave={onSaveDataProvenance} />
          {!archived && archiveControl}
        </div>
      </details>
    </section>
  );
}

/** "Edit" on screen; the full record name stays in the accessible name. */
export function RecordEditButton({ label, primary = false, onClick }) {
  const { translate } = useTranslation();
  return (
    <button className={`button${primary ? " button--primary" : ""}`} type="button" aria-label={label} onClick={onClick}>
      {translate("records.edit")}
    </button>
  );
}

/** One service in a property, client or cleaner page. Each page chooses its lines and its amount. */
export function RecordServiceRow({ job, lines = [], amount, onOpen }) {
  const { language, translate } = useTranslation();
  const when = [formatDate(job.scheduledDate, translate, language), job.scheduledStart].filter(Boolean).join(" · ");

  return (
    <article className="record-service">
      <div className="record-service__summary">
        <strong>{when}</strong>
        {lines.map((line) => <span key={line}>{line}</span>)}
        {amount && <span>{amount}</span>}
      </div>
      <span className="status-badge" data-stage={job.operationalStatus}>
        {formatOperationalStatus(job.operationalStatus, translate)}
      </span>
      <button className="button button--small" type="button" onClick={() => onOpen(job)}>
        {translate("jobs.viewJob")}
      </button>
    </article>
  );
}
