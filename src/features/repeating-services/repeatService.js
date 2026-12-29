import { collection, deleteField, doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { collection as serverCollection, getDocs, limit, orderBy, query, where } from "firebase/firestore/lite";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../../services/firebase/client.js";
import { managerOrganizationId as organizationId } from "../../services/firebase/config.js";
import { serverFirestore, withReadDeadline } from "../../services/firebase/serverReads.js";
import { buildArchiveUpdate, isArchived } from "../../lib/archiveState.js";
import { readCurrentAndUpcomingAvailability } from "../availability/managerAvailabilityService.js";
import { buildChecklistContextRevisionUpdate } from "../jobs/checklistContextRevision.js";
import { buildJobArchiveReason, jobArchiveNotifiesCleaner } from "../jobs/jobArchiveReason.js";
import { buildCurrentJobCreateData, getAssignedCleanerIds, normalizeJobRecord } from "../jobs/jobCompatibility.js";
import { maxRepeatServices } from "./repeatDates.js";

/**
 * Services that repeat are normal, independent services. `repeat` on each one says which repetition it belongs to
 * and the rule; the last one created also holds `endsOn`, so the manager is reminded before the dates run out.
 */

const assignCleanerToRepeatCall = httpsCallable(functions, "assignCleanerToRepeat");
const jobPath = ["organizations", organizationId, "jobs"];
const readLimit = 200;

function jobReference(jobId) {
  return doc(db, ...jobPath, jobId);
}

/** Another screen, or another person, changed one of these services first. Nothing was written. */
function repeatChanged() {
  return Object.assign(new Error("The repetition changed on another screen."), { code: "repeat-changed" });
}

function assertCount(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > maxRepeatServices) {
    throw new RangeError(`A repetition writes between 1 and ${maxRepeatServices} services at a time.`);
  }
}

function readAll(transaction, ids) {
  return Promise.all(ids.map((id) => transaction.get(jobReference(id))));
}

/**
 * Creates every service in one transaction: all of them, or none. The first new one names the repetition, unless
 * `start` is a service that already exists or `end` says which repetition continues and which services end it.
 * The guest's name goes only on the first one, because the next stays have other guests.
 */
export async function createRepeatedJobs(input, { rule, dates, start = null, end = null }) {
  assertCount(dates);
  const references = dates.map(() => doc(collection(db, ...jobPath)));
  const seriesId = end?.seriesId ?? start?.id ?? references[0].id;
  const endsOn = dates.at(-1);
  const { guestName, ...everyService } = input;
  const jobs = dates.map((scheduledDate, index) => ({
    ...buildCurrentJobCreateData({ ...everyService, organizationId, scheduledDate, ...(index === 0 && { guestName }) }),
    repeat: { ...rule, seriesId, ...(scheduledDate === endsOn && { endsOn }) },
  }));

  await runTransaction(db, async (transaction) => {
    const [first] = start ? await readAll(transaction, [start.id]) : [];
    const ends = end ? await readAll(transaction, end.ids) : [];
    if (first && (!first.exists() || isArchived(first.data()) || first.data().repeat)) throw repeatChanged();
    if (ends.some((snapshot) => !snapshot.exists() || snapshot.data().repeat?.seriesId !== seriesId
      || !snapshot.data().repeat.endsOn)) throw repeatChanged();

    if (start) transaction.update(jobReference(start.id), { repeat: { ...rule, seriesId } });
    for (const { id } of ends) transaction.update(jobReference(id), { "repeat.endsOn": deleteField() });
    jobs.forEach((job, index) => transaction.set(references[index], { ...job, createdAt: serverTimestamp() }));
  });
  return jobs.map((job, index) => normalizeJobRecord(job, references[index].id));
}

function clearEnds(transaction, ends, seriesId) {
  for (const end of ends) {
    if (end.exists() && end.data().repeat?.seriesId === seriesId && end.data().repeat.endsOn) {
      transaction.update(jobReference(end.id), { "repeat.endsOn": deleteField() });
    }
  }
}

