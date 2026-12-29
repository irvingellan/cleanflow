import { useEffect, useState } from "react";
import { adjustedPayCents } from "../../../functions/src/cleanerPayAmount.js";
import { canRecordWorkedTime, workedTimeCompletesJob } from "../../../functions/src/workedTimeGate.js";
import { LoadError } from "../../components/LoadError.jsx";
import { localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { formatWorkedMinutes, WorkedTimeForm } from "./WorkedTimeForm.jsx";
import { formatPricingRate } from "./pricingMessages.js";
import { formatRecordedTime, recordedSpanMinutes } from "./workClock.js";
import { workedTimeMessages } from "./workedTimeMessages.js";
import { assignmentsMissingHours, cleanerHourlyRateCents, hourlyAssignments, isCleanerPaid } from "./workedTimeRoster.js";
import { approveWorkedTime, refreshApprovedClientHours, removeWorkedTimeApproval, subscribeToJobWorkActivity } from "./workedTimeService.js";

/** What the app saved by itself while this cleaner used the checklist, next to the hours she typed. */
function AppRecord({ activity, t, language }) {
  if (!activity?.firstActionAt) return <p className="form-hint worked-time__note" data-app-record>{t.appRecord}: {t.noActivity}</p>;
  const end = activity.checklistSentAt ?? activity.lastActionAt;
  const span = recordedSpanMinutes(activity.firstActionAt, end);
  const photoFirst = activity.firstActionSource === "CHECKLIST_PHOTO";
  const parts = [`${photoFirst ? t.firstPhoto : t.firstAction} ${formatRecordedTime(activity.firstActionAt, language)}`];
  if (activity.firstPhotoAt && !photoFirst) parts.push(`${t.firstPhoto} ${formatRecordedTime(activity.firstPhotoAt, language)}`);
  if (activity.checklistSentAt) parts.push(`${t.checklistSent} ${formatRecordedTime(activity.checklistSentAt, language)}`);
  else if (span) parts.push(`${t.lastAction} ${formatRecordedTime(activity.lastActionAt, language)}`);
  return <p className="form-hint worked-time__note" data-app-record>
    {t.appRecord}: {parts.join(" · ")}{span ? ` (≈ ${formatWorkedMinutes(span)})` : ""}
  </p>;
}

export function JobWorkedTime({ job, assignments, roster, offers, names, language, checklistStatus, isChecklistKnown = false, loading, failed,
  onRetry, onRefresh, sectionRef, subscribeWorkActivity = subscribeToJobWorkActivity }) {
  const t = workedTimeMessages(language);
  const [clientHours, setClientHours] = useState("idle");
  const [activity, setActivity] = useState(null);
  const shown = job.billing?.mode === "HOURLY" || job.pay?.mode === "HOURLY"
    || assignments.some(assignment => assignment.reportedWork || assignment.approvedWork);
  useEffect(() => {
    if (!shown || !job.id) return undefined;
    setActivity(null);
    // The record only adds context: if it cannot be read, the hours still work without it.
    return subscribeWorkActivity(job.id, setActivity, () => setActivity(null));
  }, [job.id, shown, subscribeWorkActivity]);
  const hourlyClient = job.billing?.mode === "HOURLY";
  const service = { job, assignments, roster, offers };
  const team = hourlyAssignments(service);
  if (!hourlyClient && job.pay?.mode !== "HOURLY" && !team.length) return null;
  // Until the checklist is read, the page cannot tell whether saving would skip one.
  const today = isChecklistKnown ? localDateKey() : null;
  const canApprove = !job.archivedAt && canRecordWorkedTime(job, checklistStatus, { manager: true, today });
  const missing = canApprove ? assignmentsMissingHours(service) : [];
  // The service is over once the last hours are in.
  const completesWith = missing.length === 1 && workedTimeCompletesJob(job, checklistStatus, today) ? missing[0].id : null;
  const rateOf = assignment => cleanerHourlyRateCents(service, assignment);
  // "No activity" only says something beside hours she sent.
  const showsRecord = assignment => activity && Boolean(activity[assignment.cleanerId]?.firstActionAt || assignment.reportedWork);
  const active = roster.map(id => assignments.find(item => item.cleanerId === id));
  const needsClientHours = hourlyClient && !job.billing?.hours && !job.archivedAt && roster.length > 0
    && active.every(item => Number.isInteger(item?.approvedWork?.minutes));
  const updateClientHours = async () => {
    setClientHours("saving");
    try {
      await refreshApprovedClientHours(job.id, active[0].id);
      await onRefresh?.();
      setClientHours("idle");
    } catch { setClientHours("failed"); }
  };
  return <section className="worked-time" aria-labelledby="worked-time-title" ref={sectionRef} tabIndex={-1}>
    <h3 id="worked-time-title">{missing.some(item => item.reportedWork) ? t.review : t.section}</h3>
    {!loading && !failed && needsClientHours && <p className="worked-time__note">
      <button className="button button--secondary" type="button" disabled={clientHours === "saving"} onClick={updateClientHours}>
        {clientHours === "saving" ? t.saving : t.refreshClientHours}
      </button>
      {clientHours === "failed" && <span role="alert"> {t.failed}</span>}
    </p>}
    {loading ? <p className="worked-time__note" role="status">{t.loading}</p> : failed ? <LoadError message={t.unavailable} onRetry={onRetry} />
      : team.length === 0 ? <p className="worked-time__note">{t.empty}</p>
      : team.map(assignment => <div className="worked-time__cleaner" key={assignment.id}>
        <h4>{names[roster.indexOf(assignment.cleanerId)]}</h4>
        {rateOf(assignment) !== null && <p className="form-hint worked-time__note">
          {t.cleanerRate.replace("{value}", formatPricingRate({ state: "ready", mode: "HOURLY", rateCents: rateOf(assignment) }, language))}
        </p>}
        <WorkedTimeForm key={`${assignment.approvedWork?.minutes ?? ""}:${assignment.payoutCents ?? ""}:${adjustedPayCents(assignment) ?? ""}`}
          manager language={language} allowSave={canApprove} completesJob={assignment.id === completesWith}
          rateCents={adjustedPayCents(assignment) === null ? rateOf(assignment) : null}
          detail={showsRecord(assignment) && <AppRecord activity={activity[assignment.cleanerId]} t={t} language={language} />}
          paid={isCleanerPaid(job, assignment.cleanerId)}
          touchUp={job.serviceType === "AIRBNB_TOUCH_UP"}
          work={{ reportedMinutes: assignment.reportedWork?.minutes, approvedMinutes: assignment.approvedWork?.minutes,
            reportedStart: assignment.reportedWork?.start, reportedEnd: assignment.reportedWork?.end,
            payoutCents: adjustedPayCents(assignment) ?? assignment.payoutCents,
            adjusted: adjustedPayCents(assignment) !== null }}
          onSave={async minutes => {
            const result = await approveWorkedTime(job.id, assignment.id, minutes, { completeJob: assignment.id === completesWith });
            await onRefresh?.();
            return { ...result, payoutCents: adjustedPayCents(assignment) ?? result.payoutCents };
          }}
          onRemoveApproval={assignment.approvedWork && !job.archivedAt ? async () => {
            await removeWorkedTimeApproval(job.id, assignment.id);
            await onRefresh?.();
          } : undefined} />
      </div>)}
    {canApprove && !loading && !failed && job.operationalStatus !== "COMPLETED" && team.length > 0 && !completesWith
      && <p className="form-hint worked-time__note">{t.countsLater}</p>}
    {team.some(assignment => activity?.[assignment.cleanerId]?.firstActionAt) && <p className="form-hint worked-time__note">{t.appRecordHint}</p>}
  </section>;
}
