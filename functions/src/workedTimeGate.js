// When worked hours can be saved, shared by the server and the manager's page.

const submittedChecklistStates = ["READY_FOR_REVIEW", "APPROVED", "LOCKED", "FINALIZED"];
const calendarDate = /^\d{4}-\d{2}-\d{2}$/;

/** The service day has arrived on the business's calendar (`today` is YYYY-MM-DD there). */
function serviceDayArrived(job, today) {
  return calendarDate.test(today ?? "") && typeof job?.scheduledDate === "string"
    && calendarDate.test(job.scheduledDate) && job.scheduledDate <= today;
}

/**
 * A cleaner reports hours after starting the work or sending the checklist. The manager does
 * not wait for either: from the service day on, she can type the hours herself.
 */
export function canRecordWorkedTime(job, checklistStatus, { manager = false, today } = {}) {
  if (["IN_PROGRESS", "COMPLETED"].includes(job?.operationalStatus)) return true;
  if (job?.operationalStatus !== "ASSIGNED") return false;
  return submittedChecklistStates.includes(checklistStatus) || (manager && serviceDayArrived(job, today));
}

/**
 * Only completed services count in the weekly close and the invoice, so saving the hours of a
 * service nobody opened can also complete it. Any checklist keeps its own way of finishing.
 */
export function workedTimeCompletesJob(job, checklistStatus, today) {
  return ["ASSIGNED", "IN_PROGRESS"].includes(job?.operationalStatus) && checklistStatus == null
    && serviceDayArrived(job, today);
}
