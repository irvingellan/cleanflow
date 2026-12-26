import { newOfferPay, storedOfferPay } from "../../../functions/src/offerPay.js";
import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import { collection as serverCollection, getDocs as getServerDocs } from "firebase/firestore/lite";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../../services/firebase/client.js";
import { serverFirestore, withReadDeadline } from "../../services/firebase/serverReads.js";
import { currentOrganizationId } from "../../services/organization/currentOrganization.js";
import { automaticOfferDisplayStatus, isAutomaticOfferJob } from "./automaticOffers.js";
import { managerDecisionOf, offerManagerDecisions, requiredCleanerCount, rosterCleanerIds } from "./offerSlots.js";
import {
  canManageAssignmentAwareOffers,
  isAssignmentAwareJob,
  normalizeJobRecord,
} from "./jobCompatibility.js";

const publicOfferTokenLifetimeMilliseconds = 7 * 24 * 60 * 60 * 1000;

function createPublicOfferToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);

  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function hashPublicOfferToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Callers that span an await pass the organization captured when the operation started.
function offerDocument(jobId, cleanerId, organizationId = currentOrganizationId()) {
  return doc(
    db,
    "organizations",
    organizationId,
    "jobs",
    jobId,
    "offers",
    cleanerId,
  );
}

function jobDocument(jobId, organizationId = currentOrganizationId()) {
  return doc(db, "organizations", organizationId, "jobs", jobId);
}

function jobFromSnapshot(snapshot) {
  return normalizeJobRecord(snapshot.data(), snapshot.id);
}

function canCreateOffersForJob(job) {
  return !isAssignmentAwareJob(job) || canManageAssignmentAwareOffers(job);
}

function canCreatePublicOfferLinkForJob(job) {
  return isAssignmentAwareJob(job)
    ? ["OFFERED", "ASSIGNED"].includes(job.operationalStatus)
    : job.operationalStatus === "OFFERED";
}

// One-shot server read with a deadline: a full-SDK read on a stalled realtime
// channel (seen on iPhone Safari) could hold the screen for 30 s or more.
export async function getJobOffers(jobId) {
  const snapshot = await withReadDeadline(getServerDocs(
    serverCollection(serverFirestore(), "organizations", currentOrganizationId(), "jobs", jobId, "offers"),
  ));

  return snapshot.docs.map((offerDocumentSnapshot) => ({
    ...offerDocumentSnapshot.data(),
    id: offerDocumentSnapshot.id,
  }));
}

export function subscribeToJobOffer(jobId, offerId, onChange) {
  return onSnapshot(offerDocument(jobId, offerId), (snapshot) => {
    if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
      onChange(snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } : null);
    }
  }, () => { /* Job Detail can still reload its offers explicitly. */ });
}

export async function respondToJobOffer({ jobId, cleanerId, status }) {
  if (status !== "INTERESTED" && status !== "DECLINED") {
    throw new Error("Invalid job offer response status.");
  }

  await updateDoc(offerDocument(jobId, cleanerId), {
    status,
    respondedAt: serverTimestamp(),
  });
}

