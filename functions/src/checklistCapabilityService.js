import { isDeepStrictEqual } from "node:util";
import { createManagerInboxItem, managerInboxTypes } from "./notificationInboxEvents.js";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import {
  checklistReviewNotificationCollection,
  checklistReviewNotificationEventId,
  checklistReviewNotificationType,
} from "./checklistReviewNotifications.js";
import { projectChecklistRunForCleaner } from "./checklistRunDefinition.js";
import { loadChecklistRunSnapshot } from "./checklistRunService.js";
import { checklistWorkStarted } from "./checklistWork.js";
import { recordWorkActivity, workActivityReference, workActivitySources } from "./workActivity.js";
import {
  applyChecklistDraftMutation,
  checklistDraftReviewRequirements,
  checklistDraftMutationHash,
  checklistReadyForReviewRequestHash,
  normalizeChecklistReadyForReviewRequest,
  normalizeChecklistDraftMutation,
  projectChecklistDraftForRead,
} from "./checklistDraftService.js";
import {
  isPilotChecklistPhotoRequirement,
  pilotChecklistPhotoRequirementId,
} from "./checklistEvidenceDefinition.js";

export const initialChecklistCapabilityId = "active";
export const checklistCapabilityLifetimeMilliseconds = 7 * 24 * 60 * 60 * 1000;

export function validChecklistCleanerId(cleanerId) {
  return typeof cleanerId === "string"
    && cleanerId.length > 0
    && cleanerId.length <= 256
    && !cleanerId.includes("/");
}

function currentRevision(job) {
  return Number.isInteger(job?.checklistContextRevision) && job.checklistContextRevision >= 0
    ? job.checklistContextRevision
    : 0;
}

function assignedCleanerIds(job) {
  const ids = Array.isArray(job?.assignedCleanerIds)
    ? job.assignedCleanerIds
    : [job?.assignedCleanerId];
  return new Set(ids.filter(validChecklistCleanerId));
}

export function checklistCapabilityState(capability, job, run, now = new Date()) {
  if (!capability) return "NONE";
  if (capability.status === "REVOKED") return "REVOKED";
  if (capability.status !== "ACTIVE") return "UNAVAILABLE";
  if (!capability.expiresAt?.toMillis || capability.expiresAt.toMillis() <= now.getTime()) return "EXPIRED";
  // A valid capability remains read-only after handoff so a lost response can
  // be recovered by reopening the same link. Mutations still require DRAFT.
  if (!job || job.archivedAt || !["DRAFT", "READY_FOR_REVIEW"].includes(run?.status)) return "STALE";
  if (capability.contextRevision !== currentRevision(job)) return "STALE";
  if (!assignedCleanerIds(job).has(capability.cleanerId)) return "STALE";
  if (!["ASSIGNED", "IN_PROGRESS"].includes(job.operationalStatus)) return "STALE";
  return "ACTIVE";
}

function capabilityReference(database, organizationId, jobId, runId) {
  return database.doc(
    `organizations/${organizationId}/jobs/${jobId}/checklistRuns/${runId}/checklistCapabilities/${initialChecklistCapabilityId}`,
  );
}

function runReference(database, organizationId, jobId, runId) {
  return database.doc(`organizations/${organizationId}/jobs/${jobId}/checklistRuns/${runId}`);
}

function jobReference(database, organizationId, jobId) {
  return database.doc(`organizations/${organizationId}/jobs/${jobId}`);
}

function draftReference(database, organizationId, jobId, runId) {
  return runReference(database, organizationId, jobId, runId).collection("drafts").doc("current");
}

function mutationReference(database, organizationId, jobId, runId, mutationId) {
  return runReference(database, organizationId, jobId, runId).collection("draftMutations").doc(mutationId);
}

/** Manager summaries intentionally never include the bearer token or its hash. */
export function projectChecklistCapabilityForManager(capability, job, run, now = new Date()) {
  if (!capability) return { state: "NONE" };
  return {
    state: checklistCapabilityState(capability, job, run, now),
    cleanerId: validChecklistCleanerId(capability.cleanerId) ? capability.cleanerId : null,
    expiresAt: capability.expiresAt?.toDate?.()?.toISOString() || null,
    issuedAt: capability.issuedAt?.toDate?.()?.toISOString() || null,
  };
}

