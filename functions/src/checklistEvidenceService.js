import { createHash } from "node:crypto";
import { getStorage } from "firebase-admin/storage";
import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { checklistCapabilityState } from "./checklistCapabilityService.js";
import { makeJpegThumbnail } from "./checklistThumbnail.js";
import { loadMultiPhotoEvidence, uploadMultiPhotoEvidence, selectMultiPhotoEvidence } from "./checklistMultiPhotoService.js";
import {
  isPilotChecklistPhotoRequirement,
  maximumChecklistEvidenceSizeBytes,
  pilotChecklistPhotoRequirementId,
  projectChecklistEvidence,
  supportedChecklistEvidenceContentTypes,
} from "./checklistEvidenceDefinition.js";

const supportedImageTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

// A bearer link belongs to the organization its capability lives in. Only the
// path shape is validated here; no organization is assumed.
function capabilityLocation(document) {
  const path = document.path.split("/");
  if (
    path.length !== 8 || path[0] !== "organizations" || !path[1]
    || path[2] !== "jobs" || path[4] !== "checklistRuns" || path[6] !== "checklistCapabilities"
    || path[7] !== "active"
  ) return null;
  return { organizationId: path[1], jobId: path[3], runId: path[5] };
}

function runReference(database, organizationId, jobId, runId) {
  return database.doc(`organizations/${organizationId}/jobs/${jobId}/checklistRuns/${runId}`);
}

function evidenceReference(database, organizationId, jobId, runId, requirementId) {
  return runReference(database, organizationId, jobId, runId)
    .collection("evidence")
    .doc(requirementId);
}

function markPhotoDiagnosticStage(error, stage) {
  const safeError = error && typeof error === "object" ? error : new Error("Checklist photo request failed.");
  try {
    Object.defineProperty(safeError, "checklistPhotoDiagnosticStage", {
      value: stage,
      configurable: true,
      enumerable: false,
    });
  } catch { /* stage metadata is diagnostic only */ }
  return safeError;
}

function validationOrUnknownStage(error) {
  return error instanceof HttpsError ? "server-validation" : "unknown";
}

function photoValidationError(code, message, reason) {
  const error = new HttpsError(code, message);
  Object.defineProperty(error, "checklistPhotoValidationReason", {
    value: reason,
    enumerable: false,
  });
  return error;
}

function detectImage(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: "image/jpeg", extension: "jpg" };
  }
  if (buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { contentType: "image/png", extension: "png" };
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF"
    && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return { contentType: "image/webp", extension: "webp" };
  }
  return null;
}

export function normalizeImageUpload({ contentType, bytes }, maximumSizeBytes = maximumChecklistEvidenceSizeBytes) {
  if (!supportedImageTypes.has(contentType)) {
    throw photoValidationError("invalid-argument", "Choose a JPEG, PNG, or WebP image.", "unsupported_content_type");
  }
  if (!Buffer.isBuffer(bytes)) {
    throw photoValidationError("invalid-argument", "Checklist photo is invalid or too large.", "invalid_body_type");
  }
  if (bytes.length === 0) {
    throw photoValidationError("invalid-argument", "Checklist photo is invalid or too large.", "empty_body");
  }
  if (bytes.length > maximumSizeBytes) {
    throw photoValidationError("invalid-argument", "Checklist photo is invalid or too large.", "file_too_large");
  }
  const detected = detectImage(bytes);
  if (!detected) {
    throw photoValidationError("invalid-argument", "Checklist photo content does not match its image type.", "signature_unrecognized");
  }
  if (detected.contentType !== contentType) {
    throw photoValidationError("invalid-argument", "Checklist photo content does not match its image type.", "signature_mismatch");
  }
  return { ...detected, contentHash: createHash("sha256").update(bytes).digest("hex") };
}

function evidenceStoragePath({ organizationId, jobId, runId, requirementId, contentHash, extension }) {
  return `organizations/${organizationId}/jobs/${jobId}/checklistRuns/${runId}/evidence/${requirementId}/${contentHash}.${extension}`;
}

