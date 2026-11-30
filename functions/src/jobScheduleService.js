import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { checklistWorkStarted } from "./checklistWork.js";
import { hasMission2JobState, requireMission2Writes } from "./mission2WriteControl.js";
import {
  automaticOfferBatch, checklistContextRevision, FIRST_ACCEPT_WINS, isAutomaticOfferJob, isCanonicalRoster,
} from "./firstAcceptWins.js";
import { currentManualReplacementOffer, isManualReplacementOfferId } from "./managerManualReplacementOfferService.js";
import { jobScheduleRevision, readScheduleRoster } from "./rescheduleConfirmations.js";
import { isValidScheduledDate } from "./unavailabilityPeriod.js";

export { isValidScheduledDate };

const reschedulableStatuses = new Set(["UNASSIGNED", "OFFERED", "ASSIGNED"]);
const timePattern = /^(\d{2}):(\d{2})$/;

export function normalizeRescheduleInput({ jobId, scheduledDate, scheduledStart }) {
  if (typeof jobId !== "string" || !jobId.trim() || jobId.length > 256 || jobId.includes("/")) {
    throw new HttpsError("invalid-argument", "Job is invalid.");
  }
  if (!isValidScheduledDate(scheduledDate)) {
    throw new HttpsError("invalid-argument", "Enter a valid scheduled date.", { reason: "invalid-date" });
  }
  if (typeof scheduledStart !== "string") {
    throw new HttpsError("invalid-argument", "Enter a valid scheduled time or leave it blank.", { reason: "invalid-time" });
  }
  const time = scheduledStart.trim();
  if (time && (!timePattern.test(time) || Number(time.slice(0, 2)) > 23 || Number(time.slice(3, 5)) > 59)) {
    throw new HttpsError("invalid-argument", "Enter a valid scheduled time or leave it blank.", { reason: "invalid-time" });
  }
  return { jobId: jobId.trim(), scheduledDate, scheduledStart: time };
}

function precondition(message, reason) {
  return new HttpsError("failed-precondition", message, { reason });
}

/**
 * Records a manager schedule change and updates the operational Job atomically.
 * The initial Checklist Run freezes its schedule snapshot, so any existing Run
 * locks the Job schedule rather than allowing history to become inconsistent.
 */