function assertEligible(job, run, cleanerId) {
  if (!job) throw new HttpsError("not-found", "Job not found.");
  if (!run || run.status !== "DRAFT") {
    throw new HttpsError("failed-precondition", "A Draft Checklist Run is required.");
  }
  if (job.archivedAt || !["ASSIGNED", "IN_PROGRESS"].includes(job.operationalStatus)) {
    throw new HttpsError("failed-precondition", "Job is not eligible for a cleaner checklist link.");
  }
  if (!assignedCleanerIds(job).has(cleanerId)) {
    throw new HttpsError("failed-precondition", "Cleaner is not assigned to this Job.");
  }
}

/** Both authenticated Hub and manager issuance rotate the same capability. */
export function buildChecklistCapability({ organizationId, jobId, runId, cleanerId, actorUid, tokenHash, job, run, previous, now }) {
  assertEligible(job, run, cleanerId);
  return {
    organizationId, jobId, runId, cleanerId, tokenHash,
    contextRevision: currentRevision(job),
    status: "ACTIVE",
    rotation: (Number.isInteger(previous?.rotation) ? previous.rotation : 0) + 1,
    issuedByUid: actorUid,
    issuedAt: FieldValue.serverTimestamp(),
    expiresAt: Timestamp.fromMillis(now.getTime() + checklistCapabilityLifetimeMilliseconds),
  };
}

export async function issueChecklistCapabilityForManager(database, {
  organizationId,
  jobId,
  runId,
  cleanerId,
  actorUid,
  token,
  tokenHash,
  now = new Date(),
  beforeIssue,
}) {
  if (!validChecklistCleanerId(cleanerId) || typeof tokenHash !== "string" || !tokenHash) {
    throw new HttpsError("invalid-argument", "Checklist capability request is invalid.");
  }
  const jobRef = jobReference(database, organizationId, jobId);
  const runRef = runReference(database, organizationId, jobId, runId);
  const capabilityRef = capabilityReference(database, organizationId, jobId, runId);

  const checklistRefresh = await database.runTransaction(async (transaction) => {
    const [jobSnapshot, runSnapshot, capabilitySnapshot] = await Promise.all([
      transaction.get(jobRef), transaction.get(runRef), transaction.get(capabilityRef),
    ]);
    const job = jobSnapshot.exists ? jobSnapshot.data() : null;
    const run = runSnapshot.exists ? runSnapshot.data() : null;
    if ((job?.organizationId != null && job.organizationId !== organizationId)
      || (run?.organizationId != null && run.organizationId !== organizationId)
      || (run?.jobId != null && run.jobId !== jobId)) {
      throw new HttpsError("permission-denied", "Checklist Run is outside the Job context.");
    }
    const previous = capabilitySnapshot.data();
    const capability = buildChecklistCapability({
      organizationId, jobId, runId, cleanerId, actorUid, tokenHash, job, run, previous, now,
    });
    // For refreshing, any persisted draft counts as started: a cleaner with an open
    // page holds that draft, and a new snapshot would reject her next save.
    const started = await checklistWorkStarted(transaction, runRef, run)
      || (await transaction.get(runRef.collection("drafts").doc("current"))).exists;
    // Refreshing is best effort: a Job whose Property is gone or that can no
    // longer start a checklist keeps its current snapshot, and the link is still issued.
    // The first link uses the snapshot frozen when the Run was created.
    const snapshot = started || !run || !capabilitySnapshot.exists ? null
      : await loadChecklistRunSnapshot(transaction, database, { organizationId, job }).catch((error) => {
        if (error instanceof HttpsError && error.code === "failed-precondition") return null;
        throw error;
      });
    const changed = snapshot && Object.entries(snapshot).some(([key, value]) => !isDeepStrictEqual(run[key], value));

    await beforeIssue?.({ transaction, job, run, capability: previous, expiresAt: capability.expiresAt });
    if (changed) transaction.update(runRef, snapshot);
    transaction.set(capabilityRef, capability);
    return started ? "work-started" : changed ? "refreshed" : null;
  });

  return { token, checklistRefresh, capability: await getChecklistCapabilityForManager(database, { organizationId, jobId, runId }) };
}

