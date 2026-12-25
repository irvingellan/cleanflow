import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatCreatedAt } from "../../lib/presentation.js";
import "./serviceLifecycle.css";

/** The saved checklist at a glance. `onOpen` adds the way in, for a service whose next step does not open it. */
export function ChecklistProgressSummary({ checklist, onOpen = null }) {
  const { translate, language } = useTranslation();
  const { progress, lastSavedAt } = checklist;
  const progressLabel = progress ? translate("lifecycle.savedItems", progress) : null;
  return <section className="service-checklist-summary" aria-label={translate("lifecycle.checklistTitle")}>
    <div className="service-checklist-summary__heading">
      <h3>{translate("lifecycle.checklistTitle")}</h3>
      <strong>{translate(checklist.stateKey)}</strong>
    </div>
    {progress ? <>
      <p className="service-checklist-summary__saved">{progressLabel}</p>
      <div className="service-checklist-summary__track" role="progressbar"
        aria-label={translate("lifecycle.savedProgress")}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}
        aria-valuetext={progressLabel}>
        <span className="service-checklist-summary__fill" style={{ width: `${progress.percent}%` }} />
      </div>
    </> : checklist.state !== "NONE" && checklist.state !== "LOADING" &&
      <p className="service-checklist-summary__secondary">{translate("lifecycle.progressUnknown")}</p>}
    {lastSavedAt ? <p className="service-checklist-summary__secondary">
      {translate("lifecycle.lastSaved")} <time dateTime={lastSavedAt}>{formatCreatedAt(lastSavedAt, language)}</time>
    </p> : progress && <p className="service-checklist-summary__secondary">{translate("lifecycle.noSavedTime")}</p>}
    {checklist.state !== "NONE" && <p className="service-checklist-summary__link">
      <span>{translate("lifecycle.cleanerLink")}</span>
      <strong className={checklist.capabilityKey === "lifecycle.link.STALE" ? "service-checklist-summary__warning" : undefined}>
        {translate(checklist.capabilityKey)}
      </strong>
    </p>}
    {onOpen && <button className="button button--secondary service-checklist-summary__open" type="button" onClick={() => onOpen()}>
      <span>{translate("lifecycle.openSaved")}</span>
      <Icon name="arrowR" size={18} />
    </button>}
  </section>;
}
