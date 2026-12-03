import { getAuth } from "firebase-admin/auth";
import { HttpsError } from "firebase-functions/v2/https";
import { startDemoCleanerSession as startDemoCleanerSessionService, startDemoVisit as startDemoVisitService } from "../demoCompany.js";
import { db } from "../runtime/firebase.js";
import { organizationIdForRequest } from "../runtime/organization.js";

/** Unauthenticated by design: it serves only the configured demo company. */
export async function startDemoVisit() {
  return startDemoVisitService(db, { auth: getAuth() });
}

export async function startDemoCleanerSession(request) {
  if (!request.auth?.uid || request.auth.token?.firebase?.sign_in_provider === "anonymous") {
    throw new HttpsError("unauthenticated", "A non-anonymous account is required.");
  }
  return startDemoCleanerSessionService(db, {
    auth: getAuth(), organizationId: organizationIdForRequest(request), actorUid: request.auth.uid,
  });
}