export async function rescheduleJobForManager(database, {
  organizationId,
  jobId,
  scheduledDate,
  scheduledStart,
  expectedScheduleRevision,
  actorUid,
  now = () => new Date(),
}) {
  if (expectedScheduleRevision !== undefined
    && (!Number.isSafeInteger(expectedScheduleRevision) || expectedScheduleRevision < 0)) {
    throw new HttpsError("invalid-argument", "Schedule revision is invalid.");
  }
  const normalized = normalizeRescheduleInput({ jobId, scheduledDate, scheduledStart });
  if (typeof organizationId !== "string" || !organizationId || typeof actorUid !== "string" || !actorUid) {
    throw new HttpsError("unauthenticated", "An authenticated manager is required.");
  }

  const jobReference = database.doc(`organizations/${organizationId}/jobs/${normalized.jobId}`);
  const runReference = jobReference.collection("checklistRuns").doc("initial");

  return database.runTransaction(async (transaction) => {
    const [jobSnapshot, runSnapshot] = await Promise.all([
      transaction.get(jobReference),
      transaction.get(runReference),
    ]);
    if (!jobSnapshot.exists) throw new HttpsError("not-found", "Job not found.");

    const job = jobSnapshot.data();
    if (job.organizationId != null && job.organizationId !== organizationId) throw new HttpsError("not-found", "Job not found.");
    if (job.archivedAt) throw precondition("Archived services cannot be rescheduled.", "archived");
    if (!reschedulableStatuses.has(job.operationalStatus) || job.startedAt != null) {
      throw precondition("Schedule can only be changed before work starts.", "status");
    }
    // A blank checklist (for example, created for a reminder) follows the new
    // date below. Saved work keeps its original service context.
    if (runSnapshot.exists && await checklistWorkStarted(transaction, runReference, runSnapshot.data())) {
      throw precondition("The schedule is locked because checklist work has started.", "checklist-run-exists");
    }

    const scheduleRevision = jobScheduleRevision(job);
    const contextRevision = checklistContextRevision(job);
    if (scheduleRevision === null || contextRevision === null
      || scheduleRevision >= Number.MAX_SAFE_INTEGER
      || contextRevision >= Number.MAX_SAFE_INTEGER) {
      throw precondition("The Job schedule revision is invalid and needs manager review.", "invalid-revision");
    }

    const currentStart = typeof job.scheduledStart === "string" ? job.scheduledStart : "";
    if (job.scheduledDate === normalized.scheduledDate && currentStart === normalized.scheduledStart) {
      return {
        jobId: normalized.jobId,
        changed: false,
        scheduledDate: normalized.scheduledDate,
        scheduledStart: normalized.scheduledStart || null,
        scheduleRevision,
        checklistContextRevision: contextRevision,
        ...(job.scheduleConfirmation?.revision === scheduleRevision ? { scheduleConfirmation: job.scheduleConfirmation } : {}),
      };
    }

    if (expectedScheduleRevision !== undefined && expectedScheduleRevision !== scheduleRevision) {
      throw precondition("The schedule changed. Reload the service before rescheduling.", "stale-schedule");
    }
    const nextScheduleRevision = scheduleRevision + 1;
    const historyReference = jobReference.collection("scheduleHistory").doc(String(nextScheduleRevision));
    const replacementId = job.manualReplacementOffer?.offerId;
    const [existingHistory, roster, replacement] = await Promise.all([
      transaction.get(historyReference),
      readScheduleRoster(transaction, jobReference, job, organizationId),
      isManualReplacementOfferId(replacementId)
        ? transaction.get(jobReference.collection("offers").doc(replacementId)) : null,
    ]);
    if (existingHistory.exists) {
      throw precondition("Schedule history is inconsistent and was not changed.", "history-conflict");
    }

    const scheduleConfirmation = roster?.length ? {
      revision: nextScheduleRevision,
      byCleaner: Object.fromEntries(roster.map(([cleanerId, { assignmentId }]) => [
        cleanerId, { state: "PENDING", assignmentId },
      ])),
    } : null;
    const batch = isAutomaticOfferJob(job) ? automaticOfferBatch(job) : null;
    // Only already-valid open batches follow an explicit reschedule.
    const keepOpenBatch = batch && !job.offerDistributionClosedAt && !job.firstAcceptClaim
      && job.schemaVersion === 2 && job.organizationId === organizationId
      && (job.assignedCleanerId == null || job.assignedCleanerId === "")
      && ["OFFERED", "ASSIGNED"].includes(job.operationalStatus)
      && isCanonicalRoster(job) && job.assignedCleanerIds.length < batch.capacity
      && roster?.every(([, assignment]) => assignment.assignmentMethod === FIRST_ACCEPT_WINS)
      && batch.currentContextRevision === contextRevision;
    const priorOffer = replacement?.data();
    const carryReplacement = priorOffer?.status === "PENDING" && priorOffer.jobId === normalized.jobId
      && currentManualReplacementOffer(job, priorOffer, replacementId, now())
      ? { ...job.manualReplacementOffer, scheduleRevision: nextScheduleRevision }
      : FieldValue.delete();

    if (job.operationalStatus === "ASSIGNED" || hasMission2JobState(job)) {
      await requireMission2Writes(transaction, database);
    }
    transaction.create(historyReference, {
      scheduleRevision: nextScheduleRevision,
      previousScheduledDate: typeof job.scheduledDate === "string" ? job.scheduledDate : null,
      previousScheduledStart: typeof job.scheduledStart === "string" && job.scheduledStart
        ? job.scheduledStart
        : null,
      newScheduledDate: normalized.scheduledDate,
      newScheduledStart: normalized.scheduledStart || null,
      actorUid,
      changedAt: FieldValue.serverTimestamp(),
    });
    transaction.update(jobReference, {
      scheduledDate: normalized.scheduledDate,
      scheduledStart: normalized.scheduledStart || FieldValue.delete(),
      scheduleRevision: nextScheduleRevision,
      checklistContextRevision: contextRevision + 1,
      ...(scheduleConfirmation ? { scheduleConfirmation } : Object.hasOwn(job, "scheduleConfirmation")
        ? { scheduleConfirmation: FieldValue.delete() } : {}),
      ...(keepOpenBatch ? { automaticOfferBatch: { ...batch, currentContextRevision: contextRevision + 1 } } : {}),
      ...(Object.hasOwn(job, "manualReplacementOffer") ? { manualReplacementOffer: carryReplacement } : {}),
    });

    if (runSnapshot.exists) {
      // Only the copied date moves. An issued link is already stale, because it
      // is bound to the previous checklist context revision.
      transaction.update(runReference, {
        "jobSnapshot.scheduledDate": normalized.scheduledDate,
        "jobSnapshot.scheduledStart": normalized.scheduledStart || null,
      });
    }

    return {
      jobId: normalized.jobId,
      changed: true,
      scheduledDate: normalized.scheduledDate,
      scheduledStart: normalized.scheduledStart || null,
      scheduleRevision: nextScheduleRevision,
      checklistContextRevision: contextRevision + 1,
      ...(scheduleConfirmation ? { scheduleConfirmation } : {}),
    };
  });
}