export async function getChecklistCapabilityForManager(database, { organizationId, jobId, runId }) {
  const [jobSnapshot, runSnapshot, capabilitySnapshot] = await Promise.all([
    jobReference(database, organizationId, jobId).get(),
    runReference(database, organizationId, jobId, runId).get(),
    capabilityReference(database, organizationId, jobId, runId).get(),
  ]);
  if (!jobSnapshot.exists) throw new HttpsError("not-found", "Job not found.");
  return projectChecklistCapabilityForManager(
    capabilitySnapshot.exists ? capabilitySnapshot.data() : null,
    jobSnapshot.data(),
    runSnapshot.exists ? runSnapshot.data() : null,
  );
}

export async function revokeChecklistCapabilityForManager(database, { organizationId, jobId, runId, actorUid }) {
  const capabilityRef = capabilityReference(database, organizationId, jobId, runId);
  await database.runTransaction(async (transaction) => {
    const capabilitySnapshot = await transaction.get(capabilityRef);
    if (!capabilitySnapshot.exists) return;
    transaction.update(capabilityRef, {
      status: "REVOKED",
      revokedAt: FieldValue.serverTimestamp(),
      revokedByUid: actorUid,
    });
  });
  return getChecklistCapabilityForManager(database, { organizationId, jobId, runId });
}

// A bearer link belongs to the organization its capability lives in. Only the
// path shape is validated here; no organization is assumed.
function capabilityDocumentFromPath(document) {
  const path = document.path.split("/");
  if (
    path.length !== 8 || path[0] !== "organizations" || !path[1]
    || path[2] !== "jobs" || path[4] !== "checklistRuns" || path[6] !== "checklistCapabilities"
    || path[7] !== initialChecklistCapabilityId
  ) return null;
  return { organizationId: path[1], jobId: path[3], runId: path[5] };
}

/** A capability that stores its organization must store the one of its own path. */
function storedOrganizationMatches(capability, organizationId) {
  return capability.organizationId == null || capability.organizationId === organizationId;
}

export async function loadPublicChecklistCapability(database, { tokenHash, now = new Date() }) {
  const resolutionStartedAt = Date.now();
  const matches = await database.collectionGroup("checklistCapabilities")
    .where("tokenHash", "==", tokenHash).limit(2).get();
  if (matches.size !== 1) {
    return {
      state: "not-found",
      diagnostics: {
        capabilityResolutionMs: Date.now() - resolutionStartedAt,
        capabilityResult: "not-found",
        draftLoadMs: null,
        draftResult: "not-started",
      },
    };
  }
  const capabilityRef = matches.docs[0].ref;
  const location = capabilityDocumentFromPath(capabilityRef);
  if (!location) {
    return {
      state: "not-found",
      diagnostics: {
        capabilityResolutionMs: Date.now() - resolutionStartedAt,
        capabilityResult: "not-found",
        draftLoadMs: null,
        draftResult: "not-started",
      },
    };
  }
  const { organizationId } = location;

  let draftLoadMs = null;
  const jobRef = jobReference(database, organizationId, location.jobId);
  const result = await database.runTransaction(async (transaction) => {
    const draftRef = draftReference(database, organizationId, location.jobId, location.runId);
    const draftStartedAt = Date.now();
    const draftPromise = transaction.get(draftRef).then((snapshot) => {
      draftLoadMs = Date.now() - draftStartedAt;
      return snapshot;
    });
    const [capabilitySnapshot, jobSnapshot, runSnapshot, draftSnapshot] = await Promise.all([
      transaction.get(capabilityRef),
      transaction.get(jobRef),
      transaction.get(runReference(database, organizationId, location.jobId, location.runId)),
      draftPromise,
    ]);
    if (!capabilitySnapshot.exists || !jobSnapshot.exists || !runSnapshot.exists) return { state: "not-found" };
    const capability = capabilitySnapshot.data();
    if (capability.tokenHash !== tokenHash || !storedOrganizationMatches(capability, organizationId)) return { state: "not-found" };
    const job = jobSnapshot.data();
    const state = checklistCapabilityState(capability, job, runSnapshot.data(), now);
    if (state !== "ACTIVE") return { state: state.toLowerCase() };

    let assignedCleanerName = null;
    if (Array.isArray(job.assignedCleanerIds)) {
      const assignmentSnapshots = await transaction.get(
        jobRef.collection("assignments").where("cleanerId", "==", capability.cleanerId),
      );
      const assignment = assignmentSnapshots.docs.find((snapshot) => snapshot.data().isActive === true);
      const name = assignment?.data().cleanerNameSnapshot;
      assignedCleanerName = typeof name === "string" ? name.trim().slice(0, 120) || null : null;
    } else if (job.assignedCleanerId === capability.cleanerId) {
      const name = job.assignedCleanerName;
      assignedCleanerName = typeof name === "string" ? name.trim().slice(0, 120) || null : null;
    }
    const cleanerSnapshot = await transaction.get(
      database.doc(`organizations/${organizationId}/cleaners/${capability.cleanerId}`),
    );
    const assignedCleanerPreferredLanguage = cleanerSnapshot.exists
      ? cleanerSnapshot.data().preferredLanguage
      : null;
    return {
      state: "active",
      checklist: projectChecklistRunForCleaner(runSnapshot.data(), {
        assignedCleanerName,
        assignedCleanerPreferredLanguage,
      }),
      draft: projectChecklistDraftForRead(
        runSnapshot.data(), draftSnapshot.exists ? draftSnapshot.data() : null,
      ),
    };
  });

  const capabilityResult = result.state === "active" ? "active" : result.state;
  return {
    ...result,
    diagnostics: {
      capabilityResolutionMs: Date.now() - resolutionStartedAt,
      capabilityResult,
      draftLoadMs,
      draftResult: result.state === "active" ? "loaded" : draftLoadMs === null ? "not-started" : "unknown",
    },
  };
}

