// Harness-only replacement for the three schedule calls of "Paste schedule":
// an in-memory schedule with fictitious services. Nothing is sent or saved.
const schedule = (globalThis.__syntheticSchedule = []);
const answer = () => new Promise((resolve) => setTimeout(resolve, 40));

export async function getServicePeriodJobs({ start, end }) {
  await answer();
  return { jobs: schedule.filter(({ scheduledDate }) => scheduledDate >= start && scheduledDate <= end), coverage: { truncated: false } };
}

export async function createJob(input) {
  await answer();
  const job = { ...input, id: `synthetic-${schedule.length + 1}`, operationalStatus: "UNASSIGNED" };
  schedule.push(job);
  return job;
}

export async function archiveJob(jobId, _actorUid, { reason }) {
  await answer();
  const index = schedule.findIndex(({ id }) => id === jobId);
  schedule[index] = { ...schedule[index], archivedAt: new Date(), archiveReason: reason };
}