export async function createJobOffers({
  jobId, cleaners, automatic = false, offeredCompensation, offeredFirstSlotExtraCents, offeredPay,
}) {
  const organizationId = currentOrganizationId();
  const reference = jobDocument(jobId, organizationId);

  if (automatic) {
    const createAutomaticOffers = httpsCallable(functions, "createAutomaticJobOffers");
    await createAutomaticOffers({ jobId, cleanerIds: cleaners.map((cleaner) => cleaner.id) });
    return jobFromSnapshot(await getDoc(reference));
  }

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);

    if (!snapshot.exists()) {
      const error = new Error("Job not found.");
      error.code = "job-not-found";
      throw error;
    }

    const job = jobFromSnapshot(snapshot);
    if ((job.organizationId != null && job.organizationId !== organizationId) || !canCreateOffersForJob(job) || isAutomaticOfferJob(job)) {
      const error = new Error("Offers cannot be created after work starts.");
      error.code = "offer-management-locked";
      throw error;
    }

    let property = null;
    if (job.cleanerPayout == null && !job.pay && typeof job.propertyId === "string" && job.propertyId && !job.propertyId.includes("/")) {
      const propertySnapshot = await transaction.get(doc(db, "organizations", organizationId, "properties", job.propertyId));
      if (propertySnapshot.exists()) property = propertySnapshot.data();
    }
    const quote = newOfferPay({ ...job, organizationId }, property);
    if (offeredPay?.rateCents !== quote.offeredPay?.rateCents ||
        (offeredCompensation !== undefined && offeredCompensation !== quote.offeredCompensation) ||
        (offeredCompensation !== undefined && offeredFirstSlotExtraCents !== quote.offeredFirstSlotExtraCents)) {
      throw new Error("The offer rate changed. Refresh the Job before sending.");
    }
    // With no configured amount the manager can still agree a personal amount at first link issuance.
    const price = quote.offeredCompensation === null && !job.pay ? {} : quote;
    // A second manager or a retry must never replace a recipient's existing offer.
    const teamInvitation = isAssignmentAwareJob(job) && (cleaners.length > 1 || requiredCleanerCount(job) > 1);
    const recipients = cleaners.map(cleaner => ({ cleaner, ref: offerDocument(jobId, cleaner.id, organizationId) }));
    const priorOffers = await Promise.all(recipients.map(({ ref }) => transaction.get(ref)));
    if (priorOffers.some(offer => offer.exists())) {
      throw new Error("A selected cleaner already has an offer. Refresh the Job before sending.");
    }
    for (const { cleaner, ref } of recipients) {
      transaction.set(ref, {
        jobId,
        cleanerId: cleaner.id,
        cleanerName: cleaner.name,
        status: "PENDING",
        ...price,
        // A payable hourly offer or a team invitation can be shown in the Hub before a link is issued.
        ...((price.offeredPay || teamInvitation) && { publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + publicOfferTokenLifetimeMilliseconds) }),
        createdAt: serverTimestamp(),
      });
    }

    if (job.operationalStatus === "UNASSIGNED") {
      transaction.update(reference, {
        operationalStatus: "OFFERED",
        offeredAt: serverTimestamp(),
      });
    }
  });

  const snapshot = await getDoc(reference);
  return jobFromSnapshot(snapshot);
}

export async function createPublicOfferLink({ jobId, cleanerId, offeredCompensation }) {
  if (
    offeredCompensation !== null &&
    (typeof offeredCompensation !== "number" ||
      !Number.isFinite(offeredCompensation) ||
      offeredCompensation < 0)
  ) {
    const error = new Error("Offered compensation must be explicit and non-negative.");
    error.code = "invalid-offered-compensation";
    throw error;
  }

  // A sign-out and sign-in in the same tab can select another company while this awaits.
  const organizationId = currentOrganizationId();
  const assertOriginalCompany = () => {
    if (currentOrganizationId() !== organizationId) throw offerDecisionError("organization-changed", "The active company changed.");
  };
  const jobReference = jobDocument(jobId, organizationId);
  const offerReference = offerDocument(jobId, cleanerId, organizationId);
  const token = createPublicOfferToken();
  const tokenHash = await hashPublicOfferToken(token);
  assertOriginalCompany();
  const legacyExpiresAtMs = Date.now() + publicOfferTokenLifetimeMilliseconds;

  const result = await runTransaction(db, async (transaction) => {
    const [jobSnapshot, offerSnapshot] = await Promise.all([
      transaction.get(jobReference),
      transaction.get(offerReference),
    ]);

    if (!jobSnapshot.exists() || !offerSnapshot.exists()) {
      const error = new Error("Offer not found.");
      error.code = "offer-not-found";
      throw error;
    }

    const job = jobFromSnapshot(jobSnapshot);
    const offer = offerSnapshot.data();
    const automatic = isAutomaticOfferJob(job);
    const linkAvailable = automatic
      ? automaticOfferDisplayStatus(job, offer) === "AWAITING_ACCEPTANCE"
      : canCreatePublicOfferLinkForJob(job) && offer.status === "PENDING";
    if (!linkAvailable) {
      const error = new Error("Offer is not available for a public link.");
      error.code = "offer-unavailable";
      throw error;
    }

    const firstPrice = !automatic && !offer.offeredPay && !Object.hasOwn(offer, "offeredCompensation")
      ? { offeredCompensation } : {};
    const terms = storedOfferPay({ ...offer, ...firstPrice });
    assertOriginalCompany();
    const expiresAtMs = automatic ? offer.publicOfferExpiresAt.toMillis() : legacyExpiresAtMs;
    transaction.update(offerReference, {
      publicOfferTokenHash: tokenHash,
      ...(!automatic ? {
        publicOfferExpiresAt: Timestamp.fromMillis(expiresAtMs),
        ...firstPrice,
      } : {}),
    });
    return { expiresAtMs, ...terms };
  });

  assertOriginalCompany();
  return {
    url: new URL(`/offer/${token}`, window.location.origin).toString(),
    ...result,
    tokenHash,
  };
}

