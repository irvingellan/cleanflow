import {
  addDoc,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import {
  collection as serverCollection, getDocs as getServerDocs, limit as serverLimit,
  orderBy as serverOrderBy, query as serverQuery, startAfter as serverStartAfter,
  where as serverWhere,
} from "firebase/firestore/lite";
import { db } from "../../services/firebase/client.js";
import { readAvailabilityForPicker } from "../availability/managerAvailabilityService.js";
import { serverFirestore, withReadDeadline } from "../../services/firebase/serverReads.js";
import { buildDataProvenanceUpdate } from "../../lib/dataProvenance.js";
import { buildArchiveUpdate, buildRestoreUpdate, filterArchivedRecords } from "../../lib/archiveState.js";
import { buildJobArchiveReason } from "./jobArchiveReason.js";
import {
  buildCurrentJobCreateData,
  buildJobDetailsUpdate,
  canEditJobDetails,
  isAssignmentAwareJob,
  normalizeJobRecord,
  optionalJobPrice,
} from "./jobCompatibility.js";
import { jobPricesLocked, jobPriceSnapshot, snapshotFromResolvedPricing } from "./jobPricingForm.js";
import { resolveJobPricing } from "../pricing/pricingModel.js";
import { requiredCleanerCount as cleanerCountForJob } from "./offerSlots.js";
import { normalizeServiceType } from "../../../functions/src/serviceTypes.js";
import { buildChecklistContextRevisionUpdate } from "./checklistContextRevision.js";
import {
  cleanerSelectionHistoryLimit, cleanerSelectionScheduleLimit, committedCleanerStatuses,
  projectCleanerSelectionContext,
} from "./cleanerSelectionContext.js";
import { currentOrganizationId } from "../../services/organization/currentOrganization.js";

const jobWorklistLimit = 100;
// Deleted services keep their open status, so one page can be mostly records
// the list then hides. Open work is read to the end, up to this many pages.
const openWorklistMaxPages = 10;
const upcomingSummaryLimit = 3;
// A house lists enough to compare services booked for the same day.
const propertyUpcomingLimit = 10;
const upcomingReadPageSize = 20;
const upcomingReadMaxPages = 10;
// A cleaner rarely has more than a few weeks booked; the manager sees them all.
const cleanerUpcomingLimit = 30;
const activeOperationalStatuses = [
  "UNASSIGNED",
  "OFFERED",
  "ASSIGNED",
  "IN_PROGRESS",
];

function jobsCollection() {
  const organizationId = currentOrganizationId();
  return collection(db, "organizations", organizationId, "jobs");
}

function jobDocument(jobId) {
  const organizationId = currentOrganizationId();
  return doc(db, "organizations", organizationId, "jobs", jobId);
}

function jobFromSnapshot(snapshot) {
  return normalizeJobRecord(snapshot.data(), snapshot.id);
}

export async function getJobById(jobId, { serverOnly = false } = {}) {
  const read = serverOnly ? getDocFromServer : getDoc;
  const snapshot = await read(jobDocument(jobId));
  if (!snapshot.exists()) {
    const error = new Error("Job not found.");
    error.code = "job-not-found";
    throw error;
  }
  return jobFromSnapshot(snapshot);
}

export function subscribeToJob(jobId, onChange) {
  return onSnapshot(jobDocument(jobId), (snapshot) => {
    if (snapshot.exists() && !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
      onChange(jobFromSnapshot(snapshot));
    }
  }, () => { /* The existing Job Detail reload remains available on a listen error. */ });
}

const servicePeriodPageSize = 50;
const maxServicePeriodJobs = 200;

/** Read each source once per picker. A failed source keeps the other facts usable. */
export async function getCleanerSelectionContext(target, { signal } = {}) {
  const organizationId = currentOrganizationId();
  signal?.throwIfAborted();
  const records = serverCollection(serverFirestore(), "organizations", organizationId, "jobs");
  const { propertyId, scheduledDate } = target;
  const sources = [
    scheduledDate ? getServerDocs(serverQuery(records,
      serverWhere("scheduledDate", "==", scheduledDate),
      serverWhere("operationalStatus", "in", committedCleanerStatuses),
      serverLimit(cleanerSelectionScheduleLimit + 1))) : null,
    propertyId ? getServerDocs(serverQuery(records,
      serverWhere("propertyId", "==", propertyId),
      serverWhere("operationalStatus", "==", "COMPLETED"),
      serverOrderBy("completedAt", "desc"),
      serverLimit(cleanerSelectionHistoryLimit + 1))) : null,
    scheduledDate ? readAvailabilityForPicker(scheduledDate) : null,
  ];
  // Finish before the picker's ten-second deadline. A stalled source cannot discard completed reads.
  const reads = await Promise.allSettled(sources.map(source => source && withReadDeadline(source, 8_000)));
  signal?.throwIfAborted();
  const failure = reads.find(read => read.status === "rejected");
  if (failure && !reads.some(read => read.status === "fulfilled" && read.value !== null)) throw failure.reason;
  const [schedule, history, availability] = reads;
  const rows = (read) => read.value?.docs.map(row => ({ ...row.data(), id: row.id })) || [];
  const result = projectCleanerSelectionContext(target, rows(schedule), rows(history), availability.value ?? []);
  if (schedule.status === "rejected" || history.status === "rejected") result.jobContextUnavailable = true;
  if (availability.status === "rejected") result.availabilityUnavailable = true;
  return result;
}

/** Cursor includes the document ID, so jobs on the same date cannot be skipped. */
export async function getServicePeriodJobs({ start, end }, { signal } = {}) {
  const organizationId = currentOrganizationId();
  const records = serverCollection(serverFirestore(), "organizations", organizationId, "jobs");
  const jobs = [];
  let cursor;
  for (let offset = 0; offset < maxServicePeriodJobs; offset += servicePeriodPageSize) {
    signal?.throwIfAborted();
    const isLastPage = offset + servicePeriodPageSize === maxServicePeriodJobs;
    const snapshot = await getServerDocs(serverQuery(records,
      serverWhere("scheduledDate", ">=", start), serverWhere("scheduledDate", "<=", end),
      serverOrderBy("scheduledDate", "asc"), ...(cursor ? [serverStartAfter(cursor)] : []),
      serverLimit(servicePeriodPageSize + Number(isLastPage))));
    signal?.throwIfAborted();
    jobs.push(...snapshot.docs.slice(0, servicePeriodPageSize).map(jobFromSnapshot));
    if (snapshot.docs.length < servicePeriodPageSize || isLastPage) {
      return { jobs, coverage: { limit: maxServicePeriodJobs, scanned: jobs.length, truncated: snapshot.docs.length > servicePeriodPageSize } };
    }
    cursor = snapshot.docs.at(-1);
  }
}

function currentLocalDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function currentLocalDayStart() {
  const date = new Date();
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addLocalDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function propertyIdsInGroups(propertyIds) {
  const groups = [];

  for (let index = 0; index < propertyIds.length; index += 30) {
    groups.push(propertyIds.slice(index, index + 30));
  }

  return groups;
}

function uniqueJobs(jobs) {
  return [...new Map(jobs.map((job) => [job.id, job])).values()];
}

function historySortValue(job) {
  const completedAt = job.completedAt?.toMillis?.();

  if (completedAt) {
    return completedAt;
  }

  const scheduledAt = new Date(`${job.scheduledDate || ""}T00:00:00`).getTime();
  return Number.isNaN(scheduledAt) ? 0 : scheduledAt;
}

function recentJobsFromSnapshots(snapshots) {
  return uniqueJobs(
    snapshots.flatMap((snapshot) => snapshot.docs.map(jobFromSnapshot)),
  )
    .filter((job) => !job.archivedAt)
    .sort((firstJob, secondJob) => historySortValue(secondJob) - historySortValue(firstJob))
    .slice(0, 10);
}

function upcomingJobSortValue(job) {
  return `${job.scheduledDate || ""}T${job.scheduledStart || ""}`;
}

function upcomingJobsFromSnapshots(snapshots) {
  return uniqueJobs(
    snapshots.flatMap((snapshot) => snapshot.docs.map(jobFromSnapshot)),
  ).filter((job) => !job.archivedAt).sort((firstJob, secondJob) =>
    upcomingJobSortValue(firstJob).localeCompare(upcomingJobSortValue(secondJob)),
  );
}

function statusesForFilter(status) {
  if (status === "all") return [...activeOperationalStatuses, "COMPLETED"];
  if (status === "completed") return ["COMPLETED"];
  return activeStatusesForFilter(status);
}

function activeStatusesForFilter(status) {
  if (status === "needs-assignment") return ["UNASSIGNED", "OFFERED"];
  if (status === "offered") return ["OFFERED"];
  if (status === "assigned") return ["ASSIGNED"];
  if (status === "in-progress") return ["IN_PROGRESS"];
  return activeOperationalStatuses;
}

function scheduledDateConstraints(datePreset) {
  const today = currentLocalDate();

  if (datePreset === "today") {
    return [serverWhere("scheduledDate", "==", today)];
  }

  if (datePreset === "next-7-days") {
    return [
      serverWhere("scheduledDate", ">=", today),
      serverWhere("scheduledDate", "<=", currentLocalDate(addLocalDays(new Date(), 7))),
    ];
  }

  if (datePreset === "past-7-days" || datePreset === "past-30-days") {
    const days = datePreset === "past-7-days" ? 7 : 30;
    return [
      serverWhere("scheduledDate", ">=", currentLocalDate(addLocalDays(new Date(), -days))),
      serverWhere("scheduledDate", "<", today),
    ];
  }

  return [];
}

/** The same periods as scheduledDateConstraints, for records already read. */
function scheduledInPreset(scheduledDate, datePreset) {
  const today = currentLocalDate();
  const day = (offset) => currentLocalDate(addLocalDays(new Date(), offset));
  if (datePreset === "today") return scheduledDate === today;
  if (datePreset === "next-7-days") return scheduledDate >= today && scheduledDate <= day(7);
  if (datePreset === "past-7-days") return scheduledDate >= day(-7) && scheduledDate < today;
  if (datePreset === "past-30-days") return scheduledDate >= day(-30) && scheduledDate < today;
  return true;
}

function completedAtConstraints(datePreset) {
  const dayStart = currentLocalDayStart();

  if (datePreset === "today") {
    return [
      serverWhere("completedAt", ">=", dayStart),
      serverWhere("completedAt", "<", addLocalDays(dayStart, 1)),
    ];
  }

  if (datePreset === "next-7-days") {
    return [
      serverWhere("completedAt", ">=", addLocalDays(dayStart, 1)),
      serverWhere("completedAt", "<", addLocalDays(dayStart, 8)),
    ];
  }

  if (datePreset === "past-7-days" || datePreset === "past-30-days") {
    const days = datePreset === "past-7-days" ? 7 : 30;
    return [
      serverWhere("completedAt", ">=", addLocalDays(dayStart, -days)),
      serverWhere("completedAt", "<", dayStart),
    ];
  }

  return [];
}

// One-shot server reads with a deadline: a full-SDK read on a stalled realtime
// channel (seen on iPhone Safari) could hold the Jobs list for 30 s or more.
function pagedJobQuery(constraints, cursor) {
  const organizationId = currentOrganizationId();
  return serverQuery(
    serverCollection(serverFirestore(), "organizations", organizationId, "jobs"),
    ...constraints,
    ...(cursor ? [serverStartAfter(cursor)] : []),
    serverLimit(jobWorklistLimit + 1),
  );
}

function pageFromSnapshot(snapshot, includeArchived = false) {
  const documents = snapshot.docs.slice(0, jobWorklistLimit);

  return {
    jobs: filterArchivedRecords(documents.map(jobFromSnapshot), includeArchived),
    cursor: documents.at(-1) || null,
    hasMore: snapshot.docs.length > jobWorklistLimit,
  };
}

/** Reads open work to the end; a page of deleted records must not hide later services. */
async function readOpenJobPages(constraints, cursor, includeArchived) {
  const jobs = [];
  let page = null;
  for (let pageCount = 0; pageCount < openWorklistMaxPages; pageCount += 1) {
    page = pageFromSnapshot(
      await withReadDeadline(getServerDocs(pagedJobQuery(constraints, page?.cursor || cursor))),
      includeArchived,
    );
    jobs.push(...page.jobs);
    if (!page.hasMore) break;
  }
  return { jobs, cursor: page.cursor, hasMore: page.hasMore };
}

function exhaustedPage(jobs, page) {
  return {
    jobs,
    nextPageCursors: {
      activeCursor: page.hasMore ? page.cursor : null,
      completedCursor: null,
      activeExhausted: !page.hasMore,
      completedExhausted: true,
    },
    hasMore: page.hasMore,
  };
}

export async function getJobs(
  { status = "open", datePreset = "any", date = "" } = {},
  {
    activeCursor = null,
    completedCursor = null,
    activeExhausted = false,
    completedExhausted = false,
    includeArchived = false,
  } = {},
) {
  if (status === "deleted") {
    // Deleted services are few: read them to the end, most recently deleted first.
    const page = activeExhausted
      ? { jobs: [], cursor: null, hasMore: false }
      : await readOpenJobPages(date
        ? [serverWhere("scheduledDate", "==", date)]
        : [serverWhere("archivedAt", ">", new Date(0)), serverOrderBy("archivedAt", "desc")], activeCursor, true);
    return exhaustedPage(
      page.jobs.filter((job) => job.archivedAt && scheduledInPreset(job.scheduledDate, datePreset)),
      page,
    );
  }

  if (date) {
    // One day is small: read every service scheduled on it and narrow by status here.
    const statuses = statusesForFilter(status);
    const page = activeExhausted
      ? { jobs: [], cursor: null, hasMore: false }
      : await readOpenJobPages([serverWhere("scheduledDate", "==", date)], activeCursor, includeArchived);
    return exhaustedPage(page.jobs.filter((job) => statuses.includes(job.operationalStatus)), page);
  }

  const shouldLoadCompleted = status === "all" || status === "completed";
  const shouldLoadActive = status !== "completed";
  const activeStatuses = activeStatusesForFilter(status);
  const activeQuery = shouldLoadActive && !activeExhausted
    ? readOpenJobPages([
        serverWhere("operationalStatus", "in", activeStatuses),
        ...scheduledDateConstraints(datePreset),
        serverOrderBy("scheduledDate", "asc"),
      ], activeCursor, includeArchived)
    : Promise.resolve(null);
  // Completed work is filtered and ordered by when it actually completed; active work uses
  // its scheduled date so upcoming and overdue operations remain visible in schedule order.
  const completedQuery = shouldLoadCompleted && !completedExhausted
    ? withReadDeadline(getServerDocs(pagedJobQuery([
        serverWhere("operationalStatus", "==", "COMPLETED"),
        ...completedAtConstraints(datePreset),
        serverOrderBy("completedAt", "desc"),
      ], completedCursor)))
    : Promise.resolve(null);
  const [activePage, completedSnapshot] = await Promise.all([activeQuery, completedQuery]);
  const completedPage = completedSnapshot ? pageFromSnapshot(completedSnapshot, includeArchived) : null;

  // Cleaner/property/search controls refine these bounded, status/date-indexed candidates.
  // Combining every optional filter in Firestore would require an unsustainable index matrix.
  return {
    jobs: uniqueJobs([
      ...(activePage?.jobs || []),
      ...(completedPage?.jobs || []),
    ]),
    nextPageCursors: {
      activeCursor: activePage?.hasMore ? activePage.cursor : null,
      completedCursor: completedPage?.hasMore ? completedPage.cursor : null,
      activeExhausted: !shouldLoadActive || !activePage?.hasMore,
      completedExhausted: !shouldLoadCompleted || !completedPage?.hasMore,
    },
    hasMore: Boolean(activePage?.hasMore || completedPage?.hasMore),
  };
}

/**
 * Reads until it has one more visible Job than the summary shows, or no records are left.
 * Deleted Jobs keep their open status, so they must not use up the visible rows.
 */
async function readUpcomingJobs(constraints, visibleLimit) {
  const organizationId = currentOrganizationId();
  const jobs = serverCollection(serverFirestore(), "organizations", organizationId, "jobs");
  const docs = [];
  let visibleCount = 0;
  let pageSize = visibleLimit + 1;
  let cursor = null;

  for (let pageCount = 0; pageCount < upcomingReadMaxPages; pageCount += 1) {
    const page = await getServerDocs(serverQuery(
      jobs,
      ...constraints,
      ...(cursor ? [serverStartAfter(cursor)] : []),
      serverLimit(pageSize),
    ));
    docs.push(...page.docs);
    visibleCount += page.docs.filter((snapshot) => !snapshot.data().archivedAt).length;
    if (visibleCount > visibleLimit || page.docs.length < pageSize) return { docs, hasMore: false };
    cursor = page.docs.at(-1);
    pageSize = upcomingReadPageSize;
  }

  // The read stopped early: offer the full list instead of looking complete.
  return { docs, hasMore: true };
}

function upcomingSummary(reads, visibleLimit) {
  const upcomingJobs = upcomingJobsFromSnapshots(reads);

  return {
    upcomingJob: upcomingJobs[0] || null,
    upcomingJobs: upcomingJobs.slice(0, visibleLimit),
    hasMoreUpcoming: upcomingJobs.length > visibleLimit || reads.some((read) => read.hasMore),
  };
}

// The history summaries below are one-shot server reads with a deadline, like the Jobs list.
export async function getPropertyJobHistory(propertyId) {
  const organizationId = currentOrganizationId();
  const today = currentLocalDate();
  const jobs = serverCollection(serverFirestore(), "organizations", organizationId, "jobs");
  const [upcomingSnapshot, scheduledHistorySnapshot, completedHistorySnapshot] = await withReadDeadline(Promise.all([
    readUpcomingJobs([
      serverWhere("propertyId", "==", propertyId),
      serverWhere("operationalStatus", "in", activeOperationalStatuses),
      serverWhere("scheduledDate", ">=", today),
      serverOrderBy("scheduledDate", "asc"),
    ], propertyUpcomingLimit),
    getServerDocs(
      serverQuery(
        jobs,
        serverWhere("propertyId", "==", propertyId),
        serverWhere("scheduledDate", "<", today),
        serverOrderBy("scheduledDate", "desc"),
        serverLimit(10),
      ),
    ),
    getServerDocs(
      serverQuery(
        jobs,
        serverWhere("propertyId", "==", propertyId),
        serverWhere("operationalStatus", "==", "COMPLETED"),
        serverOrderBy("completedAt", "desc"),
        serverLimit(10),
      ),
    ),
  ]));

  return {
    ...upcomingSummary([upcomingSnapshot], propertyUpcomingLimit),
    recentJobs: recentJobsFromSnapshots([
      scheduledHistorySnapshot,
      completedHistorySnapshot,
    ]),
  };
}

export async function getCleanerJobHistory(cleanerId) {
  const organizationId = currentOrganizationId();
  const today = currentLocalDate();
  const jobs = serverCollection(serverFirestore(), "organizations", organizationId, "jobs");
  const snapshots = await withReadDeadline(Promise.all([
    serverWhere("assignedCleanerId", "==", cleanerId),
    serverWhere("assignedCleanerIds", "array-contains", cleanerId),
  ].flatMap((cleanerConstraint) => [
    getServerDocs(
      serverQuery(
        jobs,
        cleanerConstraint,
        serverWhere("operationalStatus", "in", ["ASSIGNED", "IN_PROGRESS"]),
        serverWhere("scheduledDate", ">=", today),
        serverOrderBy("scheduledDate", "asc"),
        serverLimit(cleanerUpcomingLimit + 1),
      ),
    ),
    getServerDocs(
      serverQuery(
        jobs,
        cleanerConstraint,
        serverWhere("scheduledDate", "<", today),
        serverOrderBy("scheduledDate", "desc"),
        serverLimit(10),
      ),
    ),
    getServerDocs(
      serverQuery(
        jobs,
        cleanerConstraint,
        serverWhere("operationalStatus", "==", "COMPLETED"),
        serverOrderBy("completedAt", "desc"),
        serverLimit(10),
      ),
    ),
  ])));

  // The manager's list mirrors the cleaner's Hub agenda: every upcoming
  // assigned service, never a cancelled (archived) one. Firestore orders equal
  // scheduled dates by document ID.
  const upcomingJobs = uniqueJobs(
    [snapshots[0], snapshots[3]].flatMap((snapshot) => snapshot.docs.map(jobFromSnapshot)),
  ).filter((job) => !job.archivedAt).sort((firstJob, secondJob) =>
    firstJob.scheduledDate.localeCompare(secondJob.scheduledDate)
      || (firstJob.id < secondJob.id ? -1 : firstJob.id > secondJob.id ? 1 : 0),
  );

  return {
    upcomingJobs: upcomingJobs.slice(0, cleanerUpcomingLimit),
    hasMoreUpcoming: upcomingJobs.length > cleanerUpcomingLimit,
    recentJobs: recentJobsFromSnapshots([
      snapshots[1],
      snapshots[2],
      snapshots[4],
      snapshots[5],
    ]),
  };
}

export async function getClientJobHistory(clientId, propertyIds) {
  const organizationId = currentOrganizationId();
  const today = currentLocalDate();
  const jobs = serverCollection(serverFirestore(), "organizations", organizationId, "jobs");
  const propertyIdGroups = propertyIdsInGroups(propertyIds);
  const upcomingQueries = [
    [
      serverWhere("clientId", "==", clientId),
      serverWhere("operationalStatus", "in", activeOperationalStatuses),
      serverWhere("scheduledDate", ">=", today),
      serverOrderBy("scheduledDate", "asc"),
    ],
    ...propertyIdGroups.flatMap((propertyIdGroup) =>
      activeOperationalStatuses.map((operationalStatus) => [
        serverWhere("propertyId", "in", propertyIdGroup),
        serverWhere("operationalStatus", "==", operationalStatus),
        serverWhere("scheduledDate", ">=", today),
        serverOrderBy("scheduledDate", "asc"),
      ]),
    ),
  ];
  const historyQueries = [
    serverQuery(
      jobs,
      serverWhere("clientId", "==", clientId),
      serverWhere("scheduledDate", "<", today),
      serverOrderBy("scheduledDate", "desc"),
      serverLimit(10),
    ),
    ...propertyIdGroups.map((propertyIdGroup) =>
      serverQuery(
        jobs,
        serverWhere("propertyId", "in", propertyIdGroup),
        serverWhere("scheduledDate", "<", today),
        serverOrderBy("scheduledDate", "desc"),
        serverLimit(10),
      ),
    ),
  ];
  const completedHistoryQueries = [
    serverQuery(
      jobs,
      serverWhere("clientId", "==", clientId),
      serverWhere("operationalStatus", "==", "COMPLETED"),
      serverOrderBy("completedAt", "desc"),
      serverLimit(10),
    ),
    ...propertyIdGroups.map((propertyIdGroup) =>
      serverQuery(
        jobs,
        serverWhere("propertyId", "in", propertyIdGroup),
        serverWhere("operationalStatus", "==", "COMPLETED"),
        serverOrderBy("completedAt", "desc"),
        serverLimit(10),
      ),
    ),
  ];
  const [upcomingSnapshots, historySnapshots, completedHistorySnapshots] = await withReadDeadline(Promise.all([
    Promise.all(upcomingQueries.map((constraints) => readUpcomingJobs(constraints, upcomingSummaryLimit))),
    Promise.all(historyQueries.map((jobQuery) => getServerDocs(jobQuery))),
    Promise.all(completedHistoryQueries.map((jobQuery) => getServerDocs(jobQuery))),
  ]));
  const recentJobs = recentJobsFromSnapshots([
    ...historySnapshots,
    ...completedHistorySnapshots,
  ]);

  return {
    ...upcomingSummary(upcomingSnapshots, upcomingSummaryLimit),
    recentJobs,
  };
}

export async function assignCleanerToJob(jobId, cleaner) {
  const reference = jobDocument(jobId);

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);

    if (!snapshot.exists()) {
      const error = new Error("Job not found.");
      error.code = "job-not-found";
      throw error;
    }

    const job = snapshot.data();

    if (isAssignmentAwareJob(job)) {
      const error = new Error("Assignment-aware Jobs use the team assignment workflow.");
      error.code = "assignment-aware-job";
      error.job = jobFromSnapshot(snapshot);
      throw error;
    }

    if (job.assignedCleanerId || job.operationalStatus === "ASSIGNED") {
      const error = new Error("This job is already assigned.");
      error.code = "job-already-assigned";
      error.job = jobFromSnapshot(snapshot);
      throw error;
    }

    const updates = {
      assignedCleanerId: cleaner.id,
      assignedCleanerName: cleaner.name,
      assignedAt: serverTimestamp(),
      operationalStatus: "ASSIGNED",
    };
    transaction.update(reference, {
      ...updates,
      ...buildChecklistContextRevisionUpdate(job, updates),
    });
  });

  const snapshot = await getDoc(reference);
  return jobFromSnapshot(snapshot);
}