export async function resolveActiveCapability(database, { tokenHash, now }) {
  const matches = await database.collectionGroup("checklistCapabilities")
    .where("tokenHash", "==", tokenHash).limit(2).get();
  if (matches.size !== 1) throw photoValidationError("not-found", "Checklist capability not found.", "capability_unavailable");
  const capabilityRef = matches.docs[0].ref;
  const location = capabilityLocation(capabilityRef);
  if (!location) throw photoValidationError("not-found", "Checklist capability not found.", "capability_unavailable");
  const { organizationId } = location;

  const jobRef = database.doc(`organizations/${organizationId}/jobs/${location.jobId}`);
  const runRef = runReference(database, organizationId, location.jobId, location.runId);
  const evidenceRef = evidenceReference(
    database, organizationId, location.jobId, location.runId, pilotChecklistPhotoRequirementId,
  );
  const [capabilitySnapshot, jobSnapshot, runSnapshot, evidenceSnapshot] = await Promise.all([
    capabilityRef.get(), jobRef.get(), runRef.get(), evidenceRef.get(),
  ]);
  if (!capabilitySnapshot.exists || !jobSnapshot.exists || !runSnapshot.exists) {
    throw photoValidationError("not-found", "Checklist capability not found.", "capability_unavailable");
  }
  const capability = capabilitySnapshot.data();
  const job = jobSnapshot.data();
  const run = runSnapshot.data();
  // A capability that stores its organization must store the one of its own path.
  const storedElsewhere = capability.organizationId != null && capability.organizationId !== organizationId;
  if (capability.tokenHash !== tokenHash || storedElsewhere || checklistCapabilityState(capability, job, run, now) !== "ACTIVE") {
    throw photoValidationError("failed-precondition", "Checklist capability is no longer available.", "capability_unavailable");
  }
  return {
    capability,
    capabilityRef,
    location,
    job,
    jobRef,
    run,
    runRef,
    evidence: evidenceSnapshot.exists ? evidenceSnapshot.data() : null,
    evidenceRef,
  };
}

export async function loadPublicChecklistEvidence(database, { tokenHash, now = new Date() }) {
  return (await loadPublicChecklistEvidenceView(database, { tokenHash, now })).evidence;
}

export async function loadPublicChecklistEvidenceView(database, { tokenHash, now = new Date() }) {
  const resolved = await resolveActiveCapability(database, { tokenHash, now });
  const { organizationId } = resolved.location;
  if (resolved.run.evidencePolicy?.version === 2) return loadMultiPhotoEvidence(database, resolved, { organizationId, tokenHash, now, includeRevision: true });
  return { evidence: projectChecklistEvidence(resolved.evidence) };
}

/**
 * The deterministic content-hash path makes a lost response safe to retry: the
 * same bytes can finalize the same evidence document without a second photo.
 */
