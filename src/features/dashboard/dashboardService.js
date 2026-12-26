import { isJobFilled, requiredCleanerCount } from "../jobs/offerSlots.js";
import * as reads from "./dashboardReads.js";
import {
  getAssignedCleanerIds,
  normalizeJobRecord,
} from "../jobs/jobCompatibility.js";

const attentionJobLimit = 10;
const issueCandidateJobLimit = 10;
const next48HoursJobLimit = 20;
const recentlyCompletedJobLimit = 5;

/** Services without a cleaner further out than this are planning, not today's attention. */
export const assignmentHorizonDays = 14;

function jobFromSnapshot(snapshot) {
  return normalizeJobRecord(snapshot.data(), snapshot.id);
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function localDayStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addLocalDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function localWeekStart(date) {
  const mondayOffset = (date.getDay() + 6) % 7;
  return addLocalDays(date, -mondayOffset);
}

function isWithinNext48Hours(job, now, windowEnd) {
  if (!job.scheduledDate) {
    return false;
  }

  if (!job.scheduledStart) {
    const scheduledDayStart = new Date(`${job.scheduledDate}T00:00:00`);
    const scheduledDayEnd = new Date(`${job.scheduledDate}T23:59:59.999`);

    return scheduledDayStart <= windowEnd && scheduledDayEnd >= now;
  }

  const scheduledAt = new Date(`${job.scheduledDate}T${job.scheduledStart}`);
  return !Number.isNaN(scheduledAt.getTime()) && scheduledAt >= now && scheduledAt <= windowEnd;
}

function sortByScheduledDateTime(firstJob, secondJob) {
  return `${firstJob.scheduledDate || ""}T${firstJob.scheduledStart || ""}`.localeCompare(
    `${secondJob.scheduledDate || ""}T${secondJob.scheduledStart || ""}`,
  );
}

function uniqueJobs(jobs) {
  return [...new Map(jobs.map((job) => [job.id, job])).values()];
}

/** Dashboard operational views never include archived Jobs or orphaned/archived Properties. */
export function filterVisibleActiveJobs(jobs, propertiesById) {
  return jobs.filter((job) => {
    const property = propertiesById[job.propertyId];
    return !job.archivedAt && Boolean(property) && !property.archivedAt;
  });
}

export function visibleDashboardCounts({ todayJobs, openJobs, inProgressJobs, completedTodayJobs }) {
  return {
    today: todayJobs.length,
    needsAssignment: openJobs.length,
    inProgress: inProgressJobs.length,
    completedToday: completedTodayJobs.length,
  };
}

/**
 * Splits open services by the assignment horizon (today + 14 days, inclusive).
 * A service with no date stays in view: it needs attention whatever its date.
 */
export function splitByAssignmentHorizon(openJobs, horizonEnd) {
  const soon = [];
  const later = [];
  for (const job of openJobs) {
    (job.scheduledDate && job.scheduledDate > horizonEnd ? later : soon).push(job);
  }
  return { soon, later };
}

export function composeAttentionJobCandidates(attentionJobs, next48HoursJobs) {
  // The stale-status query intentionally retains older open work, while the bounded
  // next-48-hours query guarantees current assignment gaps are available to rank.
  return uniqueJobs([
    ...attentionJobs,
    ...next48HoursJobs.filter((job) =>
      ["UNASSIGNED", "OFFERED"].includes(job.operationalStatus),
    ),
  ]);
}

async function readDashboardPhase(phase, read, { isActive, onPhase }) {
  // SDK reads already in flight cannot be canceled. Do not launch the next wave
  // after a timeout, a retry or navigation has invalidated this attempt.
  if (isActive?.() === false) throw new Error("Dashboard load is no longer active");
  const report = (state, error) => {
    try {
      onPhase?.(phase, state, error);
    } catch {
      // Diagnostics must never change the query result.
    }
  };
  report("started");
  try {
    const result = await read();
    report("completed");
    return result;
  } catch (error) {
    report("error", error);
    throw error;
  }
}

/**
 * What a company without any job still has to set up; null once it has one.
 * Only asked when the Home's own reads found no job, so a working company pays nothing.
 */
async function firstStepsOf(properties, read, observation) {
  const { hasJob, hasClient, hasCleaner } = await readDashboardPhase("first_steps",
    () => reads.getFirstStepRecords(read), observation);
  if (hasJob) return null;
  return {
    client: hasClient,
    property: properties.some((property) => !property.archivedAt && property.active !== false),
    cleaner: hasCleaner,
  };
}

export async function getOperationalDashboard(observation = {}) {
  const read = reads.createDashboardRead(observation.isActive);
  const now = new Date();
  const windowEnd = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const today = localDateKey(now);
  const endDate = localDateKey(windowEnd);
  const todayStart = localDayStart(now);
  const tomorrowStart = new Date(
    todayStart.getFullYear(),
    todayStart.getMonth(),
    todayStart.getDate() + 1,
  );
  const weekStart = localWeekStart(now);
  const nextWeekStart = addLocalDays(weekStart, 7);
  const weekStartDate = localDateKey(weekStart);
  const weekEndDate = localDateKey(addLocalDays(weekStart, 6));
  const weekDays = Array.from({ length: 7 }, (_, index) =>
    localDateKey(addLocalDays(weekStart, index)),
  );
  const [
    propertiesSnapshot,
    openJobsSnapshot,
    inProgressSnapshot,
    next48HoursSnapshot,
    recentlyCompletedSnapshot,
    weeklyScheduledSnapshot,
    weeklyCompletedSnapshot,
  ] = await readDashboardPhase("core_reads", () => reads.getDashboardCore({
    today, endDate, weekStartDate, weekEndDate, weekStart, nextWeekStart,
  }, read), observation);
  const propertiesById = Object.fromEntries(propertiesSnapshot.docs.map((property) => [
    property.id,
    property.data(),
  ]));
  const hasNoJobInView = [openJobsSnapshot, inProgressSnapshot, next48HoursSnapshot, recentlyCompletedSnapshot,
    weeklyScheduledSnapshot, weeklyCompletedSnapshot].every((snapshot) => snapshot.docs.length === 0);
  const firstSteps = hasNoJobInView ? await firstStepsOf(Object.values(propertiesById), read, observation) : null;
  const visibleJobs = (snapshot) => filterVisibleActiveJobs(
    snapshot.docs.map(jobFromSnapshot),
    propertiesById,
  );
  const openJobs = visibleJobs(openJobsSnapshot).sort(sortByScheduledDateTime);
  const assignmentHorizonEnd = localDateKey(addLocalDays(todayStart, assignmentHorizonDays));
  const openByHorizon = splitByAssignmentHorizon(openJobs, assignmentHorizonEnd);
  const inProgressJobs = visibleJobs(inProgressSnapshot).sort(sortByScheduledDateTime);
  const recentlyCompletedJobs = visibleJobs(recentlyCompletedSnapshot)
    .slice(0, recentlyCompletedJobLimit);
  const next48HoursJobs = visibleJobs(next48HoursSnapshot)
    .filter((job) => isWithinNext48Hours(job, now, windowEnd))
    .sort(sortByScheduledDateTime)
    .slice(0, next48HoursJobLimit);
  const weeklyScheduledJobs = visibleJobs(weeklyScheduledSnapshot);
  const weeklyCompletedJobs = visibleJobs(weeklyCompletedSnapshot);
  const todayJobs = weeklyScheduledJobs.filter((job) => job.scheduledDate === today);
  const completedTodayJobs = weeklyCompletedJobs.filter((job) => {
    const completedAt = job.completedAt?.toDate?.();
    return completedAt && completedAt >= todayStart && completedAt < tomorrowStart;
  });
  const attentionJobs = composeAttentionJobCandidates(
    openJobs.slice(0, attentionJobLimit),
    next48HoursJobs,
  );
  // A team Job with a spot still open keeps its answers in view (FB08).
  const offeredAttentionJobs = attentionJobs.filter(
    (job) => job.operationalStatus === "OFFERED"
      || (job.operationalStatus === "ASSIGNED" && requiredCleanerCount(job) > 1 && !isJobFilled(job)),
  );
  const issueCandidateJobs = uniqueJobs([
    ...inProgressJobs.slice(0, issueCandidateJobLimit),
    ...recentlyCompletedJobs,
  ]);
  const [offeredJobOffers, issueGroups] = await Promise.all([
    readDashboardPhase("offers", () => Promise.all(
      offeredAttentionJobs.map(async (job) => {
        const [interestedOffers, pendingOffers] = await Promise.all([
          reads.getInterestedJobOffers(job.id, read),
          reads.getPendingJobOffers(job.id, read),
        ]);

        return {
          jobId: job.id,
          interestedOffers,
          hasPendingOffer: pendingOffers.length > 0,
        };
      }),
    ), observation),
    readDashboardPhase("issues", () => Promise.all(
      issueCandidateJobs.map(async (job) => ({
        job,
        issues: await reads.getOpenJobIssues(job.id, read),
      })),
    ), observation),
  ]);
  const cleanerNamesById = await readDashboardPhase("cleaner_names", () => reads.getCleanerNamesById([
    ...[...recentlyCompletedJobs, ...next48HoursJobs].flatMap((job) => [
      ...getAssignedCleanerIds(job),
      job.assignedCleanerId,
    ]),
    ...offeredJobOffers.flatMap(({ interestedOffers }) =>
      interestedOffers.map((offer) => offer.cleanerId),
    ),
  ], read), observation);

  return {
    firstSteps,
    counts: {
      ...visibleDashboardCounts({
        todayJobs,
        openJobs,
        inProgressJobs,
        completedTodayJobs,
      }),
      openIssues: issueGroups.flatMap(({ issues }) => issues).length,
      needsAssignmentSoon: openByHorizon.soon.length,
    },
    attentionJobs,
    laterAssignment: {
      count: openByHorizon.later.length,
      after: assignmentHorizonEnd,
      firstDate: openByHorizon.later[0]?.scheduledDate ?? null,
    },
    offersByJob: Object.fromEntries(
      offeredJobOffers.map(({ jobId, interestedOffers }) => [jobId, interestedOffers]),
    ),
    pendingOffersByJob: Object.fromEntries(
      offeredJobOffers.map(({ jobId, hasPendingOffer }) => [jobId, hasPendingOffer]),
    ),
    cleanerNamesById,
    openIssues: issueGroups.flatMap(({ job, issues }) =>
      issues.map((issue) => ({ ...issue, job })),
    ),
    next48HoursJobs,
    recentlyCompletedJobs,
    weeklySummary: {
      scheduled: weeklyScheduledJobs.length,
      assigned: weeklyScheduledJobs.filter((job) => job.operationalStatus === "ASSIGNED").length,
      needsAssignment: weeklyScheduledJobs.filter((job) =>
        ["UNASSIGNED", "OFFERED"].includes(job.operationalStatus),
      ).length,
      completed: weeklyCompletedJobs.length,
      dailyLoad: weekDays.map((date) => ({
        date,
        count: weeklyScheduledJobs.filter((job) => job.scheduledDate === date).length,
      })),
    },
  };
}