export async function startAssignedJob(jobId) {
  const reference = jobDocument(jobId);

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);

    if (!snapshot.exists()) {
      const error = new Error("Job not found.");
      error.code = "job-not-found";
      throw error;
    }

    const job = snapshot.data();

    if (isAssignmentAwareJob(job)) {
      const error = new Error("Team Job execution is not available in this slice.");
      error.code = "assignment-aware-execution-deferred";
      error.job = jobFromSnapshot(snapshot);
      throw error;
    }

    if (job.operationalStatus !== "ASSIGNED") {
      const error = new Error("This job cannot be started from its current status.");
      error.code = "invalid-job-transition";
      error.job = jobFromSnapshot(snapshot);
      throw error;
    }

    const updates = {
      operationalStatus: "IN_PROGRESS",
    };

    if (!job.startedAt) {
      updates.startedAt = serverTimestamp();
    }

    transaction.update(reference, {
      ...updates,
      ...buildChecklistContextRevisionUpdate(job, updates),
    });
  });

  const snapshot = await getDoc(reference);
  return jobFromSnapshot(snapshot);
}

export async function createJob({
  propertyId,
  propertyName,
  clientId,
  clientName,
  scheduledDate,
  scheduledStart,
  clientPrice,
  cleanerPayout,
  billing,
  pay,
  notes,
  guestName,
  serviceType,
  requiredCleanerCount,
}) {
  const organizationId = currentOrganizationId();
  const job = buildCurrentJobCreateData({
    organizationId,
    propertyId,
    propertyName,
    clientId,
    clientName,
    scheduledDate,
    scheduledStart,
    clientPrice,
    cleanerPayout,
    billing,
    pay,
    notes,
    guestName,
    serviceType,
    ...(requiredCleanerCount === undefined ? {} : { requiredCleanerCount }),
  });
  const jobDocument = await addDoc(
    jobsCollection(),
    {
      ...job,
      createdAt: serverTimestamp(),
    },
  );

  return normalizeJobRecord(job, jobDocument.id);
}

