import { useId } from "react";
import { useTranslation } from "../../i18n/translations.js";
import { jobArchiveNoteMaxLength, jobArchiveReasons } from "./jobArchiveReason.js";
import "./jobArchiveControl.css";

/** Why a service is deleted. The same question for one and for several, each with its own `title`. */
export function JobArchiveReasonFields({ title, value, disabled, onChange }) {
  const { translate } = useTranslation();
  const name = useId();
  const isOther = value.reason === "OTHER";

  return (
    <>
      <fieldset className="job-archive__reasons" disabled={disabled}>
        <legend>{title}</legend>
        {jobArchiveReasons.map((reason) => (
          <label key={reason}>
            <input type="radio" name={name} value={reason} checked={value.reason === reason} onChange={() => onChange({ ...value, reason })} />
            <span>{translate(`jobArchive.reason.${reason}`)}</span>
          </label>
        ))}
      </fieldset>
      <label className="job-archive__note">
        <span>{translate(isOther ? "jobArchive.noteRequired" : "jobArchive.noteOptional")}</span>
        <textarea rows={2} maxLength={jobArchiveNoteMaxLength} required={isOther} disabled={disabled}
          value={value.note} onChange={(event) => onChange({ ...value, note: event.target.value })} />
      </label>
    </>
  );
}
