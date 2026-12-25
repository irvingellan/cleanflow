import { Icon } from "../../components/Icon.jsx";
import { DataProvenanceBadge } from "../../components/DataProvenanceBadge.jsx";
import { ServiceTime } from "../../components/ServiceTime.jsx";
import { formatDate } from "../../lib/presentation.js";
import { useTranslation } from "../../i18n/translations.js";
import { cleanerBesideStatus } from "./assignmentPresentation.js";
import { CompactServiceLifecycle } from "./CompactServiceLifecycle.jsx";
import { jobArchiveSummary } from "./jobArchiveReason.js";
import { serviceTypeLabel } from "./serviceTypeMessages.js";

/**
 * One service in the Jobs list. Under a day title (`dayLabelId`) the row shows only the time;
 * without one it carries its own date. `otherDate` names a scheduled day that is not the title's.
 */
export function JobRow({
  job, dayLabelId = null, otherDate = "", isSelected, photoCount = 0, cleanerNamesById, currentUid, onSelect, rowRef,
}) {
  const { language, translate } = useTranslation();
  const typeId = `jobs-type-${job.id}`;
  const timeId = `jobs-time-${job.id}`;
  const lifecycleId = `jobs-lifecycle-${job.id}`;
  const cleaner = cleanerBesideStatus(job, cleanerNamesById, translate);
  const photos = photoCount > 0 && translate("jobs.photoCount", { count: photoCount });

  return (
    <button
      ref={rowRef}
      className={`job-card job-card--lifecycle cf-job-row${dayLabelId ? "" : " cf-job-row--dated"}${isSelected ? " is-selected" : ""}`}
      type="button"
      aria-current={isSelected ? "true" : undefined}
      aria-label={translate("properties.view", { property: job.propertyName || translate("properties.unnamed") })}
      aria-describedby={[dayLabelId, timeId, typeId, lifecycleId].filter(Boolean).join(" ")}
      data-job-id={job.id}
      onClick={(event) =>
        onSelect(job, {
          anchorJobId: job.id,
          anchorViewportOffset: event.currentTarget.getBoundingClientRect().top,
        })
      }
    >
      <span id={timeId} className="job-card__schedule cf-job-row__when">
        {!dayLabelId && <span className="cf-job-row__date">{formatDate(job.scheduledDate, translate, language)}</span>}
        <strong data-numeric>
          <span className="visually-hidden">{translate("jobs.scheduledTime")}: </span>
          {job.scheduledStart ? <ServiceTime value={job.scheduledStart} language={language} /> : <><span aria-hidden="true">—</span><span className="visually-hidden">{translate("jobs.notSet")}</span></>}
        </strong>
      </span>
      <span className="job-card__summary">
        <strong>{job.propertyName || translate("properties.unnamed")}</strong>
        <span className="job-card__details">
          {cleaner && <span className="job-card__cleaner">{cleaner}</span>}
          <span className="job-card__client">{job.clientName || translate("common.notProvided")}</span>
          <span id={typeId} className="job-card__type">{serviceTypeLabel(language, job.serviceType)}</span>
          {otherDate && (
            <span>{translate("jobs.scheduledForDay", { date: formatDate(otherDate, translate, language) })}</span>
          )}
        </span>
      </span>
      <CompactServiceLifecycle job={job} descriptionId={lifecycleId} />
      <span className="job-card__secondary">
        {photos && (
          <span className="job-card__photos" title={photos}>
            <Icon name="camera" size={14} />
            <span aria-hidden="true">{photoCount}</span>
            <span className="visually-hidden">{photos}</span>
          </span>
        )}
        <DataProvenanceBadge record={job} />
        {job.archivedAt && <span className="record-archive-badge">{translate("archive.excluded")}</span>}
      </span>
      {job.archivedAt && (
        <span className="job-card__archive-summary">{jobArchiveSummary(job, { translate, language, currentUid })}</span>
      )}
    </button>
  );
}