// Update only pricing keys: the billing map may also contain fees or hours.
function priceUpdates(job, snapshot, resolved) {
  if (jobPricesLocked(job)) throw new Error("Recorded Job prices are read-only.");
  const changes = {};
  // An explicit price edit may clear a field. An absent rate on retyping a Job
  // leaves that side of its existing agreement, including recorded hours, intact.
  if (!resolved || resolved.client.state === "ready") {
    changes.clientPrice = snapshot.clientPrice ?? deleteField();
    if (snapshot.billing) {
      changes["billing.mode"] = snapshot.billing.mode;
      changes["billing.hourlyRateCents"] = snapshot.billing.hourlyRateCents;
    } else if (job.billing?.mode && job.billing.mode !== "FIXED") {
      changes["billing.mode"] = "FIXED";
      changes["billing.hourlyRateCents"] = deleteField();
    }
    if (job.billing?.hours && (resolved || !snapshot.billing)) changes["billing.hours"] = deleteField();
  }
  if (!resolved || resolved.cleaner.state === "ready") {
    changes.cleanerPayout = snapshot.cleanerPayout ?? deleteField();
    if (snapshot.pay) changes.pay = snapshot.pay;
    else if (job.pay) changes.pay = deleteField();
  }
  return changes;
}

export async function updateJobPrices(jobId, { clientPrice, cleanerPayout, billing, pay }) {
  const normalizedClientPrice = optionalJobPrice(clientPrice);
  const normalizedCleanerPayout = optionalJobPrice(cleanerPayout);
  if (normalizedClientPrice === null || normalizedCleanerPayout === null) {
    throw new Error("Job prices must be non-negative numbers.");
  }
  const pricing = jobPriceSnapshot({ clientPrice: normalizedClientPrice, cleanerPayout: normalizedCleanerPayout, billing, pay });
  const reference = jobDocument(jobId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error("Job not found.");
    transaction.update(reference, priceUpdates(snapshot.data(), pricing));
  });
  return jobFromSnapshot(await getDoc(reference));
}

