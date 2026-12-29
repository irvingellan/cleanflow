export const LEGACY_JOB_SCHEMA_VERSION = 0;
export const SINGULAR_JOB_SCHEMA_VERSION = 1;
export const ASSIGNMENT_AWARE_JOB_SCHEMA_VERSION = 2;
export const CURRENT_JOB_SCHEMA_VERSION = ASSIGNMENT_AWARE_JOB_SCHEMA_VERSION;
export const maximumGuestNameLength = 120;

import { withNormalizedDataProvenance } from "../../lib/dataProvenance.js";
import { defaultServiceType, isServiceType, normalizeServiceType } from "../../../functions/src/serviceTypes.js";
import { additionalFees } from "../billing/billingStatementModel.js";
import { jobPriceSnapshot } from "./jobPricingForm.js";
import { requiredCleanerCount as plannedCleanerCount } from "./offerSlots.js";
import { fixedCleanerShares, resolveJobPricing } from "../pricing/pricingModel.js";
import { getChecklistContextRevision } from "./checklistContextRevision.js";

function optionalText(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}

// Job prices are optional snapshots. They deliberately do not fall back to a
// Property after creation, so a later Property default change cannot rewrite
// a historical Job.
export function optionalJobPrice(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return undefined;
  }

  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

export function getJobGrossMargin(job) {
  const pricing = resolveJobPricing(job ?? {});
  const assigned = getAssignedCleanerIds(job);
  const teamSize = job?.operationalStatus === "COMPLETED" && assigned.length ? assigned.length : plannedCleanerCount(job);
  const shares = fixedCleanerShares(pricing, teamSize);
  const extra = additionalFees(job);
  if (pricing.client.amountCents == null || !shares || !extra) return null;
  return (pricing.client.amountCents + extra.feeCents - shares.totalCents) / 100;
}

/** The history of one cleaner shows that cleaner's share of the fixed Job agreement. */
export function cleanerHistoryPay(job, cleanerId) {
  // An adjusted amount is stored with the assignment, so the Job alone would show the earlier one.
  if (job.hasPayAdjustments === true) return null;
  const team = isAssignmentAwareJob(job) ? getAssignedCleanerIds(job) : [job.assignedCleanerId].filter(Boolean);
  const slot = team.indexOf(cleanerId);
  if (slot < 0) return null;
  const count = job.operationalStatus === "COMPLETED" ? team.length : Math.max(team.length, plannedCleanerCount(job));
  const shares = fixedCleanerShares(resolveJobPricing(job), count);
  if (!shares) return null;
  return (slot === 0 ? shares.firstCents : shares.otherCents) / 100;
}

function validateServiceType(serviceType) {
  if (!isServiceType(serviceType)) {
    const error = new Error("Unknown Job service type.");
    error.code = "invalid-service-type";
    throw error;
  }
  return serviceType;
}

export function buildJobDetailsUpdate({ guestName, notes, serviceType }) {
  const normalizedGuestName = optionalText(guestName);
  if (normalizedGuestName.length > maximumGuestNameLength) {
    throw new Error("Guest name is too long.");
  }

  return {
    guestName: normalizedGuestName || undefined,
    notes: optionalText(notes) || undefined,
    ...(serviceType === undefined ? {} : { serviceType: validateServiceType(serviceType) }),
  };
}

export function canEditJobDetails(job) {
  return job?.operationalStatus !== "COMPLETED" && !job?.archivedAt;
}

export function getJobSchemaVersion(job) {
  return Number.isInteger(job?.schemaVersion) && job.schemaVersion > 0
    ? job.schemaVersion
    : LEGACY_JOB_SCHEMA_VERSION;
}

export function isLegacyJob(job) {
  return getJobSchemaVersion(job) === LEGACY_JOB_SCHEMA_VERSION;
}

export function isAssignmentAwareJob(job) {
  return getJobSchemaVersion(job) >= ASSIGNMENT_AWARE_JOB_SCHEMA_VERSION;
}