export async function uploadPublicChecklistEvidence(database, {
  tokenHash,
  requirementId,
  contentType,
  bytes,
  now = new Date(),
  storage = getStorage(),
  attemptStorage,
  onCapabilityResolved,
}) {
  let image;
  try {
    image = normalizeImageUpload({ contentType, bytes });
  } catch (error) {
    throw markPhotoDiagnosticStage(error, "server-validation");
  }

  let initial;
  try {
    initial = await resolveActiveCapability(database, { tokenHash, now });
  } catch (error) {
    throw markPhotoDiagnosticStage(error, validationOrUnknownStage(error));
  }
  onCapabilityResolved?.();
  const { organizationId } = initial.location;
  if (initial.run.evidencePolicy?.version === 2) {
    return uploadMultiPhotoEvidence(database, initial, { organizationId, tokenHash, requirementId, contentType, bytes, now, storage, attemptStorage }, image);
  }
  if (initial.run.status !== "DRAFT") {
    throw markPhotoDiagnosticStage(photoValidationError("failed-precondition", "Checklist Run is no longer editable.", "run_not_draft"), "server-validation");
  }
  if (!isPilotChecklistPhotoRequirement(initial.run, requirementId)) {
    throw markPhotoDiagnosticStage(photoValidationError("invalid-argument", "Checklist photo requirement is invalid.", "invalid_requirement"), "server-validation");
  }
  if (initial.evidence) {
    if (initial.evidence.contentHash === image.contentHash && initial.evidence.status === "SAVED") {
      return { duplicate: true, evidence: projectChecklistEvidence(initial.evidence) };
    }
    throw markPhotoDiagnosticStage(photoValidationError("already-exists", "A checklist photo is already saved for this requirement.", "evidence_exists"), "server-validation");
  }

  const storagePath = evidenceStoragePath({
    organizationId,
    jobId: initial.location.jobId,
    runId: initial.location.runId,
    requirementId,
    contentHash: image.contentHash,
    extension: image.extension,
  });
  const file = storage.bucket().file(storagePath);
  let createdObject = false;
  try {
    try {
      await file.save(bytes, {
        resumable: false,
        contentType: image.contentType,
        metadata: {
          cacheControl: "private, no-store",
          metadata: { contentHash: image.contentHash, requirementId },
        },
        preconditionOpts: { ifGenerationMatch: 0 },
      });
      createdObject = true;
    } catch (error) {
      // A matching deterministic object can be the prior attempt whose HTTP
      // response was lost. Firestore remains the source of truth below.
      if (error?.code !== 412 && error?.code !== "412") throw markPhotoDiagnosticStage(error, "storage-write");
    }

    let finalized;
    try {
      finalized = await database.runTransaction(async (transaction) => {
        const [capabilitySnapshot, jobSnapshot, runSnapshot, evidenceSnapshot] = await Promise.all([
          transaction.get(initial.capabilityRef), transaction.get(initial.jobRef),
          transaction.get(initial.runRef), transaction.get(initial.evidenceRef),
        ]);
        if (!capabilitySnapshot.exists || !jobSnapshot.exists || !runSnapshot.exists) {
          throw photoValidationError("not-found", "Checklist capability not found.", "capability_unavailable");
        }
        const capability = capabilitySnapshot.data();
        const job = jobSnapshot.data();
        const run = runSnapshot.data();
        if (capability.tokenHash !== tokenHash || checklistCapabilityState(capability, job, run, now) !== "ACTIVE") {
          throw photoValidationError("failed-precondition", "Checklist capability is no longer available.", "capability_unavailable");
        }
        if (run.status !== "DRAFT") throw photoValidationError("failed-precondition", "Checklist Run is no longer editable.", "run_not_draft");
        if (!isPilotChecklistPhotoRequirement(run, requirementId)) {
          throw photoValidationError("invalid-argument", "Checklist photo requirement is invalid.", "invalid_requirement");
        }
        if (evidenceSnapshot.exists) {
          const evidence = evidenceSnapshot.data();
          if (evidence.contentHash === image.contentHash && evidence.status === "SAVED") {
            return { duplicate: true, evidence: projectChecklistEvidence(evidence) };
          }
          throw photoValidationError("already-exists", "A checklist photo is already saved for this requirement.", "evidence_exists");
        }
        const evidence = {
          status: "SAVED",
          runId: initial.location.runId,
          requirementId,
          storagePath,
          contentHash: image.contentHash,
          contentType: image.contentType,
          sizeBytes: bytes.length,
          createdAt: FieldValue.serverTimestamp(),
        };
        transaction.create(initial.evidenceRef, evidence);
        return { duplicate: false, evidence: projectChecklistEvidence(evidence) };
      });
    } catch (error) {
      const stage = validationOrUnknownStage(error) === "server-validation" ? "server-validation" : "metadata-write";
      throw markPhotoDiagnosticStage(error, stage);
    }
    return finalized;
  } catch (error) {
    // A failed final authorization/context check must not leave a newly-created
    // private object usable without its server-owned evidence record.
    if (createdObject) {
      try { await file.delete({ ignoreNotFound: true }); } catch { /* best-effort orphan cleanup */ }
    }
    throw error;
  }
}

function assertStoredEvidence(run, evidence, requirementId) {
  if (run.evidencePolicy?.version === 2 && evidence?.evidenceId) {
    if (evidence.status !== "SAVED" || !supportedChecklistEvidenceContentTypes.has(evidence.contentType)
      || !Number.isInteger(evidence.sizeBytes) || evidence.sizeBytes <= 0 || evidence.sizeBytes > maximumChecklistEvidenceSizeBytes
      || typeof evidence.storagePath !== "string" || !evidence.generation) throw new HttpsError("not-found", "Checklist photo not found.");
    return;
  }
  if (!isPilotChecklistPhotoRequirement(run, requirementId)
    || evidence?.status !== "SAVED"
    || evidence.requirementId !== requirementId
    || !supportedChecklistEvidenceContentTypes.has(evidence.contentType)
    || !Number.isInteger(evidence.sizeBytes)
    || evidence.sizeBytes <= 0
    || evidence.sizeBytes > maximumChecklistEvidenceSizeBytes
    || typeof evidence.storagePath !== "string") {
    throw new HttpsError("not-found", "Checklist photo not found.");
  }
}