export async function revokeAutomaticOffer({ jobId, offerId }) {
  const jobReference = jobDocument(jobId);
  const offerReference = offerDocument(jobId, offerId);

  await runTransaction(db, async (transaction) => {
    const [jobSnapshot, offerSnapshot] = await Promise.all([
      transaction.get(jobReference),
      transaction.get(offerReference),
    ]);
    if (!jobSnapshot.exists() || !offerSnapshot.exists()
      || automaticOfferDisplayStatus(jobFromSnapshot(jobSnapshot), offerSnapshot.data()) !== "AWAITING_ACCEPTANCE") {
      throw new Error("This offer is no longer available.");
    }
    transaction.update(offerReference, { status: "REVOKED", revokedAt: serverTimestamp() });
  });
}

function offerDecisionError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/**
 * FB09: the manager closes one manual invitation. WITHDRAWN applies to an
 * unanswered invite, NOT_SELECTED to an interested cleaner who is not chosen.
 * The cleaner's own answer is kept; the decision is stored beside it.
 */
export async function closeOfferByManager({ jobId, offerId, decision, actorUid }) {
  const expectedStatus = { [offerManagerDecisions.withdrawn]: "PENDING", [offerManagerDecisions.notSelected]: "INTERESTED" }[decision];
  if (!expectedStatus || typeof actorUid !== "string" || !actorUid) {
    throw offerDecisionError("invalid-offer-decision", "This offer decision is not valid.");
  }
  const jobReference = jobDocument(jobId);
  const offerReference = offerDocument(jobId, offerId);
  await runTransaction(db, async (transaction) => {
    const [jobSnapshot, offerSnapshot] = await Promise.all([transaction.get(jobReference), transaction.get(offerReference)]);
    if (!jobSnapshot.exists() || !offerSnapshot.exists()) throw offerDecisionError("offer-not-found", "Offer not found.");
    const job = jobFromSnapshot(jobSnapshot);
    const offer = offerSnapshot.data();
    if (isAutomaticOfferJob(job) || managerDecisionOf(offer) || offer.status !== expectedStatus
      || rosterCleanerIds(job).includes(offer.cleanerId)) {
      throw offerDecisionError("offer-changed", "This offer changed. Refresh and try again.");
    }
    transaction.update(offerReference, {
      managerDecision: decision, managerDecisionAt: serverTimestamp(), managerDecisionByUid: actorUid,
    });
  });
}

/** Reopens a closed manual invitation; the earlier decision stays on the record. */
export async function reopenOfferByManager({ jobId, offerId, actorUid }) {
  if (typeof actorUid !== "string" || !actorUid) throw offerDecisionError("invalid-offer-decision", "This offer decision is not valid.");
  const jobReference = jobDocument(jobId);
  const offerReference = offerDocument(jobId, offerId);
  await runTransaction(db, async (transaction) => {
    const [jobSnapshot, offerSnapshot] = await Promise.all([transaction.get(jobReference), transaction.get(offerReference)]);
    if (!jobSnapshot.exists() || !offerSnapshot.exists()) throw offerDecisionError("offer-not-found", "Offer not found.");
    const job = jobFromSnapshot(jobSnapshot);
    const offer = offerSnapshot.data();
    if (isAutomaticOfferJob(job) || !managerDecisionOf(offer) || job.archivedAt
      || !["OFFERED", "ASSIGNED"].includes(job.operationalStatus)) {
      throw offerDecisionError("offer-changed", "This offer changed. Refresh and try again.");
    }
    transaction.update(offerReference, {
      managerDecision: null,
      previousManagerDecision: offer.managerDecision,
      previousManagerDecisionAt: offer.managerDecisionAt ?? null,
      previousManagerDecisionByUid: offer.managerDecisionByUid ?? null,
      managerReopenedAt: serverTimestamp(), managerReopenedByUid: actorUid,
    });
  });
}
