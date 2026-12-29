import { useState } from "react";
import { useTranslation } from "../../i18n/translations.js";
import { formatDate } from "../../lib/presentation.js";
import { JobArchiveReasonFields } from "../jobs/JobArchiveReasonFields.jsx";
import { isValidJobArchiveReason, jobArchiveNotifiesCleaner } from "../jobs/jobArchiveReason.js";
import { maxRepeatServices } from "./repeatDates.js";
import { RepeatDays } from "./RepeatDays.jsx";
import { repeatMessage } from "./repeatMessages.js";
import { isDeletable } from "./repeatSeries.js";
import { archiveRepeatedJobs, endRepeat } from "./repeatService.js";

/** Ends the repetition. The next services start marked to be deleted; with none marked, it only stops asking for more. */
export function RepeatStop({ job, series, currentUid, onDone, onStale, onCancel }) {
  const { language, translate } = useTranslation();
  const t = (key, values) => repeatMessage(language, key, values);
  const [kept, setKept] = useState(() => new Set());
  const [withThis, setWithThis] = useState(false);
  const [answer, setAnswer] = useState({ reason: "", note: "" });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const jobs = series.following.filter(isDeletable).slice(0, maxRepeatServices - 1); // and this one
  const chosen = [...(withThis ? [job] : []), ...jobs.filter(({ id }) => !kept.has(id))];
  const count = chosen.length;

  function toggle(jobId, isSelected) {
    setKept((current) => {
      const next = new Set(current);
      if (isSelected) next.delete(jobId);
      else next.add(jobId);
      return next;
    });
  }

  async function stop() {
    const { seriesId, endIds } = series;
    const jobIds = chosen.map(({ id }) => id);
    setIsSaving(true);
    setError("");
    try {
      if (count) await archiveRepeatedJobs(jobIds, { seriesId, endIds, actorUid: currentUid, archiveReason: answer });
      else await endRepeat({ seriesId, endIds });
      onDone(t(count ? "stopDone" : "stopDoneNone", { count }), jobIds);
    } catch (failure) {
      const hasChanged = failure?.code === "repeat-changed";
      if (hasChanged) onStale();
      setError(t(hasChanged ? "stopChanged" : "stopError"));
      setIsSaving(false);
    }
  }

  return (
    <div className="repeat-panel">
      <h3>{t("stop")}</h3>
      {jobs.length > 0 && (
        <RepeatDays title={t("stopDays")} summary={t(count ? "stopSummary" : "stopSummaryNone", { count })} detail={t("stopHint")} disabled={isSaving}
          days={jobs.map(({ id, scheduledDate }) => ({ key: id, date: scheduledDate, isSelected: !kept.has(id) }))} onToggle={toggle} />
      )}
      {isDeletable(job) && (
        <label className="repeat-panel__this">
          <input type="checkbox" checked={withThis} disabled={isSaving} onChange={(event) => setWithThis(event.target.checked)} />
          <span>{t("stopThis", { date: formatDate(job.scheduledDate, translate, language) })}</span>
        </label>
      )}
      {count > 0 && <JobArchiveReasonFields title={t("stopReason")} value={answer} disabled={isSaving} onChange={setAnswer} />}
      {chosen.some(jobArchiveNotifiesCleaner) && <p><strong>{t("stopNotice")}</strong></p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="button-row">
        <button className="button" type="button" disabled={isSaving} onClick={onCancel}>{translate("common.cancel")}</button>
        <button className={`button${count ? " button--danger" : " button--primary"}`} type="button"
          disabled={isSaving || (count > 0 && !isValidJobArchiveReason(answer))} onClick={stop}>
          {isSaving ? t("stopping") : t(count ? "stopDelete" : "stopOnly", { count })}
        </button>
      </div>
    </div>
  );
}