/** Downloads bytes only after a server-side caller has resolved the exact saved evidence record. */
/** Cache object for one exact stored photo generation (manager and client report grids). */
export function checklistThumbnailPath(evidence) {
  const key = createHash("sha256").update(`${evidence.storagePath}#${evidence.generation ?? ""}`).digest("hex");
  return `checklistThumbnails/v1/${key}.jpg`;
}

export async function downloadSavedChecklistEvidence(run, evidence, { storage = getStorage(), variant } = {}) {
  assertStoredEvidence(run, evidence, pilotChecklistPhotoRequirementId);
  const bucket = storage.bucket();
  const original = () => bucket.file(evidence.storagePath, evidence.generation ? { generation: evidence.generation } : undefined).download();
  if (variant === "thumbnail") {
    const cached = bucket.file(checklistThumbnailPath(evidence));
    try {
      const [bytes] = await cached.download();
      return { bytes, contentType: "image/jpeg", variant: "thumbnail" };
    } catch {
      // Not generated yet: build it once from the saved photo.
    }
    const [full] = await original();
    const small = await makeJpegThumbnail(full);
    if (!small) return { bytes: full, contentType: evidence.contentType };
    await cached.save(small, { contentType: "image/jpeg", resumable: false }).catch(() => {});
    return { bytes: small, contentType: "image/jpeg", variant: "thumbnail" };
  }
  const [bytes] = await original();
  return { bytes, contentType: evidence.contentType };
}

export async function downloadPublicChecklistEvidence(database, {
  tokenHash, requirementId, evidenceId, now = new Date(), storage = getStorage(),
}) {
  const resolved = await resolveActiveCapability(database, { tokenHash, now });
  const { organizationId } = resolved.location;
  if (resolved.run.evidencePolicy?.version === 2) {
    // Recheck exact V2 identity and current authorization before selecting private bytes.
    await loadMultiPhotoEvidence(database, resolved, { organizationId, tokenHash, now });
    const state = (await resolved.runRef.collection("evidenceState").doc("current").get()).data();
    const photo = selectMultiPhotoEvidence(state, { evidenceId, requirementId });
    if (!photo) throw new HttpsError("not-found", "Checklist photo not found.");
    return downloadSavedChecklistEvidence(resolved.run, photo, { storage });
  }
  if (evidenceId !== undefined) throw new HttpsError("not-found", "Checklist photo not found.");
  assertStoredEvidence(resolved.run, resolved.evidence, requirementId);
  return downloadSavedChecklistEvidence(resolved.run, resolved.evidence, { storage });
}

export async function downloadManagerChecklistEvidence(database, {
  organizationId, jobId, runId, requirementId, evidenceId, variant, storage = getStorage(),
}) {
  const runRef = runReference(database, organizationId, jobId, runId);
  const evidenceRef = evidenceReference(database, organizationId, jobId, runId, pilotChecklistPhotoRequirementId);
  const [runSnapshot, evidenceSnapshot] = await Promise.all([runRef.get(), evidenceRef.get()]);
  if (!runSnapshot.exists) throw new HttpsError("not-found", "Checklist photo not found.");
  const run = runSnapshot.data();
  if (run.evidencePolicy?.version === 2) {
    const state = (await runRef.collection("evidenceState").doc("current").get()).data();
    const photo = selectMultiPhotoEvidence(state, { evidenceId, requirementId });
    if (!photo) throw new HttpsError("not-found", "Checklist photo not found.");
    return downloadSavedChecklistEvidence(run, photo, { storage, variant });
  }
  if (!evidenceSnapshot.exists || evidenceId !== undefined) throw new HttpsError("not-found", "Checklist photo not found.");
  const evidence = evidenceSnapshot.data();
  assertStoredEvidence(run, evidence, requirementId);
  return downloadSavedChecklistEvidence(run, evidence, { storage, variant });
}
