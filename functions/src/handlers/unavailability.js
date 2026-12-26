import { cleanerUnavailabilityForRequest } from "../cleanerUnavailability.js";
import { db } from "../runtime/firebase.js";
import { organizationIdForRequest } from "../runtime/organization.js";

export function listMyUnavailability(request) {
  return cleanerUnavailabilityForRequest(db, { organizationId: organizationIdForRequest(request), request, role: "CLEANER", action: "list" });
}

export function setMyUnavailability(request) {
  return cleanerUnavailabilityForRequest(db, { organizationId: organizationIdForRequest(request), request, role: "CLEANER", action: "set" });
}

export function removeMyUnavailability(request) {
  return cleanerUnavailabilityForRequest(db, { organizationId: organizationIdForRequest(request), request, role: "CLEANER", action: "remove" });
}

export function setCleanerUnavailability(request) {
  return cleanerUnavailabilityForRequest(db, { organizationId: organizationIdForRequest(request), request, role: "MANAGER", action: "set" });
}

export function removeCleanerUnavailability(request) {
  return cleanerUnavailabilityForRequest(db, { organizationId: organizationIdForRequest(request), request, role: "MANAGER", action: "remove" });
}
