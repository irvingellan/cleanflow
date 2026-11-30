/** Saved answers or photos lock the date. The server repeats this check with every record. */
function checklistHasStarted(run) {
  return run.status !== "DRAFT" || (run.draft?.revision ?? 0) > 0 || (run.evidence?.length ?? 0) > 0;
}

// Presentation only: preserves Job Detail's existing ordered schedule guard.
export function jobScheduleAvailability(job, { run, loading = false, error = false } = {}) {
  if (job.archivedAt || !["UNASSIGNED", "OFFERED", "ASSIGNED"].includes(job.operationalStatus)) return "jobs.scheduleReadOnlyState";
  if (loading) return "jobs.scheduleCheckingChecklist";
  if (error) return "jobs.scheduleChecklistUnavailable";
  if (run && checklistHasStarted(run)) return "jobs.scheduleLockedByChecklist";
  return null;
}