/**
 * Assignment-aware Jobs may continue building a roster until work starts.
 * Legacy offer behavior remains on its existing singular-cleaner path.
 */
export function canManageAssignmentAwareOffers(job) {
  return (
    isAssignmentAwareJob(job) &&
    ["UNASSIGNED", "OFFERED", "ASSIGNED"].includes(job?.operationalStatus)
  );
}

export function getAssignedCleanerIds(job) {
  if (!isAssignmentAwareJob(job) || !Array.isArray(job?.assignedCleanerIds)) {
    return [];
  }

  return [...new Set(job.assignedCleanerIds.filter((cleanerId) =>
    typeof cleanerId === "string" && cleanerId.trim(),
  ).map((cleanerId) => cleanerId.trim()))];
}

/**
 * Reads stay additive: versionless documents remain legacy records in memory and
 * are never written back merely because they were opened.
 */
export function normalizeJobRecord(data = {}, id) {
  const source = data && typeof data === "object" ? data : {};
  const job = withNormalizedDataProvenance({
    ...source,
    id,
    schemaVersion: getJobSchemaVersion(source),
    checklistContextRevision: getChecklistContextRevision(source),
    serviceType: normalizeServiceType(source.serviceType),
  });
  const clientId = optionalText(source.clientId);
  const guestName = optionalText(source.guestName);

  if (clientId) {
    job.clientId = clientId;
  } else {
    delete job.clientId;
  }

  if (guestName) {
    job.guestName = guestName;
  } else {
    delete job.guestName;
  }

  return job;
}

/** Fields in one order, so that two copies of a record read the same. Timestamps and dates write their value. */
function recordContent(record) {
  return JSON.stringify(record, (_key, value) => (value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([first], [second]) => (first < second ? -1 : 1)))
    : value));
}

/** Two copies of the same Job, with nothing changed between them. */
export function isSameJobRecord(first, second) {
  return first?.id === second?.id && recordContent(first) === recordContent(second);
}

export function buildCurrentJobCreateData({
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
  serviceType = defaultServiceType,
  requiredCleanerCount = 1,
}) {
  const normalizedGuestName = optionalText(guestName);
  const normalizedScheduledStart = optionalText(scheduledStart);
  const normalizedClientPrice = optionalJobPrice(clientPrice);
  const normalizedCleanerPayout = optionalJobPrice(cleanerPayout);

  if (normalizedGuestName.length > maximumGuestNameLength) {
    throw new Error("Guest name is too long.");
  }

  if (normalizedClientPrice === null || normalizedCleanerPayout === null) {
    throw new Error("Job prices must be non-negative numbers.");
  }

  const job = {
    ...jobPriceSnapshot({ clientPrice: normalizedClientPrice, cleanerPayout: normalizedCleanerPayout, billing, pay }),
    organizationId,
    propertyId,
    propertyName,
    clientName,
    scheduledDate,
    notes,
    serviceType: validateServiceType(serviceType),
    operationalStatus: "UNASSIGNED",
    schemaVersion: CURRENT_JOB_SCHEMA_VERSION,
    checklistContextRevision: 0,
    assignedCleanerIds: [],
    dataProvenance: "REAL",
  };

  const normalizedClientId = optionalText(clientId);

  if (normalizedClientId) {
    job.clientId = normalizedClientId;
  }

  if (normalizedScheduledStart) {
    job.scheduledStart = normalizedScheduledStart;
  }

  if (normalizedGuestName) {
    job.guestName = normalizedGuestName;
  }

  if (requiredCleanerCount !== 1) {
    if (!Number.isInteger(requiredCleanerCount) || requiredCleanerCount < 1 || requiredCleanerCount > 10) {
      throw new Error("The number of cleaners must be between 1 and 10.");
    }
    job.requiredCleanerCount = requiredCleanerCount;
  }

  return job;
}
