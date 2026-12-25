import { useEffect, useState } from "react";
import { adjustedPayCents } from "../../../functions/src/cleanerPayAmount.js";
import { LoadError } from "../../components/LoadError.jsx";
import { formatWorkedMinutes, WorkedTimeForm } from "./WorkedTimeForm.jsx";
import { formatRecordedTime, recordedSpanMinutes } from "./workClock.js";
import { workedTimeMessages } from "./workedTimeMessages.js";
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

export function JobWorkedTime({ job, assignments, roster, offers, names, language, checklistStatus, loading, failed, onRetry, onRefresh,
  subscribeWorkActivity = subscribeToJobWorkActivity }) {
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
  const hourlyAssignments = assignments.filter(assignment => {
    if (!roster.includes(assignment.cleanerId)) return false;
    const offer = assignment.sourceOfferId && offers?.find(item =>
      item.id === assignment.sourceOfferId && item.cleanerId === assignment.cleanerId);
    const pay = offer || assignment.paySnapshot;
    return hourlyClient || pay?.offeredPay?.mode === "HOURLY" || (!pay && job.pay?.mode === "HOURLY")
      || Boolean(assignment.reportedWork || assignment.approvedWork);
  }).sort((first, second) => roster.indexOf(first.cleanerId) - roster.indexOf(second.cleanerId));
  if (!hourlyClient && job.pay?.mode !== "HOURLY" && !hourlyAssignments.length) return null;
  const canApprove = ["IN_PROGRESS", "COMPLETED"].includes(job.operationalStatus)
    || (job.operationalStatus === "ASSIGNED" && ["READY_FOR_REVIEW", "APPROVED", "LOCKED", "FINALIZED"].includes(checklistStatus));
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
  const isPaid = assignment => Boolean(job.payoutId || job.payoutPaidAt || job.payoutIdsByCleaner?.[assignment.cleanerId]);
  const hasPending = canApprove && !job.archivedAt
    && hourlyAssignments.some(assignment => !assignment.approvedWork && !isPaid(assignment));
  return <section className="worked-time" aria-labelledby="worked-time-title">
    <h3 id="worked-time-title">{hasPending ? t.review : t.section}</h3>
    {!loading && !failed && needsClientHours && <p className="worked-time__note">
      <button className="button button--secondary" type="button" disabled={clientHours === "saving"} onClick={updateClientHours}>
        {clientHours === "saving" ? t.saving : t.refreshClientHours}
      </button>
      {clientHours === "failed" && <span role="alert"> {t.failed}</span>}
    </p>}
    {loading ? <p className="worked-time__note" role="status">{t.loading}</p> : failed ? <LoadError message={t.unavailable} onRetry={onRetry} />
      : hourlyAssignments.length === 0 ? <p className="worked-time__note">{t.empty}</p>
      : hourlyAssignments.map(assignment => <div className="worked-time__cleaner" key={assignment.id}>
        <h4>{names[roster.indexOf(assignment.cleanerId)]}</h4>
        {(assignment.paySnapshot?.offeredPay || offers?.find(offer => offer.id === assignment.sourceOfferId)?.offeredPay)
          && <p className="form-hint worked-time__note">{t.agreedRate}</p>}
        <WorkedTimeForm key={`${assignment.approvedWork?.minutes ?? ""}:${assignment.payoutCents ?? ""}:${adjustedPayCents(assignment) ?? ""}`}
          manager language={language} allowSave={canApprove && !job.archivedAt}
          detail={activity && <AppRecord activity={activity[assignment.cleanerId]} t={t} language={language} />}
          paid={isPaid(assignment)}
          touchUp={job.serviceType === "AIRBNB_TOUCH_UP"}
          work={{ reportedMinutes: assignment.reportedWork?.minutes, approvedMinutes: assignment.approvedWork?.minutes,
            reportedStart: assignment.reportedWork?.start, reportedEnd: assignment.reportedWork?.end,
            payoutCents: adjustedPayCents(assignment) ?? assignment.payoutCents,
            adjusted: adjustedPayCents(assignment) !== null }}
          onSave={async minutes => {
            const result = await approveWorkedTime(job.id, assignment.id, minutes);
            await onRefresh?.();
            return { ...result, payoutCents: adjustedPayCents(assignment) ?? result.payoutCents };
          }}
          onRemoveApproval={assignment.approvedWork && !job.archivedAt ? async () => {
            await removeWorkedTimeApproval(job.id, assignment.id);
            await onRefresh?.();
          } : undefined} />
      </div>)}
    {activity && hourlyAssignments.length > 0 && <p className="form-hint worked-time__note">{t.appRecordHint}</p>}
  </section>;
}
