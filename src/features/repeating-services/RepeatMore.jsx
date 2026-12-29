import { useState } from "react";
import { useTranslation } from "../../i18n/translations.js";
import { RepeatFields, RepeatPlan } from "./RepeatFields.jsx";
import { repeatMessage } from "./repeatMessages.js";
import { copiedJobInput } from "./repeatSeries.js";
import { createRepeatedJobs } from "./repeatService.js";
import { useRepeatDraft } from "./useRepeatDraft.js";

/** The next dates, copied from a service that exists: they start a repetition or, with `series`, continue one. */
export function RepeatMore({ job, series = null, onDone, onStale, onCancel = null }) {
  const { language, translate } = useTranslation();
  const t = (key, values) => repeatMessage(language, key, values);
  const draft = useRepeatDraft({ propertyId: job.propertyId, last: series?.continuesAfter ?? job.scheduledDate, fixedRule: series?.rule ?? null });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  async function create(event) {
    event.preventDefault();
    if (!draft.selectedDates.length) return setError(t("noDays"));
    setIsSaving(true);
    setError("");
    try {
      const agenda = await draft.check();
      if (agenda !== "ready") return setError(t(agenda));
      const created = await createRepeatedJobs(copiedJobInput(series?.model ?? job), {
        rule: draft.rule, dates: draft.selectedDates,
        ...(series ? { end: { seriesId: series.seriesId, ids: series.endIds } } : { start: { id: job.id } }),
      });
      return onDone(t("created", { count: created.length }));
    } catch (failure) {
      const hasChanged = failure?.code === "repeat-changed";
      if (hasChanged) onStale();
      return setError(t(hasChanged ? "changed" : "createError"));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form className="cleaning-form" noValidate onSubmit={create}>
      {series && <h3>{t(series.endsOn ? "more" : "again")}</h3>}
      {series ? <RepeatPlan draft={draft} note={t("copyLast")} disabled={isSaving} />
        : <RepeatFields draft={draft} start={job.scheduledDate} note={t("copyThis")} disabled={isSaving} />}
      {error && <p className="form-error" role="alert">{error}</p>}
      {draft.rule && (
        <div className="button-row">
          {onCancel && <button className="button" type="button" disabled={isSaving} onClick={onCancel}>{translate("common.cancel")}</button>}
          <button className="button button--primary" type="submit" disabled={isSaving}>
            {isSaving ? t("creating") : t("create", { count: draft.selectedDates.length })}
          </button>
        </div>
      )}
    </form>
  );
}