/**
 * A receipt lives beside the mutable draft, never on the immutable Run. The
 * capability is validated before receipt lookup so revoked access cannot replay
 * an old success response.
 */
export async function savePublicChecklistDraft(database, {
  tokenHash,
  request,
  now = new Date(),
}) {
  const matches = await database.collectionGroup("checklistCapabilities")
    .where("tokenHash", "==", tokenHash).limit(2).get();
  if (matches.size !== 1) throw new HttpsError("not-found", "Checklist capability not found.");
  const capabilityRef = matches.docs[0].ref;
  const location = capabilityDocumentFromPath(capabilityRef);
  if (!location) throw new HttpsError("not-found", "Checklist capability not found.");
  const { organizationId } = location;
  const runRef = runReference(database, organizationId, location.jobId, location.runId);
  const jobRef = jobReference(database, organizationId, location.jobId);
  const draftRef = draftReference(database, organizationId, location.jobId, location.runId);

  return database.runTransaction(async (transaction) => {
    const [capabilitySnapshot, jobSnapshot, runSnapshot, draftSnapshot] = await Promise.all([
      transaction.get(capabilityRef), transaction.get(jobRef), transaction.get(runRef), transaction.get(draftRef),
    ]);
    if (!capabilitySnapshot.exists || !jobSnapshot.exists || !runSnapshot.exists) {
      throw new HttpsError("not-found", "Checklist capability not found.");
    }
    const capability = capabilitySnapshot.data();
    if (capability.tokenHash !== tokenHash || !storedOrganizationMatches(capability, organizationId)
      || checklistCapabilityState(capability, jobSnapshot.data(), runSnapshot.data(), now) !== "ACTIVE") {
      throw new HttpsError("failed-precondition", "Checklist capability is no longer available.");
    }
    if (runSnapshot.data().status !== "DRAFT") {
      throw new HttpsError("failed-precondition", "Checklist Run is no longer editable.");
    }
    const mutation = normalizeChecklistDraftMutation(runSnapshot.data(), request);
    const mutationHash = checklistDraftMutationHash(mutation);
    const receiptRef = mutationReference(database, organizationId, location.jobId, location.runId, mutation.mutationId);
    const activityRef = workActivityReference(database, organizationId, location.jobId, capability.cleanerId);
    const [receiptSnapshot, activitySnapshot] = await Promise.all([
      transaction.get(receiptRef), activityRef ? transaction.get(activityRef) : null,
    ]);
    const resolvedIdentity = {
      cleanerId: capability.cleanerId,
      contextRevision: capability.contextRevision,
      capabilityRotation: capability.rotation || 0,
    };
    if (receiptSnapshot.exists) {
      const receipt = receiptSnapshot.data();
      if (receipt.mutationHash !== mutationHash
        || receipt.cleanerId !== resolvedIdentity.cleanerId
        || receipt.contextRevision !== resolvedIdentity.contextRevision
        || receipt.capabilityRotation !== resolvedIdentity.capabilityRotation) {
        throw new HttpsError("already-exists", "Draft mutation ID was used with a different request.");
      }
      return {
        duplicate: true,
        revision: receipt.revision,
        draft: projectChecklistDraftForRead(runSnapshot.data(), draftSnapshot.exists ? draftSnapshot.data() : null),
      };
    }
    const currentDraft = draftSnapshot.exists ? draftSnapshot.data() : null;
    const currentRevision = Number.isInteger(currentDraft?.revision) ? currentDraft.revision : 0;
    if (mutation.baseRevision !== currentRevision) {
      throw new HttpsError("aborted", "Checklist draft revision conflict.");
    }
    const draft = applyChecklistDraftMutation(runSnapshot.data(), currentDraft, mutation);
    transaction.set(draftRef, draft);
    transaction.create(receiptRef, {
      mutationHash,
      cleanerId: resolvedIdentity.cleanerId,
      contextRevision: resolvedIdentity.contextRevision,
      capabilityRotation: resolvedIdentity.capabilityRotation,
      revision: draft.revision,
      createdAt: FieldValue.serverTimestamp(),
    });
    recordWorkActivity(transaction, activityRef, activitySnapshot, {
      organizationId, jobId: location.jobId, cleanerId: capability.cleanerId, now, source: workActivitySources.answer,
    });
    return { duplicate: false, revision: draft.revision, draft: projectChecklistDraftForRead(runSnapshot.data(), draft) };
  });
}

