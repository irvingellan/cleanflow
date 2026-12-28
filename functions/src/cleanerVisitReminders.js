import { FieldValue } from "firebase-admin/firestore";
import { rosterCleanerIds } from "./cleanerAgenda.js";
import { processCleanerNotification } from "./cleanerPushDelivery.js";
import { cleanerInbox, cleanerInboxTypes, inboxEventId, inboxEventRecord } from "./notificationInboxEvents.js";

const jobsPerReminder = 20;

/** The day's services still waiting to start, by cleaner. */
export function groupVisitJobs(jobs, targetDate) {
  const groups = new Map();
  for (const job of jobs) {
    if (job.startedAt || job.operationalStatus !== "ASSIGNED" || job.scheduledDate !== targetDate) continue;
    for (const cleanerId of rosterCleanerIds(job)) {
      if (!groups.has(cleanerId)) groups.set(cleanerId, []);
      const ids = groups.get(cleanerId);
      if (ids.length < jobsPerReminder) ids.push(job.id);
    }
  }
  return groups;
}

/**
 * One reminder for each cleaner and day, however many services she has. Null when nobody was
 * waiting for one: no service, notifications off, or an earlier run already took care of it.
 */
export async function runVisitReminders({ jobs, targetDate, organizationId, mode, create, deliver, record, logger }) {
  if (mode === "disabled") return null;
  const reminded = new Set();
  let reached = 0;
  const missed = [];
  for (const [cleanerId, jobIds] of groupVisitJobs(jobs, targetDate)) {
    const eventId = inboxEventId("cleaner-visit-tomorrow", organizationId, cleanerId, targetDate);
    let accepted = false;
    try {
      if (!await create(inboxEventRecord({
        eventId, organizationId, cleanerId, type: cleanerInboxTypes.visit, targetDate, jobIds,
      }))) continue;
      accepted = (await deliver(cleanerId, eventId)).acceptedByFcmDevices > 0;
    } catch {
      logger?.warn("Visit reminder could not be sent to one cleaner.");
    }
    for (const jobId of jobIds) reminded.add(jobId);
    if (!accepted) {
      missed.push(cleanerId);
      continue;
    }
    reached += 1;
    try {
      await record(cleanerId, jobIds);
    } catch {
      logger?.warn("Visit reminder was sent but not recorded on the Jobs.");
    }
  }
  return reached || missed.length ? { jobCount: reminded.size, reached, missed } : null;
}

export async function deliverVisitReminders({ database, organization, mode, targetDate, sendFcm, logger }) {
  if (mode === "disabled") return null;
  const organizationId = organization.id;
  const jobs = organization.collection("jobs");
  const snapshot = await jobs.where("scheduledDate", "==", targetDate).get();
  return runVisitReminders({
    jobs: snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id })), targetDate, organizationId, mode, logger,
    create: (event) => database.runTransaction(async (transaction) => {
      const reference = cleanerInbox(organization, event.cleanerId).doc(event.eventId);
      if ((await transaction.get(reference)).exists) return false;
      transaction.create(reference, event);
      return true;
    }),
    deliver: (cleanerId, eventId) => processCleanerNotification({
      database, organizationId, cleanerId, eventId, sendFcm, logger, mode,
    }),
    record: (cleanerId, ids) => database.runTransaction(async (transaction) => {
      const snapshots = await transaction.getAll(...ids.map((id) => jobs.doc(id)));
      for (const doc of snapshots) {
        const job = doc.data();
        // The service may have moved, started or changed hands since the push left.
        if (!job || (job.organizationId != null && job.organizationId !== organizationId)
          || !groupVisitJobs([{ ...job, id: doc.id }], targetDate).has(cleanerId)) continue;
        transaction.update(doc.ref, {
          cleanerReminders: {
            ...job.cleanerReminders,
            [cleanerId]: { sentAt: FieldValue.serverTimestamp(), byUid: null, automatic: true, scheduleRevision: job.scheduleRevision ?? 0 },
          },
        });
      }
    }),
  });
}