export async function updateJobDetails(jobId, details) {
  const organizationId = currentOrganizationId();
  const { guestName, notes, ...updates } = buildJobDetailsUpdate(details);
  const reference = jobDocument(jobId);

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error("Job not found.");
    const job = snapshot.data();
    if (!canEditJobDetails(job)) {
      const error = new Error("Completed or archived Job details are read-only.");
      error.code = "job-details-edit-not-allowed";
      throw error;
    }
    let prices = {};
    if (updates.serviceType && updates.serviceType !== normalizeServiceType(job.serviceType)) {
      const property = await transaction.get(doc(db, "organizations", organizationId, "properties", job.propertyId));
      if (!property.exists()) throw new Error("Property not found.");
      const pricing = resolveJobPricing({ serviceType: updates.serviceType }, {
        property: property.data(), cleanerCount: cleanerCountForJob(job),
      });
      prices = priceUpdates(job, snapshotFromResolvedPricing(pricing), pricing);
    }
    transaction.update(reference, {
      ...updates,
      ...prices,
      guestName: guestName ?? deleteField(),
      notes: notes ?? deleteField(),
    });
  });

  return jobFromSnapshot(await getDoc(reference));
}

export async function updateJobDataProvenance(jobId, dataProvenance, actorUid) {
  await updateDoc(
    jobDocument(jobId),
    buildDataProvenanceUpdate(dataProvenance, actorUid, serverTimestamp()),
  );

  return { id: jobId, dataProvenance };
}

export async function archiveJob(jobId, actorUid, archiveReason) {
  const reason = buildJobArchiveReason(archiveReason);
  const reference = jobDocument(jobId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error("Job not found.");
    const job = snapshot.data();
    const updates = { ...buildArchiveUpdate(actorUid, serverTimestamp()), ...reason };
    transaction.update(reference, {
      ...updates,
      ...buildChecklistContextRevisionUpdate(job, updates),
    });
  });
  return { id: jobId, archivedAt: true, archivedBy: actorUid, ...reason };
}

export async function restoreJob(jobId, actorUid) {
  const reference = jobDocument(jobId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error("Job not found.");
    const job = snapshot.data();
    const updates = buildRestoreUpdate(actorUid, serverTimestamp());
    transaction.update(reference, {
      ...updates,
      ...buildChecklistContextRevisionUpdate(job, updates),
    });
  });
  return { id: jobId, archivedAt: null };
}
