import { useEffect, useState } from "react";
import { useTranslation } from "../../i18n/translations.js";
import { maxRepeatServices } from "./repeatDates.js";
import { RepeatDays, selectedSummary } from "./RepeatDays.jsx";
import { repeatMessage } from "./repeatMessages.js";
import { cleanerDays } from "./repeatSeries.js";
import { assignCleanerToRepeat, getCleanerDaysFrom } from "./repeatService.js";

const nothing = { blocks: [], jobs: [] };

/** The cleaner of this service on the next ones too: her days off start unmarked and she hears about all of them once. */
export function RepeatCleaner({ cleaner, jobs: openJobs, onDone, onStale, onCancel }) {
  const { language, translate } = useTranslation();
  const { id, name } = cleaner;
  const t = (key, values) => repeatMessage(language, key, { name, ...values });
  const jobs = openJobs.slice(0, maxRepeatServices);
  const [from] = useState(jobs[0]?.scheduledDate);
  const [agenda, setAgenda] = useState(null);
  const [choices, setChoices] = useState({});
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const days = cleanerDays(jobs, { cleanerId: id, blocks: (agenda ?? nothing).blocks, cleanerJobs: (agenda ?? nothing).jobs, choices });
  const selected = days.filter((day) => day.isSelected).map((day) => day.key);
  const leftOut = days.filter((day) => day.isOff && !day.isSelected).length;
  const busy = days.filter((day) => day.isBusy && day.isSelected).length;

  useEffect(() => {
    let isCurrent = true;
    getCleanerDaysFrom(id, from).then(
      (read) => { if (isCurrent) setAgenda(read); },
      () => { if (isCurrent) setAgenda({ ...nothing, hasError: true }); },
    );
    return () => { isCurrent = false; };
  }, [id, from]);

  async function assign() {
    setIsSaving(true);
    setError("");
    try {
      const assigned = await assignCleanerToRepeat(id, selected);
      onDone(t("assigned", { count: assigned.length }));
    } catch (failure) {
      const hasChanged = failure?.code === "repeat-changed";
      if (hasChanged) onStale();
      setError(t(hasChanged ? "assignChanged" : "assignError"));
      setIsSaving(false);
    }
  }

  if (!agenda) return <p role="status">{t("assignChecking")}</p>;
  return (
    <div className="repeat-panel">
      <h3>{t("assignTitle")}</h3>
      <RepeatDays title={t("assignDays")} summary={selectedSummary(days, language)} disabled={isSaving}
        days={days.map((day) => ({ ...day, warning: day.isOff ? t("dayOff") : day.isBusy ? t("dayBusy") : "" }))}
        onToggle={(jobId, isSelected) => setChoices((current) => ({ ...current, [jobId]: isSelected }))} />
      <div className="repeat-notes">
        {agenda.hasError && <p className="repeat-notes__check" role="status">{t("assignUnchecked")}</p>}
        {leftOut > 0 && <p className="repeat-notes__check">{t("offNote", { count: leftOut })}</p>}
        {busy > 0 && <p className="repeat-notes__check">{t("busyNote", { count: busy })}</p>}
        <p>{t("daysHint")} {t("assignHint")}</p>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="button-row">
        <button className="button" type="button" disabled={isSaving} onClick={onCancel}>{translate("common.cancel")}</button>
        <button className="button button--primary" type="button" disabled={isSaving || !selected.length} onClick={assign}>
          {isSaving ? t("assigning") : t("assign", { count: selected.length })}
        </button>
      </div>
    </div>
  );
}
