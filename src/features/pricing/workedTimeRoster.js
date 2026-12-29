// Whose hours count on one service, and whose are still missing. Presentation only: the server checks again.

const paysByHour = (job) => job.billing?.mode === "HOURLY" || job.pay?.mode === "HOURLY";

export function isCleanerPaid(job, cleanerId) {
  return Boolean(job.payoutId || job.payoutPaidAt || job.payoutIdsByCleaner?.[cleanerId]);
}

/** In roster order: everybody when the client pays by the hour, else the cleaners who earn by the hour. */
export function hourlyAssignments({ job, assignments, roster, offers }) {
  return assignments.filter(assignment => {
    if (!roster.includes(assignment.cleanerId)) return false;
    const offer = assignment.sourceOfferId && offers?.find(item =>
      item.id === assignment.sourceOfferId && item.cleanerId === assignment.cleanerId);
    const pay = offer || assignment.paySnapshot;
    return job.billing?.mode === "HOURLY" || pay?.offeredPay?.mode === "HOURLY" || (!pay && job.pay?.mode === "HOURLY")
      || Boolean(assignment.reportedWork || assignment.approvedWork);
  }).sort((first, second) => roster.indexOf(first.cleanerId) - roster.indexOf(second.cleanerId));
}

/**
 * What an hour of this cleaner is worth, read like the server does (`loadWorkedTimeRate`): what she
 * accepted, else the service's own rate. Null when her pay does not follow the hours or is not loaded.
 */
export function cleanerHourlyRateCents({ job, offers }, assignment) {
  const offer = assignment.sourceOfferId && offers?.find(item =>
    item.id === assignment.sourceOfferId && item.cleanerId === assignment.cleanerId);
  if (assignment.sourceOfferId && !offer) return null;
  const terms = offer || assignment.paySnapshot;
  if (terms?.offeredPay?.mode === "HOURLY") return terms.offeredPay.rateCents ?? null;
  if (terms && ("offeredCompensation" in terms || "offeredPay" in terms)) return null;
  return job.pay?.mode === "HOURLY" ? job.pay.rateCents ?? null : null;
}

export function assignmentsMissingHours(service) {
  return hourlyAssignments(service).filter(assignment =>
    !assignment.approvedWork && !isCleanerPaid(service.job, assignment.cleanerId));
}

/** What the service record alone says while its team still loads. */
export function mayMissHours(job, roster) {
  const approved = Object.values(job.approvedAssignments ?? {});
  return paysByHour(job) && roster.some(id => !approved.includes(id) && !isCleanerPaid(job, id));
}
