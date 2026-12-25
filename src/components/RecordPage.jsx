import { isArchived } from "../lib/archiveState.js";
import { useTranslation } from "../i18n/translations.js";
import { DataProvenanceBadge } from "./DataProvenanceBadge.jsx";
import { DataProvenanceReview } from "./DataProvenanceReview.jsx";
import { RecordArchiveControl } from "./RecordArchiveControl.jsx";
import { BackButton } from "./UiPrimitives.jsx";

/**
 * Shared frame of the property, client and cleaner pages: name and actions
 * first (a status only when the record is inactive), information cards beside
 * the services, and the rarely used record controls closed at the end.
 */
export function RecordPage({
  titleId, title, record, actions, services, children,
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
            {record?.active === false && (
              <span className="status-badge">
                <span className="visually-hidden">{translate("common.status")}: </span>{translate("common.inactive")}
              </span>
            )}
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