/** Each cleaner hears once: her first service carries how many there are, and the others stay silent. */
function noticeGroups(services) {
  const groupId = doc(collection(db, ...jobPath)).id;
  const totals = new Map();
  const cleanersOf = ({ job }) => (jobArchiveNotifiesCleaner(job) ? getAssignedCleanerIds(job) : []);
  for (const service of services) for (const id of cleanersOf(service)) totals.set(id, (totals.get(id) ?? 0) + 1);
  const told = new Set();
  return new Map(services.filter((service) => cleanersOf(service).length).map((service) => [service.id, {
    id: groupId,
    counts: Object.fromEntries(cleanersOf(service).map((id) => {
      const count = told.has(id) ? 0 : totals.get(id);
      told.add(id);
      return [id, count];
    })),
  }]));
}

/** Deletes the chosen services together, with the reason, and closes the repetition: all of it, or nothing. */
export async function archiveRepeatedJobs(jobIds, { seriesId, endIds = [], actorUid, archiveReason }) {
  assertCount(jobIds);
  const reason = buildJobArchiveReason(archiveReason);
  const otherEndIds = endIds.filter((id) => !jobIds.includes(id));

  await runTransaction(db, async (transaction) => {
    const [snapshots, ends] = await Promise.all([readAll(transaction, jobIds), readAll(transaction, otherEndIds)]);
    const services = snapshots.map((snapshot) => ({ id: snapshot.id, job: snapshot.exists() ? snapshot.data() : null }))
      .sort((first, second) => String(first.job?.scheduledDate).localeCompare(String(second.job?.scheduledDate)));
    if (services.some(({ job }) => !job || job.repeat?.seriesId !== seriesId || isArchived(job)
      || !["UNASSIGNED", "OFFERED", "ASSIGNED"].includes(job.operationalStatus))) throw repeatChanged();

    const groups = noticeGroups(services);
    for (const { id, job } of services) {
      const archive = { ...buildArchiveUpdate(actorUid, serverTimestamp()), ...reason };
      transaction.update(jobReference(id), {
        ...archive,
        ...buildChecklistContextRevisionUpdate(job, archive),
        ...(groups.has(id) && { noticeGroup: groups.get(id) }),
        ...(job.repeat.endsOn && { "repeat.endsOn": deleteField() }),
      });
    }
    clearEnds(transaction, ends, seriesId);
  });
}

/** Closes the repetition and leaves its services as they are: the manager is not reminded to create more. */
export function endRepeat({ seriesId, endIds }) {
  return runTransaction(db, async (transaction) => clearEnds(transaction, await readAll(transaction, endIds), seriesId));
}

/** One cleaner on exactly these services, all or none. The server checks each one again and sends her a single notice. */
export async function assignCleanerToRepeat(cleanerId, jobIds) {
  try {
    return (await assignCleanerToRepeatCall({ cleanerId, jobIds })).data.jobIds;
  } catch (error) {
    throw ["repeat-changed", "assignment-mismatch"].includes(error?.details?.reason) ? repeatChanged() : error;
  }
}

function serverJobs(...constraints) {
  return withReadDeadline(getDocs(query(serverCollection(serverFirestore(), ...jobPath), ...constraints)));
}

/** The newest-first index already exists. One more than the limit says whether the house has more. */
async function jobsFrom(filter, from) {
  const { docs } = await serverJobs(filter, where("scheduledDate", ">=", from), orderBy("scheduledDate", "desc"), limit(readLimit + 1));
  return {
    jobs: docs.slice(0, readLimit).map((snapshot) => normalizeJobRecord(snapshot.data(), snapshot.id)).reverse(),
    isPartial: docs.length > readLimit,
  };
}

/** Every service of one house from a day on, the deleted ones too: a repetition can end on one. */
export function getPropertyJobsFrom(propertyId, from) {
  return jobsFrom(where("propertyId", "==", propertyId), from);
}

/** What one cleaner already has from a day on: her days off, among everyone's, and her services. */
export async function getCleanerDaysFrom(cleanerId, from) {
  const [blocks, { jobs, isPartial }] = await Promise.all([
    readCurrentAndUpcomingAvailability(from), jobsFrom(where("assignedCleanerIds", "array-contains", cleanerId), from),
  ]);
  return { blocks, jobs: jobs.filter((job) => !isArchived(job)), isPartial };
}

/** The last service of each repetition that ends in this period. */
export async function getEndingRepeats({ start, end }) {
  const { docs } = await serverJobs(where("repeat.endsOn", ">=", start), where("repeat.endsOn", "<=", end));
  return docs.map((snapshot) => normalizeJobRecord(snapshot.data(), snapshot.id));
}
