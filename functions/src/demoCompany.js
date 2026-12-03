import { randomBytes } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { rebuildCleanerAgenda } from "./cleanerAgenda.js";
import {
  cleanerAccountUid,
  cleanerHubAccessCollection,
  cleanerSessionIds,
  eligibleCleaner,
  isActiveCleanerMembership,
} from "./cleanerHubAccess.js";
import { isActiveManagerMembership } from "./managerAuthorization.js";
import { defaultOrganizationId } from "./runtime/organization.js";

/**
 * The public demonstration company.
 *
 * Only one organization can be the demo, and only the server configuration
 * names it (DEMO_ORGANIZATION_ID): no request can point these Functions at
 * another company. The organization document must also carry `demo: true`,
 * which only the seed writes. Without both, every call here is refused.
 *
 * A visitor never shares an account: each visit gets a throwaway manager
 * account, so changing its password or e-mail, or deleting it, touches only
 * that visit. The reset removes every visitor account.
 */

export const demoVisitsPerHour = 120;
export const demoVisitorUidPrefix = "demo-visitor-";
const demoPhoneSessions = 8;
const organizationIdPattern = /^[a-z0-9][a-z0-9-]{2,62}$/;
const unavailable = () => new HttpsError("failed-precondition", "The demo is not available.");

/** The configured demo organization, or null when there is none. */
export function configuredDemoOrganizationId(env = process.env) {
  const value = String(env?.DEMO_ORGANIZATION_ID || "").trim();
  return organizationIdPattern.test(value) && value !== defaultOrganizationId ? value : null;
}

function hourKey(date) {
  return date.toISOString().slice(0, 13).replace(/[^0-9]/g, "");
}

async function demoOrganization(database, organizationId) {
  if (!organizationId) throw unavailable();
  const snapshot = await database.doc(`organizations/${organizationId}`).get();
  if (snapshot.data()?.demo !== true) throw unavailable();
  return snapshot.data();
}

/**
 * Public entry: opens one visit as a new, throwaway manager of the demo company.
 * A global hourly cap bounds how many accounts the endpoint can create.
 */
export async function startDemoVisit(database, {
  auth, organizationId = configuredDemoOrganizationId(), now = () => new Date(), uid = `${demoVisitorUidPrefix}${randomBytes(12).toString("hex")}`,
}) {
  await demoOrganization(database, organizationId);
  const counterRef = database.doc(`organizations/${organizationId}/demoVisits/${hourKey(now())}`);
  const memberRef = database.doc(`organizations/${organizationId}/members/${uid}`);
  await database.runTransaction(async (transaction) => {
    const [counter, member] = await Promise.all([transaction.get(counterRef), transaction.get(memberRef)]);
    const count = Number(counter.data()?.count) || 0;
    if (count >= demoVisitsPerHour) throw new HttpsError("resource-exhausted", "The demo is busy. Try again later.");
    if (member.exists) throw unavailable();
    transaction.set(counterRef, { count: count + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.set(memberRef, {
      role: "MANAGER",
      active: true,
      organizationId,
      demoVisitor: true,
      displayName: "Demo visitor",
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { token: await auth.createCustomToken(uid, { organizationId, demoVisitor: true }) };
}

/**
 * The cleaner phone beside a demo manager's screen. A manager of the demo
 * company gets a session for the company's demo cleaner without an access
 * code. Sessions are added, never replaced, so visitors do not sign each other
 * out; the oldest is dropped past the cap.
 */
export async function startDemoCleanerSession(database, {
  auth, organizationId, actorUid, configured = configuredDemoOrganizationId(), rebuild = rebuildCleanerAgenda,
}) {
  if (!configured || organizationId !== configured) throw unavailable();
  const organization = await demoOrganization(database, organizationId);
  const manager = await database.doc(`organizations/${organizationId}/members/${actorUid}`).get();
  if (!isActiveManagerMembership(manager.data())) {
    throw new HttpsError("permission-denied", "Active organization manager access is required.");
  }
  const cleanerId = organization.demoPhoneCleanerId;
  if (typeof cleanerId !== "string" || !cleanerId || cleanerId.includes("/")) throw unavailable();
  const cleanerRef = database.doc(`organizations/${organizationId}/cleaners/${cleanerId}`);
  const cleaner = (await cleanerRef.get()).data();
  if (!eligibleCleaner(cleaner)) throw unavailable();

  const uid = cleanerAccountUid(organizationId, cleanerId);
  const memberRef = database.doc(`organizations/${organizationId}/members/${uid}`);
  const accessRef = database.doc(`organizations/${organizationId}/${cleanerHubAccessCollection}/${cleanerId}`);
  const sessionId = randomBytes(16).toString("hex");
  const token = await auth.createCustomToken(uid, { cleanerHub: { organizationId, cleanerId, sessionId } });
  await rebuild(database, { organizationId, cleanerId });

  await database.runTransaction(async (transaction) => {
    const member = await transaction.get(memberRef);
    const current = member.data();
    if (member.exists && (current.role !== "CLEANER" || current.cleanerId !== cleanerId)) throw unavailable();
    const kept = isActiveCleanerMembership(current) && current.organizationId === organizationId
      ? cleanerSessionIds(current).slice(-(demoPhoneSessions - 1)) : [];
    const sessionIds = [...kept, sessionId];
    transaction.set(memberRef, {
      organizationId,
      role: "CLEANER",
      active: true,
      cleanerId,
      sessionId: kept.includes(current?.sessionId) ? current.sessionId : sessionId,
      sessionIds,
      displayName: String(cleaner.name || "").trim().split(/\s+/)[0]?.slice(0, 40) || null,
      preferredLanguage: ["pt", "en", "es"].includes(cleaner.preferredLanguage) ? cleaner.preferredLanguage : null,
      linkedVia: "DEMO_PHONE",
      linkedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(accessRef, {
      organizationId, cleanerId, active: true, revokedAt: null, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
  return { token, ownerClientId: typeof organization.demoOwnerClientId === "string" ? organization.demoOwnerClientId : null };
}