/**
 * The Run itself is the durable review receipt. It permits an exact retry after
 * a lost response while refusing a different handoff or any post-review edit.
 */
export async function readyPublicChecklistForReview(database, {
  tokenHash,
  request,
  now = new Date(),
}) {
  const requestStartedAt = Date.now();
  const matches = await database.collectionGroup("checklistCapabilities")
    .where("tokenHash", "==", tokenHash).limit(2).get();
  if (matches.size !== 1) throw new HttpsError("not-found", "Checklist capability not found.");
  const capabilityRef = matches.docs[0].ref;
  const location = capabilityDocumentFromPath(capabilityRef);
  if (!location) throw new HttpsError("not-found", "Checklist capability not found.");
  const { organizationId } = location;
  const runRef = runReference(database, organizationId, location.jobId, location.runId);
  const jobRef = jobReference(database, organizationId, location.jobId);
  const draftRef = draftReference(database, organizationId, location.jobId, location.runId);
  const evidenceRef = runRef.collection("evidence").doc(pilotChecklistPhotoRequirementId);
  const notificationEventId = checklistReviewNotificationEventId(organizationId, location.jobId, location.runId);
  const notificationRef = runRef.collection(checklistReviewNotificationCollection).doc(notificationEventId);
  const submission = normalizeChecklistReadyForReviewRequest(request);
  const requestHash = checklistReadyForReviewRequestHash(submission);

  // Cleanup is a separate mutation step, never Storage work inside the submission transaction.
  const preflightRun = await database.runTransaction(transaction => transaction.get(runRef));
  if (preflightRun.data()?.evidencePolicy?.version === 2 && preflightRun.data()?.status === "DRAFT") {
    const { recoverChecklistUploadsBeforeSubmission } = await import("./checklistMultiPhotoService.js");
    await recoverChecklistUploadsBeforeSubmission(database, { capabilityRef, jobRef, runRef, location }, { organizationId, tokenHash, now });
  }

  return database.runTransaction(async (transaction) => {
    const [capabilitySnapshot, jobSnapshot, runSnapshot, draftSnapshot, evidenceSnapshot] = await Promise.all([
      transaction.get(capabilityRef), transaction.get(jobRef), transaction.get(runRef), transaction.get(draftRef), transaction.get(evidenceRef),
    ]);
    if (!capabilitySnapshot.exists || !jobSnapshot.exists || !runSnapshot.exists) {
      throw new HttpsError("not-found", "Checklist capability not found.");
    }
    const capability = capabilitySnapshot.data();
    const run = runSnapshot.data();
    if (capability.tokenHash !== tokenHash || !storedOrganizationMatches(capability, organizationId)
      || checklistCapabilityState(capability, jobSnapshot.data(), run, now) !== "ACTIVE") {
      throw new HttpsError("failed-precondition", "Checklist capability is no longer available.");
    }
    const identity = {
      cleanerId: capability.cleanerId,
      contextRevision: capability.contextRevision,
      capabilityRotation: capability.rotation || 0,
    };
    if (run.status === "READY_FOR_REVIEW") {
      if (run.readyForReviewSubmissionId !== submission.submissionId
        || run.readyForReviewRequestHash !== requestHash
        || run.readyForReviewCleanerId !== identity.cleanerId
        || run.readyForReviewContextRevision !== identity.contextRevision
        || run.readyForReviewCapabilityRotation !== identity.capabilityRotation) {
        throw new HttpsError("already-exists", "Checklist Run was already sent for review.");
      }
      return {
        duplicate: true,
        checklist: projectChecklistRunForCleaner(run),
        draft: projectChecklistDraftForRead(run, draftSnapshot.exists ? draftSnapshot.data() : null),
      };
    }
    if (run.status !== "DRAFT") throw new HttpsError("failed-precondition", "Checklist Run is not editable.");
    let pendingPhotoCount = 0;
    if (run.evidencePolicy?.version === 2) {
      if (capability.organizationId !== organizationId || capability.jobId !== location.jobId || capability.runId !== location.runId
        || run.organizationId !== organizationId || run.jobId !== location.jobId) throw new HttpsError("failed-precondition", "Checklist capability is no longer available.");
      const evidenceState = (await transaction.get(runRef.collection("evidenceState").doc("current"))).data();
      const transactionNow = new Date(now.getTime() + Date.now() - requestStartedAt);
      if (checklistCapabilityState(capability, jobSnapshot.data(), run, transactionNow) !== "ACTIVE") {
        throw new HttpsError("failed-precondition", "Checklist capability is no longer available.");
      }
      // The ledger serializes finalization against submission. Expired/cleanup
      // obligations remain charged, but cannot add evidence after review.
      pendingPhotoCount = evidenceState?.pending?.filter(photo => photo.status === "RESERVED"
        && photo.leaseExpiresAt > transactionNow.getTime()).length || 0;
    }
    const currentDraft = draftSnapshot.exists ? draftSnapshot.data() : null;
    const { draft: validatedDraft, missingChecklistCount, missingInventoryCount } =
      checklistDraftReviewRequirements(run, currentDraft);
    if (submission.baseRevision !== validatedDraft.revision) {
      throw new HttpsError("aborted", "Checklist draft revision conflict.");
    }
    const missingPhotoCount = isPilotChecklistPhotoRequirement(run, pilotChecklistPhotoRequirementId)
      && evidenceSnapshot.data()?.status !== "SAVED" ? 1 : 0;
    if (missingChecklistCount || missingInventoryCount || missingPhotoCount || pendingPhotoCount) {
      throw new HttpsError("failed-precondition", "Checklist requirements are incomplete.", {
        reason: "checklist-requirements-missing",
        missingChecklistCount,
        missingInventoryCount,
        missingPhotoCount,
        ...(pendingPhotoCount ? { pendingPhotoCount } : {}),
      });
    }
    const activityRef = workActivityReference(database, organizationId, location.jobId, identity.cleanerId);
    const activitySnapshot = activityRef ? await transaction.get(activityRef) : null;
    transaction.update(runRef, {
      status: "READY_FOR_REVIEW",
      readyForReviewAt: FieldValue.serverTimestamp(),
      readyForReviewCleanerId: identity.cleanerId,
      readyForReviewContextRevision: identity.contextRevision,
      readyForReviewCapabilityRotation: identity.capabilityRotation,
      readyForReviewDraftRevision: validatedDraft.revision,
      readyForReviewSubmissionId: submission.submissionId,
      readyForReviewRequestHash: requestHash,
    });
    transaction.create(notificationRef, {
      eventId: notificationEventId,
      eventType: checklistReviewNotificationType,
      deliveryProvider: "fcm",
      deliveryStatus: "PENDING",
      createdAt: FieldValue.serverTimestamp(),
    });
    createManagerInboxItem(transaction, database.doc(`organizations/${organizationId}`), {
      eventId: notificationEventId, jobId: location.jobId, runId: location.runId, type: managerInboxTypes.checklist,
    });
    recordWorkActivity(transaction, activityRef, activitySnapshot, {
      organizationId, jobId: location.jobId, cleanerId: identity.cleanerId, now, source: workActivitySources.sent,
    });
    return {
      duplicate: false,
      checklist: projectChecklistRunForCleaner({ ...run, status: "READY_FOR_REVIEW" }),
      draft: projectChecklistDraftForRead(run, currentDraft),
    };
  });
}
