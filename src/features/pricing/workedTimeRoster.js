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

export function assignmentsMissingHours(service) {
  return hourlyAssignments(service).filter(assignment =>
    !assignment.approvedWork && !isCleanerPaid(service.job, assignment.cleanerId));
}

/** What the service record alone says while its team still loads. */
export function mayMissHours(job, roster) {
  const approved = Object.values(job.approvedAssignments ?? {});
  return paysByHour(job) && roster.some(id => !approved.includes(id) && !isCleanerPaid(job, id));
}
