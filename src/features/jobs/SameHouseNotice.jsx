import { useEffect, useState } from "react";
import { cleanerSelectionMessage } from "../../i18n/cleanerSelectionMessages.js";
import { useTranslation } from "../../i18n/translations.js";
import { formatDate, formatOperationalStatus, formatServiceTime } from "../../lib/presentation.js";
import { assignedCleanerSummary } from "./assignmentPresentation.js";
import { getJobs } from "./jobService.js";
import "./CleanerSelectionContext.css";

/**
 * Says that the house already has open work on that day. Two services can be
 * legitimate, so this never blocks. Without onOpenJob there are no links, which
 * keeps an unsaved form safe.
 */
export function SameHouseNotice({ jobId = null, propertyId, scheduledDate, cleanerNamesById = {}, onOpenJob = null }) {
  const { language, translate } = useTranslation();
  const key = propertyId && scheduledDate ? JSON.stringify([jobId, propertyId, scheduledDate]) : null;
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!key) return undefined;
    let current = true;
    getJobs({ status: "open", date: scheduledDate }).then(
      ({ jobs, hasMore }) => {
        if (current) setState({ key, partial: hasMore, jobs: jobs.filter((job) => job.propertyId === propertyId && job.id !== jobId) });
      },
      () => { if (current) setState({ key, partial: true, jobs: [] }); },
    );
    return () => { current = false; };
  }, [key, jobId, propertyId, scheduledDate]);

  if (!key || state?.key !== key) return null;
  const t = (name, values) => cleanerSelectionMessage(language, `cleanerSelection.${name}`, values);
  if (!state.jobs.length) {
    return state.partial ? <p className="form-hint" role="status">{t("sameHouseUnavailable")}</p> : null;
  }

  return (
    <div className="same-house-notice" role="status">
      <p><strong>{t(state.jobs.length === 1 ? "sameHouseOne" : "sameHouseMany", {
        count: state.jobs.length, date: formatDate(scheduledDate, translate, language),
      })}</strong></p>
      <ul>
        {state.jobs.map((job) => {
          const details = [
            formatServiceTime(job.scheduledStart, language) || t("timeNotSet"),
            formatOperationalStatus(job.operationalStatus, translate),
            assignedCleanerSummary(job, cleanerNamesById, translate, translate("dashboard.notAssigned")),
          ].join(" · ");
          return (
            <li key={job.id}>
              <span>{details}</span>
              {onOpenJob && (
                <button className="button button--text" type="button"
                  aria-label={`${t("viewService")}: ${details}`} onClick={() => onOpenJob(job)}>
                  {t("viewService")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p>{t("sameHouseHint")}</p>
      {state.partial && <p>{t("sameHouseUnavailable")}</p>}
    </div>
  );
}
