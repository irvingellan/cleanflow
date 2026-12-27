// Harness-only replacement for the reads and writes of services that repeat:
// an in-memory schedule with fictitious services. Nothing is sent or saved.
import { repeatCleaners, repeatDaysOff, repeatSchedule } from "./repeatFixtures.js";

const schedule = (globalThis.__syntheticRepeat = repeatSchedule());
const answer = () => new Promise((resolve) => setTimeout(resolve, 40));
const inOrder = (jobs) => jobs.sort((first, second) => first.scheduledDate.localeCompare(second.scheduledDate));

function closeEnd(seriesId) {
  for (const job of schedule) {
    if (job.repeat?.seriesId === seriesId) delete job.repeat.endsOn;
  }
}

export async function getPropertyJobsFrom(propertyId, from) {
  await answer();
  return { jobs: inOrder(schedule.filter((job) => job.propertyId === propertyId && job.scheduledDate >= from)), isPartial: false };
}

export async function getCleanerDaysFrom(cleanerId, from) {
  await answer();
  const jobs = schedule.filter((job) => job.assignedCleanerIds.includes(cleanerId) && job.scheduledDate >= from && !job.archivedAt);
  return { blocks: repeatDaysOff, jobs: inOrder(jobs), isPartial: false };
}

/** The open services of one day, for the notice that this house already has one. */
export async function getJobs({ date }) {
  await answer();
  return { jobs: schedule.filter((job) => job.scheduledDate === date && !job.archivedAt), hasMore: false };
}

/** The real hook reads the names of the cleaners in these services. */
export function useCleanerNames() {
  return Object.fromEntries(repeatCleaners.map(({ id, name }) => [id, name]));
}

export async function getEndingRepeats({ start, end }) {
  await answer();
  return schedule.filter((job) => job.repeat?.endsOn >= start && job.repeat.endsOn <= end);
}

export async function createRepeatedJobs({ guestName, ...input }, { rule, dates, start = null, end = null }) {
  await answer();
  const first = schedule.length + 1;
  const seriesId = end?.seriesId ?? start?.id ?? `synthetic-${first}`;
  closeEnd(seriesId);
  if (start) schedule.find(({ id }) => id === start.id).repeat = { ...rule, seriesId };
  const jobs = dates.map((scheduledDate, index) => ({
    ...input, id: `synthetic-${first + index}`, scheduledDate, operationalStatus: "UNASSIGNED", assignedCleanerIds: [], schemaVersion: 2,
    ...(index === 0 && guestName && { guestName }), repeat: { ...rule, seriesId, ...(scheduledDate === dates.at(-1) && { endsOn: scheduledDate }) },
  }));
  schedule.push(...jobs);
  return jobs;
}

export async function archiveRepeatedJobs(jobIds, { seriesId, archiveReason }) {
  await answer();
  closeEnd(seriesId);
  for (const job of schedule) if (jobIds.includes(job.id)) Object.assign(job, { archivedAt: new Date(), archiveReason: archiveReason.reason });
}

export async function endRepeat({ seriesId }) {
  await answer();
  closeEnd(seriesId);
}

export async function assignCleanerToRepeat(cleanerId, jobIds) {
  await answer();
  for (const job of schedule) {
    if (jobIds.includes(job.id)) Object.assign(job, { operationalStatus: "ASSIGNED", assignedCleanerIds: [...job.assignedCleanerIds, cleanerId] });
  }
  return jobIds;
}
