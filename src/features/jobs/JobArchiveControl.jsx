import { useId, useState } from "react";
import { isArchived } from "../../lib/archiveState.js";
import { useTranslation } from "../../i18n/translations.js";
import { RecordArchiveControl } from "../../components/RecordArchiveControl.jsx";
import {
  isValidJobArchiveReason,
  jobArchiveNoteMaxLength,
  jobArchiveNotifiesCleaner,
  jobArchiveReasons,
  jobArchiveSummary,
} from "./jobArchiveReason.js";
import "./jobArchiveControl.css";

/** Deleting a service asks for a reason. Other records keep the plain confirmation. */
export function JobArchiveControl({ job, currentUid, canRestore, onArchive, onRestore }) {
  const { language, translate } = useTranslation();
  const name = useId();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const clearReason = () => { setReason(""); setNote(""); };

  return (
    <>
      {isArchived(job) && (
        <p className="job-archive__summary">{jobArchiveSummary(job, { translate, language, currentUid })}</p>
      )}
      <RecordArchiveControl
        record={job}
        canRestore={canRestore}
        onRestore={onRestore}
        onArchive={async () => { await onArchive({ reason, note }); }}
        onBack={clearReason}
        backLabel={translate("jobArchive.back")}
        confirmTitle={translate("jobArchive.confirmTitle")}
        canConfirm={isValidJobArchiveReason({ reason, note })}
        renderDetails={(isSaving) => (
          <>
            {jobArchiveNotifiesCleaner(job) && <p><strong>{translate("jobArchive.cleanerNotice")}</strong></p>}
            <fieldset className="job-archive__reasons" disabled={isSaving}>
              <legend>{translate("jobArchive.reasonTitle")}</legend>
              {jobArchiveReasons.map((value) => (
                <label key={value}>
                  <input type="radio" name={name} value={value} checked={reason === value} onChange={() => setReason(value)} />
                  <span>{translate(`jobArchive.reason.${value}`)}</span>
                </label>
              ))}
            </fieldset>
            <label className="job-archive__note">
              <span>{translate(reason === "OTHER" ? "jobArchive.noteRequired" : "jobArchive.noteOptional")}</span>
              <textarea
                rows={2}
                maxLength={jobArchiveNoteMaxLength}
                required={reason === "OTHER"}
                disabled={isSaving}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
          </>
        )}
      />
    </>
  );
}
