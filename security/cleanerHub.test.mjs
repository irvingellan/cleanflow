import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";

// Cleaner Hub V1 boundary tests against isolated local emulators only.
const expected = {
  GCLOUD_PROJECT: "demo-cleanflow",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:18180",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:19180",
};
for (const [name, value] of Object.entries(expected)) {
  assert.equal(process.env[name], value, `Cleaner Hub security tests require local ${name}`);
}
process.env.AUTOMATIC_OFFERS_MODE = "enabled";

const { initializeApp } = await import("firebase-admin/app");
initializeApp({ projectId: "demo-cleanflow" });
const { FieldValue, getFirestore, Timestamp } = await import("firebase-admin/firestore");
const { deleteField, serverTimestamp } = await import("firebase/firestore");
const functionsIndex = await import("../functions/src/index.js");
// index.js only declares Functions; the Functions Admin app starts with the runtime module.
await import("../functions/src/runtime/firebase.js");
const {
  assignCleanerDirectly,
  createAutomaticJobOffers,
  createChecklistRun,
  createManualReplacementOffer,
  issueChecklistCapability,
  issueCleanerAccessCode,
  listNotificationInbox,
  listMyUnavailability,
  setMyUnavailability,
  removeMyUnavailability,
  setCleanerUnavailability,
  removeCleanerUnavailability,
  openMyChecklist,
  openNotificationInboxItem,
  redeemCleanerAccessCode,
  removeAutomaticCleanerAssignment,
  getMyJobAccess,
  remindUnansweredOffers,
  rescheduleJob,
  respondToMyOffer,
  respondToMyReschedule,
  revokeCleanerHubAccess,
  submitChecklistRunForReview,
} = functionsIndex;
const { addCalendarDays, localDateKey } = await import("../functions/src/managerReminders.js");
const { rebuildCleanerAgenda, syncCleanerAgendaForJob } = await import("../functions/src/cleanerAgenda.js");
const { remindUnansweredOffersForManager } = await import("../functions/src/offerReminders.js");
const { recordCleanerJobInboxEvents, recordCleanerOfferInboxEvent } = await import("../functions/src/cleanerNotificationEvents.js");
const { cleanerAccountUid, hashCleanerAccessCode, normalizeCleanerAccessCode, redeemCleanerAccessCode: redeemAccessCode } = await import("../functions/src/cleanerHubAccess.js");

const admin = getFirestore();
const functionDatabase = createRequire(new URL("../functions/src/index.js", import.meta.url))(
  "firebase-admin/firestore",
).getFirestore();
const org = "cleanflow-demo";
const root = `organizations/${org}`;
const uidA = cleanerAccountUid(org, "cleaner-a");
const uidB = cleanerAccountUid(org, "cleaner-b");
const uidC = cleanerAccountUid(org, "cleaner-c");
const hubClaimsByUid = new Map();
let environment;

function managerRequest(data) {
  return { auth: { uid: "manager", token: { firebase: { sign_in_provider: "password" } } }, data };
}
function decodeToken(token) {
  return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
}
function cleanerToken(uid, cleanerHub = hubClaimsByUid.get(uid)) {
  return { firebase: { sign_in_provider: "custom" }, ...(cleanerHub && { cleanerHub }) };
}
function cleanerRequest(uid, data, claims) {
  return { auth: { uid, token: cleanerToken(uid, claims) }, data };
}
function cleanerDb(uid, claims) {
  return environment.authenticatedContext(uid, cleanerToken(uid, claims)).firestore();
}
async function signInWithCodeToken(token) {
  const response = await fetch("http://127.0.0.1:19180/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=synthetic", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, returnSecureToken: true }),
  });
  assert.equal(response.status, 200);
  return response.json();
}
async function readAgendaWithToken(idToken, entryId) {
  const response = await fetch(`http://127.0.0.1:18180/v1/projects/demo-cleanflow/databases/(default)/documents/${root}/cleanerAgenda/${entryId}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  await response.text();
  return response.status;
}
async function refreshIdToken(refreshToken) {
  const response = await fetch("http://127.0.0.1:19180/securetoken.googleapis.com/v1/token?key=synthetic", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
  });
  assert.equal(response.status, 200);
  return (await response.json()).id_token;
}
function publicResponse() {
  return {
    code: 200,
    set() {},
    status(code) { this.code = code; return this; },
    json(data) { this.body = data; return this; },
    send(data) { this.body = data; return this; },
  };
}
async function readPublicChecklist(token) {
  const response = publicResponse();
  await functionsIndex.publicChecklist({ method: "GET", query: { token }, get() { return undefined; } }, response);
  return response;
}
async function requestPublicOffer(method, token, data) {
  const response = publicResponse();
  await functionsIndex.publicOffer({ method, query: { token }, body: { token, ...data } }, response);
  return response;
}
function dateKey(days) {
  return addCalendarDays(localDateKey(new Date()), days);
}
async function sync(jobId, orgId = org) {
  // Stands in for the three Firestore triggers; the E2E suite runs the real ones.
  return syncCleanerAgendaForJob(functionDatabase, { organizationId: orgId, jobId });
}
async function link(cleanerId) {
  const { code } = await issueCleanerAccessCode.run(managerRequest({ cleanerId }));
  const { token } = await redeemCleanerAccessCode.run({ data: { code } });
  hubClaimsByUid.set(cleanerAccountUid(org, cleanerId), decodeToken(token).claims.cleanerHub);
  return { code, token };
}
async function agendaFor(cleanerId) {
  const snapshot = await admin.collection(`${root}/cleanerAgenda`).where("cleanerId", "==", cleanerId).get();
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}
async function createJob(jobId, extra = {}) {
  await admin.doc(`${root}/jobs/${jobId}`).set({
    organizationId: org,
    schemaVersion: 2,
    propertyId: "property",
    propertyName: "Maple Example House",
    clientName: "Synthetic Client",
    clientPrice: 250,
    cleanerPayout: 150,
    notes: "synthetic-job-instructions",
    guestName: "private-guest",
    scheduledDate: dateKey(3),
    scheduledStart: "10:30",
    operationalStatus: "UNASSIGNED",
    assignedCleanerIds: [],
    checklistContextRevision: 0,
    ...extra,
  });
}

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-cleanflow",
    firestore: { host: "127.0.0.1", port: 18180, rules: await readFile("firestore.rules", "utf8") },
  });
});
after(async () => { await environment?.cleanup(); });

beforeEach(async () => {
  hubClaimsByUid.clear();
  await environment.clearFirestore();
  await fetch("http://127.0.0.1:19180/emulator/v1/projects/demo-cleanflow/accounts", { method: "DELETE" });
  const batch = admin.batch();
  batch.set(admin.doc(`${root}/members/manager`), { role: "MANAGER", active: true });
  batch.set(admin.doc(`${root}/properties/property`), {
    organizationId: org, name: "Maple Example House", keyCodeInfo: "private-door-code", accessInstructions: "private-access",
  });
  for (const [id, name] of [["cleaner-a", "Ana Example"], ["cleaner-b", "Bia Example"], ["cleaner-c", "Cris Example"]]) {
    batch.set(admin.doc(`${root}/cleaners/${id}`), { organizationId: org, name, active: true, preferredLanguage: "pt" });
  }
  batch.set(admin.doc(`${root}/cleaners/archived`), { organizationId: org, name: "Old Example", active: true, archivedAt: Timestamp.now() });
  batch.set(admin.doc("organizations/other-org/members/other-manager"), { role: "MANAGER", active: true });
  batch.set(admin.doc("organizations/other-org/jobs/other-job"), {
    organizationId: "other-org", schemaVersion: 2, propertyName: "Other Org House", scheduledDate: dateKey(1),
    operationalStatus: "ASSIGNED", assignedCleanerIds: ["cleaner-a"],
  });
  await batch.commit();
});

test("cleaners and managers maintain availability blocks without changing assigned Jobs", async () => {
  await link("cleaner-a");
  await link("cleaner-b");
  const jobId = "blocked-date-job";
  await createJob(jobId);
  await assignCleanerDirectly.run(managerRequest({ jobId, cleanerId: "cleaner-a" }));
  const job = admin.doc(`${root}/jobs/${jobId}`);
  const before = (await job.get()).data();
  const blocks = admin.collection(`${root}/cleanerUnavailability`);
  const days = { startDate: dateKey(3), endDate: dateKey(5) };
  const timed = { startDate: dateKey(6), endDate: dateKey(6), startTime: "08:30", endTime: "11:15" };
  const { block: own } = await setMyUnavailability.run(cleanerRequest(uidA, days));
  assert.deepEqual(own, { ...days, id: own.id, createdBy: "CLEANER" });
  assert.match(own.id, /^[a-f0-9]{64}$/);
  const stored = (await blocks.doc(own.id).get()).data();
  assert.deepEqual(Object.keys(stored).sort(), ["cleanerId", "createdAt", "createdBy", "endDate", "organizationId", "startDate"]);
  assert.deepEqual([stored.cleanerId, stored.organizationId, stored.createdBy], ["cleaner-a", org, "CLEANER"]);
  assert.ok(stored.createdAt.toMillis() > 0);
  assert.deepEqual(await setCleanerUnavailability.run(managerRequest({ ...days, cleanerId: "cleaner-a" })), { block: own });
  const { block: managed } = await setCleanerUnavailability.run(managerRequest({ ...timed, cleanerId: "cleaner-a" }));
  assert.deepEqual(managed, { ...timed, id: managed.id, createdBy: "MANAGER" });
  const storedTimed = (await blocks.doc(managed.id).get()).data();
  assert.deepEqual(Object.keys(storedTimed).sort(), ["cleanerId", "createdAt", "createdBy", "endDate", "endTime", "organizationId", "startDate", "startTime"]);
  const listed = await listMyUnavailability.run(cleanerRequest(uidA, {}));
  assert.deepEqual(listed.blocks, [own, managed]);
  assert.deepEqual(await listMyUnavailability.run(cleanerRequest(uidB, {})), { blocks: [] });
  await assertFails(cleanerDb(uidA).doc(blocks.doc(own.id).path).get());
  await assertFails(cleanerDb(uidB).doc(blocks.doc(own.id).path).get());
  assert.deepEqual(await removeMyUnavailability.run(cleanerRequest(uidB, { blockId: own.id })), { removed: false });
  assert.deepEqual(await removeCleanerUnavailability.run(managerRequest({ cleanerId: "cleaner-b", blockId: own.id })), { removed: false });
  assert.deepEqual((await blocks.doc(own.id).get()).data(), stored);
  assert.deepEqual(await removeCleanerUnavailability.run(managerRequest({ cleanerId: "cleaner-a", blockId: own.id })), { removed: true });
  assert.deepEqual(await removeMyUnavailability.run(cleanerRequest(uidA, { blockId: managed.id })), { removed: true });
  assert.deepEqual(await listMyUnavailability.run(cleanerRequest(uidA, {})), { blocks: [] });
  assert.deepEqual((await job.get()).data(), before);
  assert.equal((await job.collection("assignments").where("isActive", "==", true).get()).size, 1);
});

test("a cleaner who already has a service on a day talks to the manager instead of saving time off", async () => {
  await link("cleaner-a");
  await link("cleaner-b");
  const jobId = "time-off-job";
  await createJob(jobId);
  await assignCleanerDirectly.run(managerRequest({ jobId, cleanerId: "cleaner-a" }));
  await sync(jobId);
  const blocks = admin.collection(`${root}/cleanerUnavailability`);
  const refused = error => error.code === "failed-precondition" && error.details?.reason === "assigned-service" && error.details.count === 1;
  const only = days => ({ startDate: dateKey(days), endDate: dateKey(days) });
  for (const period of [only(3), { startDate: dateKey(1), endDate: dateKey(5) }, { ...only(3), startTime: "06:00", endTime: "07:00" }]) {
    await assert.rejects(setMyUnavailability.run(cleanerRequest(uidA, period)), refused);
  }
  assert.equal((await blocks.get()).size, 0);
  // Free days, a teammate and the manager are not held by it.
  assert.equal((await setMyUnavailability.run(cleanerRequest(uidA, only(4)))).block.createdBy, "CLEANER");
  assert.equal((await setMyUnavailability.run(cleanerRequest(uidB, only(3)))).block.createdBy, "CLEANER");
  assert.equal((await setCleanerUnavailability.run(managerRequest({ ...only(3), cleanerId: "cleaner-a" }))).block.createdBy, "MANAGER");
  // Once the service is with somebody else, the days are free again.
  await admin.doc(`${root}/jobs/${jobId}`).update({ assignedCleanerIds: ["cleaner-c"] });
  await sync(jobId);
  assert.equal((await setMyUnavailability.run(cleanerRequest(uidA, { startDate: dateKey(1), endDate: dateKey(5) }))).block.createdBy, "CLEANER");
});

test("the manager can maintain periods for an inactive profile while cleaner access stays revoked", async () => {
  await link("cleaner-a");
  await admin.doc(root + "/cleaners/cleaner-a").update({ active: false });
  const days = { startDate: dateKey(3), endDate: dateKey(3) };
  const { block } = await setCleanerUnavailability.run(managerRequest({ ...days, cleanerId: "cleaner-a" }));
  assert.equal(block.createdBy, "MANAGER");
  await assert.rejects(listMyUnavailability.run(cleanerRequest(uidA, {})), { code: "permission-denied" });
  await assert.rejects(setMyUnavailability.run(cleanerRequest(uidA, days)), { code: "permission-denied" });
  await assert.rejects(removeMyUnavailability.run(cleanerRequest(uidA, { blockId: block.id })), { code: "permission-denied" });
  assert.deepEqual(await removeCleanerUnavailability.run(managerRequest({ cleanerId: "cleaner-a", blockId: block.id })), { removed: true });
});

test("availability calls enforce organization, session and exact input fields", async () => {
  await link("cleaner-a");
  const days = { startDate: dateKey(2), endDate: dateKey(2) };
  const forManager = { ...days, cleanerId: "cleaner-a" };
  const foreignManager = { ...managerRequest(forManager), auth: { uid: "other-manager", token: managerRequest().auth.token } };
  await assert.rejects(setCleanerUnavailability.run(foreignManager), { code: "permission-denied" });
  await admin.doc("organizations/other-org/cleaners/foreign-only").set({ organizationId: "other-org", active: true });
  await assert.rejects(setCleanerUnavailability.run(managerRequest({ ...days, cleanerId: "foreign-only" })), { code: "permission-denied" });
  await assert.rejects(setCleanerUnavailability.run(cleanerRequest(uidA, forManager)), { code: "permission-denied" });
  await assert.rejects(setMyUnavailability.run(cleanerRequest(uidA, days, { ...hubClaimsByUid.get(uidA), organizationId: "other-org" })),
    { code: "permission-denied" });
  await assert.rejects(listMyUnavailability.run({ data: {} }), { code: "unauthenticated" });
  for (const target of [listMyUnavailability, setMyUnavailability]) {
    await assert.rejects(target.run(cleanerRequest(uidA, { ...(target === setMyUnavailability ? days : {}), cleanerId: "cleaner-b" })),
      { code: "invalid-argument" });
  }
  await assert.rejects(setMyUnavailability.run(cleanerRequest(uidA, { ...days, reason: "synthetic" })), { code: "invalid-argument" });
  await assert.rejects(setCleanerUnavailability.run(managerRequest({ ...forManager, note: "synthetic" })), { code: "invalid-argument" });
  for (const invalid of [
    { startDate: "2101-02-29", endDate: "2101-03-01" },
    { startDate: dateKey(2), endDate: dateKey(1) },
    { startDate: dateKey(-3), endDate: dateKey(-1) },
    { startDate: dateKey(1), endDate: dateKey(367) },
    { startDate: dateKey(2), endDate: dateKey(3), startTime: "08:00", endTime: "09:00" },
    { ...days, startTime: "08:00" }, { ...days, startTime: "12:00", endTime: "09:00" },
  ]) {
    await assert.rejects(setMyUnavailability.run(cleanerRequest(uidA, invalid)), { code: "invalid-argument" });
  }
  assert.deepEqual(await listMyUnavailability.run(cleanerRequest(uidA, {})), { blocks: [] });
  const { block } = await setMyUnavailability.run(cleanerRequest(uidA, days));
  const remove = { blockId: block.id };
  await assert.rejects(removeMyUnavailability.run(cleanerRequest(uidA, { ...remove, cleanerId: "cleaner-b" })), { code: "invalid-argument" });
  await assert.rejects(removeCleanerUnavailability.run(managerRequest({ ...remove, cleanerId: "cleaner-a", reason: "synthetic" })),
    { code: "invalid-argument" });
  await assert.rejects(removeMyUnavailability.run(cleanerRequest(uidA, { ...remove, reason: "synthetic" })), { code: "invalid-argument" });
  await assert.rejects(removeCleanerUnavailability.run({ ...foreignManager, data: { ...remove, cleanerId: "cleaner-a" } }),
    { code: "permission-denied" });
  await revokeCleanerHubAccess.run(managerRequest({ cleanerId: "cleaner-a" }));
  for (const [action, payload] of [[listMyUnavailability, {}], [setMyUnavailability, days], [removeMyUnavailability, remove]]) {
    await assert.rejects(action.run(cleanerRequest(uidA, payload)), { code: "permission-denied" });
  }
  assert.equal((await admin.doc(`${root}/cleanerUnavailability/${block.id}`).get()).exists, true);
});

test("concurrent cleaner and manager writes cannot exceed the thirty-block limit", async () => {
  await link("cleaner-a");
  const period = day => ({ startDate: dateKey(day), endDate: dateKey(day) });
  const add = day => setMyUnavailability.run(cleanerRequest(uidA, period(day)));
  await admin.doc(`${root}/cleanerUnavailability/expired`).set({
    organizationId: org, cleanerId: "cleaner-a", ...period(-2), createdBy: "CLEANER", createdAt: Timestamp.now(),
  });
  await admin.doc(`${root}/cleanerUnavailability/mismatched-organization`).set({
    organizationId: "other-org", cleanerId: "cleaner-a", ...period(1), createdBy: "MANAGER", createdAt: Timestamp.now(),
  });
  for (let day = 1; day <= 29; day += 1) await add(day);
  const results = await Promise.allSettled([
    add(30), setCleanerUnavailability.run(managerRequest({ cleanerId: "cleaner-a", ...period(31) })),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.deepEqual(results.filter(result => result.status === "rejected").map(result => result.reason.code), ["resource-exhausted"]);
  const { blocks } = await listMyUnavailability.run(cleanerRequest(uidA, {}));
  assert.equal(blocks.length, 30);
  assert.ok(!blocks.some(block => ["expired", "mismatched-organization"].includes(block.id)));
  const first = blocks.find(block => block.startDate === dateKey(1));
  assert.deepEqual(await add(1), { block: first });
  await removeMyUnavailability.run(cleanerRequest(uidA, { blockId: first.id }));
  await add(32);
  assert.equal((await listMyUnavailability.run(cleanerRequest(uidA, {}))).blocks.length, 30);
});

test("manager-issued code links one CLEANER account once; code is hashed and single-use", async () => {
  await assert.rejects(issueCleanerAccessCode.run(cleanerRequest(uidA, { cleanerId: "cleaner-a" })), { code: "permission-denied" });
  await assert.rejects(issueCleanerAccessCode.run({ data: { cleanerId: "cleaner-a" } }), { code: "unauthenticated" });
  await assert.rejects(issueCleanerAccessCode.run(managerRequest({ cleanerId: "archived" })), { code: "failed-precondition" });

  const { code, expiresAt } = await issueCleanerAccessCode.run(managerRequest({ cleanerId: "cleaner-a" }));
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(new Date(expiresAt).getTime() > Date.now() + 70 * 3600 * 1000);
  const raw = code.replaceAll("-", "");
  const stored = await admin.collection("cleanerAccessCodes").get();
  assert.equal(stored.size, 1);
  assert.equal(stored.docs[0].id, hashCleanerAccessCode(raw));
  assert.ok(!JSON.stringify(stored.docs[0].data()).includes(raw));

  const { token } = await redeemCleanerAccessCode.run({ data: { code: code.toLowerCase().replaceAll("-", " ") } });
  assert.equal(typeof token, "string");
  const member = (await admin.doc(`${root}/members/${uidA}`).get()).data();
  assert.deepEqual(
    { role: member.role, active: member.active, cleanerId: member.cleanerId, displayName: member.displayName },
    { role: "CLEANER", active: true, cleanerId: "cleaner-a", displayName: "Ana" },
  );
  const session = await signInWithCodeToken(token);
  assert.ok(session.idToken && session.refreshToken);
  const claims = decodeToken(session.idToken);
  assert.equal(claims.user_id, uidA);
  assert.match(member.sessionId, /^[a-f0-9]{32}$/);
  assert.deepEqual(claims.cleanerHub, { organizationId: org, cleanerId: "cleaner-a", sessionId: member.sessionId });

  await assert.rejects(redeemCleanerAccessCode.run({ data: { code } }), { code: "failed-precondition" });
  await assert.rejects(redeemCleanerAccessCode.run({ data: { code: "AAAA-BBBB-CCCC" } }), { code: "failed-precondition" });
  // A new code replaces the earlier one and only one concurrent redemption wins.
  const first = await issueCleanerAccessCode.run(managerRequest({ cleanerId: "cleaner-b" }));
  const second = await issueCleanerAccessCode.run(managerRequest({ cleanerId: "cleaner-b" }));
  await assert.rejects(redeemCleanerAccessCode.run({ data: { code: first.code } }), { code: "failed-precondition" });
  const attempts = await Promise.allSettled([
    redeemCleanerAccessCode.run({ data: { code: second.code } }),
    redeemCleanerAccessCode.run({ data: { code: second.code } }),
  ]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
  assert.equal(attempts.find(({ status }) => status === "rejected").reason.code, "failed-precondition");
});

test("expired codes and codes for deactivated cleaners never link", async () => {
  const { code } = await issueCleanerAccessCode.run(managerRequest({ cleanerId: "cleaner-a" }));
  const reference = admin.doc(`cleanerAccessCodes/${hashCleanerAccessCode(code.replaceAll("-", ""))}`);
  await reference.update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
  await assert.rejects(redeemCleanerAccessCode.run({ data: { code } }), { code: "failed-precondition" });
  await reference.update({ expiresAt: null });
  await assert.rejects(redeemCleanerAccessCode.run({ data: { code } }), { code: "failed-precondition" });
  const fresh = await issueCleanerAccessCode.run(managerRequest({ cleanerId: "cleaner-a" }));
  await admin.doc(`${root}/cleaners/cleaner-a`).update({ active: false });
  await assert.rejects(redeemCleanerAccessCode.run({ data: { code: fresh.code } }), { code: "failed-precondition" });
  assert.equal((await admin.doc(`${root}/members/${uidA}`).get()).exists, false);
});

test("assignment through the real manager callable appears only in that cleaner's agenda, without private fields", async () => {
  await createJob("job-a", { requiredCleanerCount: 2, cleanerPayout: 153.75 });
  await createJob("job-b", { propertyName: "Birch Example Flat", scheduledStart: "14:00" });
  await link("cleaner-a");
  await link("cleaner-b");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-a", cleanerId: "cleaner-a" }));
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-b", cleanerId: "cleaner-b" }));
  await sync("job-a");
  await sync("job-b");

  const dbA = cleanerDb(uidA);
  const mine = await assertSucceeds(dbA.collection(`${root}/cleanerAgenda`).where("cleanerId", "==", "cleaner-a").get());
  const entries = mine.docs.map((doc) => doc.data()).filter((entry) => entry.kind === "ASSIGNED");
  assert.equal(entries.length, 1);
  assert.deepEqual(
    { jobId: entries[0].jobId, propertyName: entries[0].propertyName, scheduledDate: entries[0].scheduledDate, scheduledStart: entries[0].scheduledStart, jobStatus: entries[0].jobStatus },
    { jobId: "job-a", propertyName: "Maple Example House", scheduledDate: dateKey(3), scheduledStart: "10:30", jobStatus: "ASSIGNED" },
  );
  const serialized = JSON.stringify(mine.docs.map((doc) => doc.data()));
  for (const secret of ["clientPrice", "cleanerPayout", "fixedHousePay", "totalCents", "153.75", "private-", "Synthetic Client", "Bia", "cleaner-b", "Birch"]) {
    assert.ok(!serialized.includes(secret), `agenda must not expose ${secret}`);
  }

  assert.equal(entries[0].notes, "synthetic-job-instructions");
  assert.equal(entries[0].offeredCompensation, 76.88);
  assert.equal(entries[0].offeredPayEstimated, true);
  assert.equal(entries[0].offeredFirstSlotExtraCents, undefined);

  // Cleaner B cannot list or read A's entries; neither can query without the filter.
  const dbB = cleanerDb(uidB);
  await assertFails(dbB.collection(`${root}/cleanerAgenda`).where("cleanerId", "==", "cleaner-a").get());
  await assertFails(dbB.doc(`${root}/cleanerAgenda/cleaner-a__job-a`).get());
  await assertFails(dbB.collection(`${root}/cleanerAgenda`).get());
  const bEntries = await assertSucceeds(dbB.collection(`${root}/cleanerAgenda`).where("cleanerId", "==", "cleaner-b").get());
  assert.ok(bEntries.docs.every((doc) => doc.data().jobId !== "job-a"));

  // No manager data paths open up for a cleaner account.
  for (const path of ["jobs/job-a", "properties/property", "cleaners/cleaner-a", "jobs/job-a/assignments/x", "cleanerHubAccess/cleaner-a", `members/${uidB}`]) {
    await assertFails(dbA.doc(`${root}/${path}`).get());
  }
  await assertFails(dbA.collection(`${root}/jobs`).get());
  await assertFails(dbA.doc(`${root}/cleanerAgenda/cleaner-a__job-a`).update({ scheduledStart: "09:00" }));
  await assertFails(dbA.collection(`${root}/cleanerAgenda`).doc("forged").set({ organizationId: org, cleanerId: "cleaner-a" }));
  await assertSucceeds(dbA.doc(`${root}/members/${uidA}`).get());
  const entry = `${root}/cleanerAgenda/cleaner-a__job-a`;
  const claims = hubClaimsByUid.get(uidA);
  await assertFails(cleanerDb(uidA, null).doc(entry).get());
  await assertFails(cleanerDb(uidA, { ...claims, organizationId: "other-org" }).doc(entry).get());
  await assertFails(cleanerDb(uidA, { ...claims, cleanerId: "cleaner-b" }).doc(entry).get());

  await admin.doc(`${root}/cleaners/cleaner-a`).update({ active: false });
  await assertFails(dbA.doc(entry).get());
  await assert.rejects(openMyChecklist.run(cleanerRequest(uidA, { jobId: "job-a" })), { code: "permission-denied" });
});

test("complete agenda keeps more than seven assignments across months, including rebuild and removals", async () => {
  const ids = Array.from({ length: 10 }, (_, index) => `scheduled-${index}`);
  for (const [index, jobId] of ids.entries()) {
    await createJob(jobId, { scheduledDate: dateKey(2 + index * 32) });
    await assignCleanerDirectly.run(managerRequest({ jobId, cleanerId: "cleaner-a" }));
    await sync(jobId);
  }
  await createJob("other-cleaner");
  await assignCleanerDirectly.run(managerRequest({ jobId: "other-cleaner", cleanerId: "cleaner-b" }));
  await sync("other-cleaner");
  // Redeeming a code exercises the real projection rebuild, without a date or row cap.
  await admin.collection(`${root}/cleanerAgenda`).get().then((snapshot) => Promise.all(snapshot.docs.map((doc) => doc.ref.delete())));
  await link("cleaner-a");
  const own = cleanerDb(uidA).collection(`${root}/cleanerAgenda`).where("cleanerId", "==", "cleaner-a");
  const entries = (await assertSucceeds(own.get())).docs.map((doc) => doc.data()).filter((entry) => entry.kind === "ASSIGNED");
  assert.deepEqual(entries.map((entry) => entry.jobId).sort(), [...ids].sort());
  assert.ok(new Set(entries.map((entry) => entry.scheduledDate.slice(0, 7))).size > 2);
  assert.ok(!JSON.stringify(entries).includes("private-"));
  await assertFails(cleanerDb(uidA).collection(`${root}/cleanerAgenda`).where("cleanerId", "==", "cleaner-b").get());
  await admin.doc(`${root}/jobs/${ids[0]}`).update({ archivedAt: Timestamp.now(), archivedBy: "manager" });
  await admin.doc(`${root}/jobs/${ids[1]}`).update({ assignedCleanerIds: [], operationalStatus: "UNASSIGNED" });
  await sync(ids[0]);
  await sync(ids[1]);
  // Replayed triggers cannot duplicate or resurrect removed schedule cards.
  await Promise.all(ids.map((jobId) => sync(jobId)));
  const remaining = (await assertSucceeds(own.get())).docs.map((doc) => doc.data()).filter((entry) => entry.kind === "ASSIGNED");
  assert.deepEqual(remaining.map((entry) => entry.jobId).sort(), ids.slice(2).sort());
});

test("agenda rebuild bounds completed history and remains retry-safe", async () => {
  const cleanerId = "cleaner-a";
  const jobs = admin.collection(`${root}/jobs`);
  const entries = admin.collection(`${root}/cleanerAgenda`);
  const current = new Date();
  const batch = admin.batch();
  for (let index = 0; index < 200; index++) {
    batch.set(jobs.doc(`historical-${index}`), {
      organizationId: org, schemaVersion: 2, assignedCleanerIds: [cleanerId],
      operationalStatus: "COMPLETED",
      ...(index ? { scheduledDate: dateKey(-46) } : {}),
      completedAt: Timestamp.fromDate(index ? current : new Date(current.getTime() - 60 * 86400000)),
    });
  }
  const expected = Array.from({ length: 10 }, (_, index) => `current-${index}`);
  for (const [index, jobId] of expected.entries()) {
    batch.set(jobs.doc(jobId), {
      organizationId: org, schemaVersion: 2, assignedCleanerIds: [cleanerId],
      operationalStatus: index === 0 ? "IN_PROGRESS" : "COMPLETED",
      ...(index < 8 ? { scheduledDate: dateKey(index === 1 ? -45 : 0) } : {}),
      ...(index === 8 ? { completedAt: Timestamp.fromDate(current) } : {}),
    });
  }
  batch.set(entries.doc(`${cleanerId}__removed`), { organizationId: org, cleanerId, jobId: "removed", jobStatus: "ASSIGNED", kind: "ASSIGNED" });
  batch.set(entries.doc("existing-change"), { organizationId: org, cleanerId, kind: "CHANGE" });
  await batch.commit();

  const { code } = await issueCleanerAccessCode.run(managerRequest({ cleanerId }));
  const accessCode = admin.doc(`cleanerAccessCodes/${hashCleanerAccessCode(normalizeCleanerAccessCode(code))}`);
  await assert.rejects(redeemAccessCode(admin, {
    input: code, auth: { createCustomToken: async () => "synthetic-token" },
    rebuild: async () => { throw new Error("Synthetic rebuild failure."); }, logger: { warn() {} },
  }), { code: "unavailable" });
  assert.equal((await accessCode.get()).data().status, "ACTIVE");

  let active = 0;
  let peak = 0;
  let transactionReads = 0;
  let firstAttemptReads = 0;
  const measured = {
    collection: functionDatabase.collection.bind(functionDatabase),
    runTransaction: async (task) => {
      peak = Math.max(peak, ++active);
      let attempt = 0;
      try {
        return await functionDatabase.runTransaction(transaction => {
          const firstAttempt = ++attempt === 1;
          return task({
            get: reference => {
              transactionReads++;
              if (firstAttempt) firstAttemptReads++;
              return transaction.get(reference);
            },
            set: (...args) => transaction.set(...args),
            delete: (...args) => transaction.delete(...args),
          });
        });
      } finally { active--; }
    },
  };
  const result = await rebuildCleanerAgenda(measured, { organizationId: org, cleanerId, now: () => current });
  console.info("Agenda rebuild fixture", { jobs: result.jobs, firstAttemptReads, transactionReads, peak });
  assert.equal(result.jobs, 11);
  assert.equal(firstAttemptReads, 77);
  assert.equal(peak, 5);
  assert.deepEqual((await agendaFor(cleanerId)).filter(entry => entry.kind === "ASSIGNED").map(entry => entry.jobId).sort(), expected.sort());
  assert.equal((await entries.doc("existing-change").get()).exists, true);
  const signedIn = await redeemCleanerAccessCode.run({ data: { code } });
  assert.ok(signedIn.token);
  assert.equal((await accessCode.get()).data().status, "USED");
  await assert.rejects(redeemCleanerAccessCode.run({ data: { code } }), { code: "failed-precondition" });
});

test("cross-organization: a cleaner of one organization reads nothing in another", async () => {
  await link("cleaner-a");
  const otherJob = admin.doc("organizations/other-org/jobs/other-job");
  await otherJob.update({ notes: "Other organization task" });
  await otherJob.collection("offers").doc("cleaner-a").set({
    cleanerId: "cleaner-a", status: "INTERESTED", offeredCompensation: 73,
  });
  await otherJob.collection("assignments").doc("current").set({
    cleanerId: "cleaner-a", isActive: true, sourceOfferId: "cleaner-a",
  });
  await sync("other-job", "other-org");
  const otherEntries = await admin.collection("organizations/other-org/cleanerAgenda").where("kind", "==", "ASSIGNED").get();
  assert.equal(otherEntries.size, 1);
  assert.deepEqual([otherEntries.docs[0].get("notes"), otherEntries.docs[0].get("offeredCompensation")],
    ["Other organization task", 73]);
  const dbA = cleanerDb(uidA);
  await assertFails(dbA.collection("organizations/other-org/cleanerAgenda").where("cleanerId", "==", "cleaner-a").get());
  await assertFails(dbA.doc(otherEntries.docs[0].ref.path).get());
  await assertFails(dbA.doc("organizations/other-org/jobs/other-job").get());
  // The other organization's manager cannot issue codes for this organization.
  await assert.rejects(issueCleanerAccessCode.run({ auth: { uid: "other-manager", token: { firebase: { sign_in_provider: "password" } } }, data: { cleanerId: "cleaner-a" } }), { code: "permission-denied" });
});

test("reschedule and roster removal update the agenda", async () => {
  await createJob("job-a");
  await link("cleaner-a");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-a", cleanerId: "cleaner-a" }));
  await sync("job-a");
  const initialJob = (await admin.doc(`${root}/jobs/job-a`).get()).data();
  await rescheduleJob.run(managerRequest({ jobId: "job-a", scheduledDate: dateKey(4), scheduledStart: "13:00" }));
  await sync("job-a");
  let agenda = await agendaFor("cleaner-a");
  const entry = agenda.find((item) => item.kind === "ASSIGNED");
  assert.deepEqual([entry.scheduledDate, entry.scheduledStart, entry.scheduleRevision], [dateKey(4), "13:00", 1]);
  assert.equal(agenda.length, 1);
  assert.equal(entry.reschedule.previousScheduledDate, initialJob.scheduledDate);

  // Same writes the manager browser makes in assignmentService.removeAssignment, under real rules.
  const managerDb = environment.authenticatedContext("manager", { firebase: { sign_in_provider: "password" } }).firestore();
  const assignment = (await admin.collection(`${root}/jobs/job-a/assignments`).where("isActive", "==", true).get()).docs[0];
  const job = (await admin.doc(`${root}/jobs/job-a`).get()).data();
  const batch = managerDb.batch();
  batch.update(managerDb.doc(assignment.ref.path), { isActive: false, removedAt: new Date(), removedByUid: "manager" });
  batch.update(managerDb.doc(`${root}/jobs/job-a`), { assignedCleanerIds: [], operationalStatus: "UNASSIGNED", checklistContextRevision: job.checklistContextRevision + 1 });
  await assertSucceeds(batch.commit());
  await sync("job-a");
  agenda = await agendaFor("cleaner-a");
  assert.equal(agenda.filter((item) => item.kind !== "CHANGE").length, 0);
  assert.equal(agenda.length, 0);
  await assertFails(cleanerDb(uidA).doc(`${root}/cleanerAgenda/cleaner-a__job-a`).get());

  // Archive after re-assignment also removes the projection.
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-a", cleanerId: "cleaner-a" }));
  await sync("job-a");
  await admin.doc(`${root}/jobs/job-a`).update({ archivedAt: Timestamp.now(), archivedBy: "manager" });
  await sync("job-a");
  agenda = await agendaFor("cleaner-a");
  assert.equal(agenda.filter((item) => item.kind !== "CHANGE").length, 0);
  assert.equal(agenda.length, 0);
});

test("a single manual invitation keeps the historical interest and manager assignment flow", async () => {
  await createJob("job-offer", { operationalStatus: "OFFERED", serviceType: "DEEP_CLEANING" });
  await admin.doc(`${root}/properties/property`).update({ address: "Synthetic site A" });
  const offer = (cleanerId, extra = {}) => admin.doc(`${root}/jobs/job-offer/offers/${cleanerId}`).set({
    cleanerId, cleanerName: cleanerId, status: "PENDING", offeredCompensation: 140,
    publicOfferTokenHash: `hash-${cleanerId}`, publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 86400000), ...extra,
  });
  await offer("cleaner-a");
  await link("cleaner-a");
  await sync("job-offer");
  const entryPath = `${root}/cleanerAgenda/cleaner-a__job-offer`;
  const holder = await assertSucceeds(cleanerDb(uidA).doc(entryPath).get());
  assert.deepEqual([holder.get("notes"), holder.get("offeredCompensation"), holder.get("serviceType"), holder.get("address")],
    ["synthetic-job-instructions", 140, "DEEP_CLEANING", "Synthetic site A"]);
  assert.doesNotMatch(JSON.stringify(holder.data()), /private-door-code|private-access|private-guest/);
  let agenda = await agendaFor("cleaner-a");
  assert.deepEqual(agenda.map((item) => [item.kind, item.offerStatus, item.offeredCompensation]), [["OFFER", "PENDING", 140]]);
  assert.equal((await agendaFor("cleaner-b")).length, 0);

  assert.deepEqual(await accept("job-offer", uidA), { state: "unavailable", status: null });
  const answer = await respondToMyOffer.run(cleanerRequest(uidA, { jobId: "job-offer", status: "INTERESTED" }));
  assert.deepEqual(answer, { state: "answered", status: "INTERESTED" });
  await sync("job-offer");
  agenda = await agendaFor("cleaner-a");
  assert.deepEqual(agenda.map((item) => [item.kind, item.offerStatus]), [["OFFER", "INTERESTED"]]);
  const job = (await admin.doc(`${root}/jobs/job-offer`).get()).data();
  assert.deepEqual([job.operationalStatus, job.assignedCleanerIds], ["OFFERED", []]);
  assert.equal((await admin.collection(`${root}/jobs/job-offer/assignments`).get()).size, 0);
  // Manager notification for interest is created by the existing service.
  assert.equal((await admin.collection(`${root}/jobs/job-offer/managerNotificationDeliveries`).get()).size, 1);

  // A cleaner can only address her own Offer document; an unsent Offer cannot be answered.
  await offer("cleaner-b", { publicOfferExpiresAt: null }); // never sent as a link
  await link("cleaner-b");
  await assertFails(cleanerDb(uidB).doc(entryPath).get());
  assert.deepEqual(await respondToMyOffer.run(cleanerRequest(uidB, { jobId: "job-offer", status: "INTERESTED" })), { state: "expired", status: null });
  // Saying no always reaches the manager, even when the link expired or was never sent.
  assert.deepEqual(await respondToMyOffer.run(cleanerRequest(uidB, { jobId: "job-offer", status: "DECLINED" })), { state: "answered", status: "DECLINED" });
  assert.equal((await admin.doc(`${root}/jobs/job-offer/offers/cleaner-b`).get()).data().status, "DECLINED");
  await admin.doc(`${root}/jobs/job-offer/offers/cleaner-b`).delete();
  assert.deepEqual(await respondToMyOffer.run(cleanerRequest(uidB, { jobId: "job-offer", status: "INTERESTED" })), { state: "unavailable", status: null });
  assert.equal((await admin.doc(`${root}/jobs/job-offer/offers/cleaner-a`).get()).data().status, "INTERESTED");
  await assert.rejects(respondToMyOffer.run(managerRequest({ jobId: "job-offer", status: "INTERESTED" })), { code: "permission-denied" });

  await admin.doc(`${root}/jobs/job-offer/offers/cleaner-a`).update({ status: "DECLINED" });
  await sync("job-offer");
  assert.equal((await agendaFor("cleaner-a")).length, 0);
});

async function manualOffers(jobId, cleanerIds, extra = {}) {
  const tokens = {};
  for (const cleanerId of cleanerIds) {
    const token = randomBytes(32).toString("base64url");
    tokens[cleanerId] = token;
    await admin.doc(`${root}/jobs/${jobId}/offers/${cleanerId}`).set({
      jobId, cleanerId, cleanerName: cleanerId, status: "PENDING", offeredCompensation: 140,
      publicOfferTokenHash: createHash("sha256").update(token).digest("hex"),
      publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 86400000), ...extra,
    });
  }
  return tokens;
}
// Mirrors assignInterestedCleaner / removeAssignment through manager Rules.
async function managerConfirms(jobId, cleanerId) {
  const managerDb = environment.authenticatedContext("manager", { firebase: { sign_in_provider: "password" } }).firestore();
  const job = (await admin.doc(`${root}/jobs/${jobId}`).get()).data();
  const batch = managerDb.batch();
  batch.set(managerDb.doc(`${root}/jobs/${jobId}/assignments/assign-${cleanerId}`), {
    schemaVersion: 1, organizationId: org, jobId, cleanerId, cleanerNameSnapshot: cleanerId, source: "OFFER",
    sourceOfferId: cleanerId, isActive: true, executionStatus: "ASSIGNED", createdAt: new Date(), assignedAt: new Date(),
  });
  batch.update(managerDb.doc(`${root}/jobs/${jobId}`), {
    assignedCleanerIds: [...job.assignedCleanerIds, cleanerId], operationalStatus: "ASSIGNED",
    checklistContextRevision: job.checklistContextRevision + 1,
  });
  await assertSucceeds(batch.commit());
}

test("FB08: one spot filled closes the other invitations for links, open tabs and the agenda, without rewriting answers", async () => {
  await createJob("job-fill", { operationalStatus: "OFFERED" });
  const tokens = await manualOffers("job-fill", ["cleaner-a", "cleaner-b", "cleaner-c"]);
  await link("cleaner-a");
  await link("cleaner-b");
  // Both express interest; the second one's tab stays open on the page.
  assert.deepEqual(await respondToMyOffer.run(cleanerRequest(uidA, { jobId: "job-fill", status: "INTERESTED" })), { state: "answered", status: "INTERESTED" });
  assert.equal((await requestPublicOffer("POST", tokens["cleaner-b"], { status: "INTERESTED" })).code, 200);
  const openTab = await requestPublicOffer("GET", tokens["cleaner-c"]);
  assert.equal(openTab.code, 200);
  assert.doesNotMatch(JSON.stringify(openTab.body), /synthetic-job-instructions/);
  await admin.doc(`${root}/jobs/job-fill/offers/cleaner-a`).update({ offeredCompensation: 97 });

  await managerConfirms("job-fill", "cleaner-a");
  await sync("job-fill");

  // The assigned cleaner keeps her link; the others see a filled spot.
  assert.equal((await requestPublicOffer("GET", tokens["cleaner-a"])).code, 200);
  for (const cleanerId of ["cleaner-b", "cleaner-c"]) {
    const page = await requestPublicOffer("GET", tokens[cleanerId]);
    assert.equal(page.code, 410);
    assert.equal(page.body.error, "offer_already_taken");
    assert.doesNotMatch(JSON.stringify(page.body), /cleaner-a|Ana|140/);
  }
  // The tab opened before the assignment cannot record a response now.
  const late = await requestPublicOffer("POST", tokens["cleaner-c"], { status: "INTERESTED" });
  assert.equal(late.code, 410);
  assert.deepEqual(await respondToMyOffer.run(cleanerRequest(uidB, { jobId: "job-fill", status: "DECLINED" })), { state: "already-taken", status: null });
  // History is preserved: answers were not rewritten.
  const statuses = Object.fromEntries((await admin.collection(`${root}/jobs/job-fill/offers`).get()).docs.map((d) => [d.id, d.data().status]));
  assert.deepEqual(statuses, { "cleaner-a": "INTERESTED", "cleaner-b": "INTERESTED", "cleaner-c": "PENDING" });
  const agendaB = await agendaFor("cleaner-b");
  assert.deepEqual(agendaB.map((item) => [item.kind, item.offerStatus]), [["OFFER", "ALREADY_TAKEN"]]);
  assert.doesNotMatch(JSON.stringify(agendaB), /cleaner-a|synthetic-job-instructions/);
  assert.equal(agendaB[0].notes, undefined);
  assert.equal(agendaB[0].offeredCompensation, 140);
  const ownEntryPath = `${root}/cleanerAgenda/cleaner-a__job-fill`;
  const current = await assertSucceeds(cleanerDb(uidA).doc(ownEntryPath).get());
  assert.deepEqual([current.get("notes"), current.get("offeredCompensation")], ["synthetic-job-instructions", 97]);
  await assertFails(cleanerDb(uidB).doc(ownEntryPath).get());
  assert.equal((await admin.collection(`${root}/jobs/job-fill/assignments`).get()).size, 1);

  // Removing the assignment reopens the spot for the remaining invitations and closes the one of whoever left.
  const managerDb = environment.authenticatedContext("manager", { firebase: { sign_in_provider: "password" } }).firestore();
  const job = (await admin.doc(`${root}/jobs/job-fill`).get()).data();
  const batch = managerDb.batch();
  batch.update(managerDb.doc(`${root}/jobs/job-fill/assignments/assign-cleaner-a`), { isActive: false, removedAt: new Date(), removedByUid: "manager" });
  batch.update(managerDb.doc(`${root}/jobs/job-fill/offers/cleaner-a`), {
    managerDecision: "NOT_SELECTED", managerDecisionAt: serverTimestamp(), managerDecisionByUid: "manager",
  });
  batch.update(managerDb.doc(`${root}/jobs/job-fill`), { assignedCleanerIds: [], operationalStatus: "OFFERED", checklistContextRevision: job.checklistContextRevision + 1 });
  await assertSucceeds(batch.commit());
  assert.equal((await requestPublicOffer("GET", tokens["cleaner-b"])).code, 200);
  assert.equal((await requestPublicOffer("GET", tokens["cleaner-a"])).code, 410);
  await sync("job-fill");
  assert.deepEqual(await agendaFor("cleaner-a"), []);
  assert.deepEqual((await agendaFor("cleaner-b")).map(({ kind, offerStatus }) => [kind, offerStatus]), [["OFFER", "INTERESTED"]]);
});

test("FB08: a Job with two spots keeps the second spot open, then closes the rest", async () => {
  await createJob("job-team", { operationalStatus: "OFFERED", requiredCleanerCount: 2 });
  const tokens = await manualOffers("job-team", ["cleaner-a", "cleaner-b", "cleaner-c"]);
  await managerConfirms("job-team", "cleaner-a");
  assert.equal((await requestPublicOffer("GET", tokens["cleaner-b"])).code, 200);
  assert.equal((await requestPublicOffer("POST", tokens["cleaner-b"], { status: "INTERESTED" })).code, 200);
  await managerConfirms("job-team", "cleaner-b");
  assert.equal((await requestPublicOffer("GET", tokens["cleaner-c"])).body.error, "offer_already_taken");
  assert.equal((await requestPublicOffer("GET", tokens["cleaner-b"])).code, 200);
});

test("FB09: a manager decision closes one invitation, keeps the answer, and reopens explicitly", async () => {
  await createJob("job-decide", { operationalStatus: "OFFERED" });
  const tokens = await manualOffers("job-decide", ["cleaner-a", "cleaner-b"]);
  assert.equal((await requestPublicOffer("POST", tokens["cleaner-b"], { status: "INTERESTED" })).code, 200);
  const managerDb = environment.authenticatedContext("manager", { firebase: { sign_in_provider: "password" } }).firestore();
  await assertSucceeds(managerDb.doc(`${root}/jobs/job-decide/offers/cleaner-b`).update({
    managerDecision: "NOT_SELECTED", managerDecisionAt: serverTimestamp(), managerDecisionByUid: "manager",
  }));
  await assertSucceeds(managerDb.doc(`${root}/jobs/job-decide/offers/cleaner-a`).update({
    managerDecision: "WITHDRAWN", managerDecisionAt: serverTimestamp(), managerDecisionByUid: "manager",
  }));
  for (const cleanerId of ["cleaner-a", "cleaner-b"]) {
    const page = await requestPublicOffer("GET", tokens[cleanerId]);
    assert.equal(page.body.error, "offer_unavailable");
  }
  assert.equal((await requestPublicOffer("POST", tokens["cleaner-a"], { status: "INTERESTED" })).code, 410);
  assert.equal((await admin.doc(`${root}/jobs/job-decide/offers/cleaner-b`).get()).data().status, "INTERESTED");
  await sync("job-decide");
  assert.equal((await agendaFor("cleaner-b")).length, 0);
  // A cleaner cannot write manager decisions.
  await link("cleaner-b");
  await assertFails(cleanerDb(uidB).doc(`${root}/jobs/job-decide/offers/cleaner-b`).update({ managerDecision: null }));
  await assertSucceeds(managerDb.doc(`${root}/jobs/job-decide/offers/cleaner-b`).update({
    managerDecision: null, managerReopenedAt: serverTimestamp(), managerReopenedByUid: "manager",
  }));
  assert.equal((await requestPublicOffer("GET", tokens["cleaner-b"])).code, 200);
});

async function assignedEntry(cleanerId) {
  return (await agendaFor(cleanerId)).find((item) => item.kind === "ASSIGNED");
}
test("FB04: the assigned cleaner's agenda shows the checklist state from creation to review", async () => {
  await createJob("job-cl");
  await link("cleaner-a");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-cl", cleanerId: "cleaner-a" }));
  await sync("job-cl");
  assert.deepEqual((await assignedEntry("cleaner-a")).checklist, { status: "NONE", started: false });
  await createChecklistRun.run(managerRequest({ jobId: "job-cl" }));
  await sync("job-cl");
  assert.deepEqual((await assignedEntry("cleaner-a")).checklist, { status: "DRAFT", started: false });
  // The first saved answer marks it started (the real trigger runs on creation).
  await admin.doc(`${root}/jobs/job-cl/checklistRuns/initial/drafts/current`).set({ revision: 1, checklistAnswers: {} });
  await sync("job-cl");
  assert.deepEqual((await assignedEntry("cleaner-a")).checklist, { status: "DRAFT", started: true });
  await admin.doc(`${root}/jobs/job-cl/checklistRuns/initial`).update({ status: "READY_FOR_REVIEW" });
  await sync("job-cl");
  const entry = (await assignedEntry("cleaner-a"));
  assert.deepEqual(entry.checklist, { status: "READY_FOR_REVIEW", started: false });
  assert.doesNotMatch(JSON.stringify(entry), /private-door-code|private-access/);
});

test("FB01: only the signed-in cleaner on the Job reads shared access, never internal fields", async () => {
  await createJob("job-access", { scheduledDate: dateKey(0) });
  await admin.doc(`${root}/properties/property`).update({ cleanerAccess: { shared: true, door: "synthetic-door-1234" }, address: "1 Example Way" });
  await link("cleaner-a");
  await link("cleaner-b");
  // Offer-only recipient and unassigned cleaners are denied.
  await admin.doc(`${root}/jobs/job-access/offers/cleaner-b`).set({ cleanerId: "cleaner-b", status: "PENDING" });
  assert.deepEqual(await getMyJobAccess.run(cleanerRequest(uidB, { jobId: "job-access" })), { state: "denied" });
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-access", cleanerId: "cleaner-a" }));
  const shared = await getMyJobAccess.run(cleanerRequest(uidA, { jobId: "job-access" }));
  assert.equal(shared.state, "available");
  assert.deepEqual(shared.items, [{ kind: "door", value: "synthetic-door-1234" }]);
  assert.doesNotMatch(JSON.stringify(shared), /private-door-code|private-access/);
  assert.deepEqual(await getMyJobAccess.run(cleanerRequest(uidB, { jobId: "job-access" })), { state: "denied" });
  await assert.rejects(getMyJobAccess.run(managerRequest({ jobId: "job-access" })), { code: "permission-denied" });
  await assert.rejects(getMyJobAccess.run({ auth: null, data: { jobId: "job-access" } }), { code: "unauthenticated" });
  // Cleaners still cannot read the Property document directly.
  await assertFails(cleanerDb(uidA).doc(`${root}/properties/property`).get());
  // Revoking her Hub access ends the read.
  await revokeCleanerHubAccess.run(managerRequest({ cleanerId: "cleaner-a" }));
  await assert.rejects(getMyJobAccess.run(cleanerRequest(uidA, { jobId: "job-access" })), { code: "permission-denied" });
});

test("section 8: the manager sends a complete draft for review on the cleaner's behalf, never an incomplete one", async () => {
  await createJob("job-review");
  await link("cleaner-a");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-review", cleanerId: "cleaner-a" }));
  await createChecklistRun.run(managerRequest({ jobId: "job-review" }));
  const runPath = `${root}/jobs/job-review/checklistRuns/initial`;
  const run = (await admin.doc(runPath).get()).data();
  const itemIds = run.resolvedDefinition.sections.flatMap((section) => section.items.map((item) => item.id));
  const inventoryIds = run.resolvedDefinition.inventoryItems.map((item) => item.id);
  const draft = (answers) => admin.doc(`${runPath}/drafts/current`).set({
    revision: 4, issueNotes: "", generalNotes: "",
    checklistAnswers: Object.fromEntries(itemIds.map((id, index) => [id, answers || index ? "DONE" : "UNANSWERED"])),
    inventoryAnswers: Object.fromEntries(inventoryIds.map((id) => [id, "HIGH"])),
  });
  await draft();
  await assert.rejects(submitChecklistRunForReview.run(managerRequest({ jobId: "job-review", baseRevision: 4 })),
    (error) => error.code === "failed-precondition" && error.details.missingChecklistCount === 1 && error.details.missingPhotoCount === 1);
  await draft(true);
  await admin.doc(`${runPath}/evidenceState/current`).set({ photos: [{ requirementId: "living-belongings", evidenceId: "e1", status: "SAVED" }], pending: [] });
  await assert.rejects(submitChecklistRunForReview.run(managerRequest({ jobId: "job-review", baseRevision: 3 })), { code: "aborted" });
  await assert.rejects(submitChecklistRunForReview.run(cleanerRequest(uidA, { jobId: "job-review", baseRevision: 4 })), { code: "permission-denied" });
  assert.deepEqual(await submitChecklistRunForReview.run(managerRequest({ jobId: "job-review", baseRevision: 4 })), { submitted: true, status: "READY_FOR_REVIEW" });
  const after = (await admin.doc(runPath).get()).data();
  assert.deepEqual([after.status, after.readyForReviewByRole, after.readyForReviewByUid, after.readyForReviewDraftRevision], ["READY_FOR_REVIEW", "MANAGER", "manager", 4]);
  // Repeating is harmless and the Job is not completed by this step.
  assert.deepEqual(await submitChecklistRunForReview.run(managerRequest({ jobId: "job-review", baseRevision: 4 })), { submitted: false, status: "READY_FOR_REVIEW" });
  assert.equal((await admin.doc(`${root}/jobs/job-review`).get()).data().operationalStatus, "ASSIGNED");
});

test("checklist opens through existing capability rules for the assigned cleaner only", async () => {
  await createJob("job-a");
  await link("cleaner-a");
  await link("cleaner-b");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-a", cleanerId: "cleaner-a" }));
  const runs = admin.collection(`${root}/jobs/job-a/checklistRuns`);
  assert.deepEqual(await openMyChecklist.run(cleanerRequest(uidB, { jobId: "job-a" })), { state: "unavailable" });
  assert.equal((await runs.get()).size, 0);
  const opened = await openMyChecklist.run(cleanerRequest(uidA, { jobId: "job-a" }));
  assert.equal(opened.state, "ready");
  assert.equal(typeof opened.token, "string");
  const run = runs.doc("initial");
  const created = (await run.get()).data();
  await assertFails(cleanerDb(uidB).doc(run.path).get());
  assert.deepEqual([created.createdBy, created.createdByUid, created.status], ["CLEANER_HUB", uidA, "DRAFT"]);
  assert.equal((await createChecklistRun.run(managerRequest({ jobId: "job-a" }))).created, false);
  const capability = (await run.collection("checklistCapabilities").doc("active").get()).data();
  assert.deepEqual([capability.cleanerId, capability.status, capability.issuedByUid], ["cleaner-a", "ACTIVE", uidA]);
  const read = await readPublicChecklist(opened.token);
  assert.equal(read.code, 200);
  assert.ok(read.body.checklist);

  // A teammate's active link is never taken over.
  await admin.doc(`${root}/jobs/job-a`).update({ assignedCleanerIds: ["cleaner-a", "cleaner-b"] });
  await issueChecklistCapability.run(managerRequest({ jobId: "job-a", cleanerId: "cleaner-b" }));
  assert.deepEqual(await openMyChecklist.run(cleanerRequest(uidA, { jobId: "job-a" })), { state: "teammate" });
});

test("a Hub open never initializes an ineligible or foreign Job", async () => {
  await link("cleaner-a");
  const foreign = admin.doc("organizations/other-org/jobs/other-job");
  await foreign.update({ propertyId: "property" });
  await admin.doc("organizations/other-org/properties/property").set({ organizationId: "other-org", name: "Other example" });
  assert.deepEqual(await openMyChecklist.run(cleanerRequest(uidA, { jobId: foreign.id })), { state: "unavailable" });
  const foreignRun = foreign.collection("checklistRuns").doc("initial");
  assert.equal((await foreignRun.get()).exists, false);
  const foreignView = cleanerDb(uidA).doc(foreignRun.path);
  await assertFails(foreignView.get());
  await assertFails(foreignView.set({ status: "DRAFT" }));
  assert.equal((await foreignRun.get()).exists, false);

  for (const [id, extra, state] of [
    ["completed", { operationalStatus: "COMPLETED" }, "done"],
    ["archived", { archivedAt: Timestamp.now() }, "unavailable"],
    ["no-property", { propertyId: null }, "not-ready"],
    ["missing-property", { propertyId: "missing" }, "not-ready"],
  ]) {
    await createJob(id, { assignedCleanerIds: ["cleaner-a"], operationalStatus: "ASSIGNED", ...extra });
    assert.deepEqual(await openMyChecklist.run(cleanerRequest(uidA, { jobId: id })), { state });
    assert.equal((await admin.collection(`${root}/jobs/${id}/checklistRuns`).get()).size, 0);
  }
});

test("a replacement inherits the initial Run and its saved answers; the removed cleaner loses access", async () => {
  const jobId = "reassigned-checklist";
  await createJob(jobId);
  await link("cleaner-a");
  await link("cleaner-b");
  await assignCleanerDirectly.run(managerRequest({ jobId, cleanerId: "cleaner-a" }));
  const opened = await openMyChecklist.run(cleanerRequest(uidA, { jobId }));
  assert.equal(opened.state, "ready");
  const job = admin.doc(`${root}/jobs/${jobId}`);
  const run = job.collection("checklistRuns").doc("initial");
  const initial = (await run.get()).data();
  const itemId = initial.resolvedDefinition.sections[0].items[0].id;
  const draft = { revision: 1, checklistAnswers: { [itemId]: "DONE" } };
  await run.collection("drafts").doc("current").set(draft);
  await job.update({ assignedCleanerIds: ["cleaner-b"], checklistContextRevision: FieldValue.increment(1) });
  assert.deepEqual(await openMyChecklist.run(cleanerRequest(uidA, { jobId })), { state: "unavailable" });
  assert.equal((await readPublicChecklist(opened.token)).code, 410);
  const replacement = await openMyChecklist.run(cleanerRequest(uidB, { jobId }));
  assert.equal(replacement.state, "ready");
  assert.equal((await readPublicChecklist(replacement.token)).code, 200);
  const inherited = (await run.get()).data();
  assert.deepEqual(inherited.createdAt, initial.createdAt);
  assert.equal(inherited.createdByUid, uidA);
  assert.deepEqual(inherited.resolvedDefinition, initial.resolvedDefinition);
  assert.deepEqual((await run.collection("drafts").doc("current").get()).data(), draft);
});

test("opening an untouched Run refreshes service type, Property and later Property checklist edits", async () => {
  const jobId = "refresh-checklist";
  const job = admin.doc(`${root}/jobs/${jobId}`);
  const run = job.collection("checklistRuns").doc("initial");
  await createJob(jobId, { operationalStatus: "IN_PROGRESS", assignedCleanerIds: ["cleaner-a"] });
  await link("cleaner-a");
  await createChecklistRun.run(managerRequest({ jobId }));
  const initial = (await run.get()).data();
  const open = () => openMyChecklist.run(cleanerRequest(uidA, { jobId }));
  await job.update({ serviceType: "DEEP_CLEANING", checklistContextRevision: FieldValue.increment(1) });
  assert.equal((await open()).state, "ready");
  const updated = (await run.get()).data();
  assert.equal(updated.jobSnapshot.serviceType, "DEEP_CLEANING");
  assert.notDeepEqual(updated.resolvedDefinition.sections, initial.resolvedDefinition.sections);

  const property = admin.doc(`${root}/properties/second-property`);
  await property.set({ organizationId: org, name: "Synthetic Second House" });
  await job.update({ propertyId: property.id, checklistContextRevision: FieldValue.increment(1) });
  assert.equal((await open()).state, "ready");
  assert.equal((await run.get()).get("propertySnapshot.propertyId"), property.id);
  await property.update({ "checklistSettings.inventoryItems": [{ id: "tea", hidden: true }] });
  assert.equal((await open()).state, "ready");
  const refreshed = (await run.get()).data();
  assert.deepEqual(refreshed.propertyChecklistSettingsSnapshot.inventoryItems, [{ id: "tea", hidden: true }]);
  assert.ok(!refreshed.resolvedDefinition.inventoryItems.some(item => item.id === "tea"));
  assert.deepEqual(refreshed.createdAt, initial.createdAt);
  assert.equal(refreshed.createdByUid, initial.createdByUid);

  const draft = run.collection("drafts").doc("current");
  await draft.set({ revision: 1, inventoryAnswers: { coffee: "YES" } });
  await job.update({ serviceType: "POST_CONSTRUCTION", checklistContextRevision: FieldValue.increment(1) });
  await property.update({ "checklistSettings.inventoryItems": [] });
  assert.equal((await open()).state, "ready");
  const started = (await run.get()).data();
  assert.deepEqual(started.jobSnapshot, refreshed.jobSnapshot);
  assert.deepEqual(started.resolvedDefinition, refreshed.resolvedDefinition);
  assert.equal((await draft.get()).get("revision"), 1);
});

test("revocation ends reads and callables; signing in again never restores the old session", async () => {
  await createJob("job-a");
  const { token } = await link("cleaner-a");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-a", cleanerId: "cleaner-a" }));
  await sync("job-a");
  const session = await signInWithCodeToken(token);
  const originalClaims = decodeToken(session.idToken).cleanerHub;
  const opened = await openMyChecklist.run(cleanerRequest(uidA, { jobId: "job-a" }));
  assert.equal(opened.state, "ready");
  assert.equal((await readPublicChecklist(opened.token)).code, 200);
  await createJob("job-manager");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-manager", cleanerId: "cleaner-a" }));
  await createChecklistRun.run(managerRequest({ jobId: "job-manager" }));
  const managerCapability = await issueChecklistCapability.run(managerRequest({ jobId: "job-manager", cleanerId: "cleaner-a" }));
  const entryId = "cleaner-a__job-a";
  assert.equal(await readAgendaWithToken(session.idToken, entryId), 200);
  await assert.rejects(revokeCleanerHubAccess.run(cleanerRequest(uidA, { cleanerId: "cleaner-a" })), { code: "permission-denied" });
  await revokeCleanerHubAccess.run(managerRequest({ cleanerId: "cleaner-a" }));

  const dbA = cleanerDb(uidA, originalClaims);
  await assertFails(dbA.collection(`${root}/cleanerAgenda`).where("cleanerId", "==", "cleaner-a").get());
  await assertFails(dbA.doc(`${root}/members/${uidA}`).get());
  assert.equal(await readAgendaWithToken(session.idToken, entryId), 403);
  assert.equal((await readPublicChecklist(opened.token)).code, 410);
  assert.equal((await readPublicChecklist(managerCapability.token)).code, 200);
  await assert.rejects(openMyChecklist.run(cleanerRequest(uidA, { jobId: "job-a" }, originalClaims)), { code: "permission-denied" });
  await createJob("unopened-revoked", { operationalStatus: "ASSIGNED", assignedCleanerIds: ["cleaner-a"] });
  await assert.rejects(openMyChecklist.run(cleanerRequest(uidA, { jobId: "unopened-revoked" }, originalClaims)),
    { code: "permission-denied" });
  assert.equal((await admin.collection(`${root}/jobs/unopened-revoked/checklistRuns`).get()).size, 0);
  const access = (await admin.doc(`${root}/cleanerHubAccess/cleaner-a`).get()).data();
  assert.equal(access.active, false);

  const replacement = await link("cleaner-a");
  const nextSession = await signInWithCodeToken(replacement.token);
  assert.notEqual(decodeToken(nextSession.idToken).cleanerHub.sessionId, originalClaims.sessionId);
  assert.equal(await readAgendaWithToken(session.idToken, entryId), 403);
  assert.equal(await readAgendaWithToken(nextSession.idToken, entryId), 200);
  const refreshedOld = await refreshIdToken(session.refreshToken);
  assert.deepEqual(decodeToken(refreshedOld).cleanerHub, originalClaims);
  assert.equal(await readAgendaWithToken(refreshedOld, entryId), 403);
  const refreshedNext = await refreshIdToken(nextSession.refreshToken);
  assert.equal(await readAgendaWithToken(refreshedNext, entryId), 200);
  await assert.rejects(openMyChecklist.run(cleanerRequest(uidA, { jobId: "job-a" }, originalClaims)), { code: "permission-denied" });
  await assertSucceeds(cleanerDb(uidA).collection(`${root}/cleanerAgenda`).where("cleanerId", "==", "cleaner-a").get());
});

test("an additional device preserves both signed-in sessions until replacement or revocation", async () => {
  await createJob("job-two-devices");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-two-devices", cleanerId: "cleaner-a" }));
  await sync("job-two-devices");
  const first = await signInWithCodeToken((await link("cleaner-a")).token);
  const firstSessionId = decodeToken(first.idToken).cleanerHub.sessionId;
  const member = admin.doc(`${root}/members/${uidA}`);
  // Published Hub installs check this scalar, and existing members have no list.
  await member.update({ sessionIds: FieldValue.delete() });
  const entry = "cleaner-a__job-two-devices";
  assert.equal(await readAgendaWithToken(first.idToken, entry), 200);
  const { code } = await issueCleanerAccessCode.run(managerRequest({ cleanerId: "cleaner-a", additionalDevice: true }));
  const { token } = await redeemCleanerAccessCode.run({ data: { code } });
  const second = await signInWithCodeToken(token);
  const secondSessionId = decodeToken(second.idToken).cleanerHub.sessionId;
  assert.notEqual(firstSessionId, secondSessionId);
  assert.equal((await member.get()).data().sessionId, firstSessionId);
  assert.deepEqual((await member.get()).data().sessionIds, [firstSessionId, secondSessionId]);
  assert.equal(await readAgendaWithToken(await refreshIdToken(first.refreshToken), entry), 200);
  assert.equal(await readAgendaWithToken(await refreshIdToken(second.refreshToken), entry), 200);
  const replacement = await signInWithCodeToken((await link("cleaner-a")).token);
  const replacementSessionId = decodeToken(replacement.idToken).cleanerHub.sessionId;
  assert.equal((await member.get()).data().sessionId, replacementSessionId);
  assert.deepEqual((await member.get()).data().sessionIds, [replacementSessionId]);
  assert.equal(await readAgendaWithToken(first.idToken, entry), 403);
  assert.equal(await readAgendaWithToken(second.idToken, entry), 403);
  assert.equal(await readAgendaWithToken(replacement.idToken, entry), 200);
  await revokeCleanerHubAccess.run(managerRequest({ cleanerId: "cleaner-a" }));
  assert.equal(await readAgendaWithToken(replacement.idToken, entry), 403);
  await assert.rejects(issueCleanerAccessCode.run(managerRequest({
    cleanerId: "cleaner-a", additionalDevice: true,
  })), { code: "failed-precondition" });
});

test("a malformed explicit session list cannot authorize through Rules or a callable", async () => {
  await createJob("job-malformed-sessions");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-malformed-sessions", cleanerId: "cleaner-a" }));
  await sync("job-malformed-sessions");
  const { idToken } = await signInWithCodeToken((await link("cleaner-a")).token);
  const claims = decodeToken(idToken).cleanerHub;
  const member = admin.doc(`${root}/members/${uidA}`);
  const entry = "cleaner-a__job-malformed-sessions";
  assert.equal(await readAgendaWithToken(idToken, entry), 200);
  for (const malformed of [{ [claims.sessionId]: true }, null]) {
    await member.update({ sessionIds: malformed });
    assert.equal(await readAgendaWithToken(idToken, entry), 403);
    await assert.rejects(listNotificationInbox.run(cleanerRequest(uidA, { role: "CLEANER" }, claims)), {
      code: "permission-denied",
    });
  }
});

test("eight Hub sessions remain authorized; concurrent final add and a ninth session cannot exceed the cap", async () => {
  const jobId = "job-eight-devices";
  await createJob(jobId);
  await assignCleanerDirectly.run(managerRequest({ jobId, cleanerId: "cleaner-a" }));
  await sync(jobId);

  const issued = await link("cleaner-a");
  const tokens = [issued.token];
  const additional = () => issueCleanerAccessCode.run(managerRequest({ cleanerId: "cleaner-a", additionalDevice: true }));
  const redeem = (code) => redeemCleanerAccessCode.run({ data: { code } });
  for (let index = 1; index < 7; index += 1) {
    tokens.push((await redeem((await additional()).code)).token);
  }

  // Concurrent issuance serializes on the Cleaner access record. Concurrent
  // redemptions of both codes can claim only the eighth and final slot.
  const [first, second] = await Promise.all([additional(), additional()]);
  const attempts = await Promise.allSettled([first.code, second.code, second.code].map(redeem));
  assert.deepEqual(attempts.map(({ status }) => status).sort(), ["fulfilled", "rejected", "rejected"]);
  for (const failure of attempts.filter(({ status }) => status === "rejected")) {
    assert.equal(failure.reason.code, "failed-precondition");
  }
  tokens.push(attempts.find(({ status }) => status === "fulfilled").value.token);
  await assert.rejects(additional(), { code: "failed-precondition" });

  const live = await Promise.all(tokens.map(signInWithCodeToken));
  const sessionIds = live.map(({ idToken }) => decodeToken(idToken).cleanerHub.sessionId);
  assert.equal(new Set(sessionIds).size, 8);
  const membershipRef = admin.doc(`${root}/members/${uidA}`);
  const membership = (await membershipRef.get()).data();
  assert.deepEqual(new Set(membership.sessionIds), new Set(sessionIds));

  const agendaEntry = `cleaner-a__${jobId}`;
  assert.deepEqual(await Promise.all(live.map(({ idToken }) => readAgendaWithToken(idToken, agendaEntry))), Array(8).fill(200));
  // A normal replacement still recovers a saturated account and invalidates
  // every previously allowed device without mutating their Auth credentials.
  const replacement = await signInWithCodeToken((await link("cleaner-a")).token);
  assert.deepEqual(await Promise.all(live.map(({ idToken }) => readAgendaWithToken(idToken, agendaEntry))), Array(8).fill(403));
  assert.equal(await readAgendaWithToken(replacement.idToken, agendaEntry), 200);
  assert.deepEqual((await membershipRef.get()).data().sessionIds, [decodeToken(replacement.idToken).cleanerHub.sessionId]);
});

test("concurrent checklist opens protect the teammate's link, and device recovery retires the old bearer", async () => {
  await createJob("job-team");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-team", cleanerId: "cleaner-a" }));
  await admin.doc(`${root}/jobs/job-team`).update({ assignedCleanerIds: ["cleaner-a", "cleaner-b"] });
  await link("cleaner-a");
  await link("cleaner-b");
  const cleaners = [["cleaner-a", uidA], ["cleaner-b", uidB]];
  const results = await Promise.all(cleaners.map(([, uid]) => openMyChecklist.run(cleanerRequest(uid, { jobId: "job-team" }))));
  assert.deepEqual(results.map(({ state }) => state).sort(), ["ready", "teammate"]);
  const winner = results.findIndex(({ state }) => state === "ready");
  const [cleanerId, uid] = cleaners[winner];
  const runs = await admin.collection(`${root}/jobs/job-team/checklistRuns`).get();
  assert.deepEqual(runs.docs.map(run => run.id), ["initial"]);
  assert.equal(runs.docs[0].get("createdByUid"), uid);
  const previousClaims = hubClaimsByUid.get(uid);
  const { token } = results[winner];
  assert.equal((await readPublicChecklist(token)).code, 200);

  await link(cleanerId);
  assert.equal((await readPublicChecklist(token)).code, 410);
  await assert.rejects(openMyChecklist.run(cleanerRequest(uid, { jobId: "job-team" }, previousClaims)), { code: "permission-denied" });
  assert.equal((await openMyChecklist.run(cleanerRequest(uid, { jobId: "job-team" }))).state, "ready");
});

test("linking backfills Jobs assigned before access existed, including legacy single-cleaner Jobs", async () => {
  await createJob("job-early");
  await assignCleanerDirectly.run(managerRequest({ jobId: "job-early", cleanerId: "cleaner-a" }));
  await admin.doc(`${root}/jobs/legacy`).set({
    organizationId: org, propertyName: "Legacy Example", scheduledDate: dateKey(2), operationalStatus: "ASSIGNED",
    assignedCleanerId: "cleaner-a", assignedCleanerName: "Ana Example", cleanerPayout: 120,
  });
  await admin.collection(`${root}/cleanerAgenda`).get().then((snapshot) => Promise.all(snapshot.docs.map((doc) => doc.ref.delete())));
  await link("cleaner-a");
  const agenda = await agendaFor("cleaner-a");
  assert.deepEqual(agenda.filter((item) => item.kind === "ASSIGNED").map((item) => item.jobId).sort(), ["job-early", "legacy"]);
  assert.equal(agenda.filter((item) => item.kind === "CHANGE").length, 0);
});


const autoMode = "FIRST_ACCEPT_WINS";

test("without explicit enablement a manager cannot create an automatic batch", async () => {
  const jobId = "disabled-automatic-offer";
  await createJob(jobId);
  const previousMode = process.env.AUTOMATIC_OFFERS_MODE;
  delete process.env.AUTOMATIC_OFFERS_MODE;
  try {
    await assert.rejects(createAutomaticJobOffers.run(managerRequest({ jobId, cleanerIds: ["cleaner-a"] })), {
      code: "failed-precondition",
    });
    const job = jobDocument(jobId);
    assert.equal((await job.get()).data().offerDistributionMode, undefined);
    assert.equal((await job.collection("offers").get()).size, 0);
  } finally {
    if (previousMode !== undefined) process.env.AUTOMATIC_OFFERS_MODE = previousMode;
  }
});
const automaticCleaners = [["cleaner-a", uidA], ["cleaner-b", uidB], ["cleaner-c", uidC]];
const jobDocument = (jobId) => admin.doc(`${root}/jobs/${jobId}`);

async function createAutomaticOffer(jobId, cleanerId, extra = {}) {
  const token = randomBytes(32).toString("base64url");
  const offer = jobDocument(jobId).collection("offers").doc(cleanerId);
  await offer.set({
    jobId, cleanerId, cleanerName: cleanerId, status: "PENDING", offeredCompensation: 140,
    publicOfferTokenHash: createHash("sha256").update(token).digest("hex"),
    publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 86400000),
    createdAt: Timestamp.now(), offerDistributionMode: autoMode, offeredChecklistContextRevision: 0, ...extra,
  });
  return { token, offer };
}

function accept(jobId, uid, data = {}, claims) {
  return respondToMyOffer.run(cleanerRequest(uid, { jobId, status: "ACCEPTED", ...data }, claims));
}

async function createAutomaticJob(jobId, extra = {}) {
  await createJob(jobId, { operationalStatus: "OFFERED", offerDistributionMode: autoMode, ...extra });
  return jobDocument(jobId);
}

async function assignmentsFor(job) {
  const snapshot = await job.collection("assignments").get();
  return snapshot.docs.map((entry) => entry.data());
}

test("three invitees for an unversioned automatic batch retain one assignment, private agenda, and checklist access", async () => {
  const job = await createAutomaticJob("auto-race");
  for (const [cleanerId] of automaticCleaners) {
    await createAutomaticOffer(job.id, cleanerId, {
      offeredPropertyName: "Maple Example House", offeredScheduledDate: dateKey(3), offeredScheduledStart: "10:30",
    });
    await link(cleanerId);
  }
  // An old Hub build's "interested" action cannot claim an automatic Offer.
  const interest = await respondToMyOffer.run(cleanerRequest(uidA, { jobId: job.id, status: "INTERESTED" }));
  assert.deepEqual(interest, { state: "unavailable", status: null });
  assert.deepEqual(await assignmentsFor(job), []);
  // The same state is contended in the real Firestore emulator, through the callable's handler.
  const results = await Promise.all(automaticCleaners.map(([, uid]) => accept(job.id, uid)));
  assert.deepEqual(results.map(({ state }) => state).sort(), ["already-taken", "already-taken", "assigned"]);
  const [winnerId, winnerUid] = automaticCleaners[results.findIndex(({ state }) => state === "assigned")];
  const losers = automaticCleaners.filter(([id]) => id !== winnerId);

  const afterRace = (await job.get()).data();
  assert.deepEqual([afterRace.operationalStatus, afterRace.assignedCleanerIds, afterRace.checklistContextRevision], ["ASSIGNED", [winnerId], 1]);
  assert.equal(afterRace.cleanerPayout, 150);
  const { cleanerId, offerId, assignmentId, acceptedAt } = afterRace.firstAcceptClaim;
  assert.deepEqual([cleanerId, offerId], [winnerId, winnerId]);
  const assignment = (await job.collection("assignments").doc(assignmentId).get()).data();
  assert.equal(assignment.cleanerId, winnerId);
  assert.equal(assignment.source, "OFFER");
  assert.equal(assignment.assignmentMethod, autoMode);
  assert.equal(assignment.sourceOfferId, offerId);
  assert.equal(assignment.isActive, true);
  assert.ok(assignment.assignedAt.isEqual(acceptedAt));
  assert.ok(assignment.cleanerAcknowledgedAt.isEqual(acceptedAt));
  assert.equal((await job.collection("offers").doc(winnerId).get()).data().status, "ACCEPTED");
  const events = job.collection("managerNotificationDeliveries");
  assert.deepEqual((await events.get()).docs.map((doc) => {
    const { eventType, cleanerId, assignmentId } = doc.data();
    return { eventType, cleanerId, assignmentId };
  }), [{ eventType: "ASSIGNMENT_CONFIRMED", cleanerId: winnerId, assignmentId }]);

  const retries = await Promise.all([accept(job.id, winnerUid), accept(job.id, winnerUid)]);
  assert.deepEqual(retries.map(({ state }) => state), ["assigned", "assigned"]);
  for (const [, uid] of losers) {
    const result = await accept(job.id, uid);
    assert.equal(result.state, "already-taken");
    assert.ok(!JSON.stringify(result).includes(winnerId));
  }
  assert.deepEqual(await assignmentsFor(job), [assignment]);
  assert.deepEqual((await job.get()).data(), afterRace);
  assert.equal((await events.get()).size, 1);
  assert.equal((await admin.collection(`${root}/payouts`).get()).size, 0);

  // Real projection logic runs twice, as it may on trigger delivery retries.
  await sync(job.id);
  const entriesBeforeReplay = await admin.collection(`${root}/cleanerAgenda`).get();
  await sync(job.id);
  const entriesAfterReplay = await admin.collection(`${root}/cleanerAgenda`).get();
  assert.deepEqual(entriesAfterReplay.docs.map((doc) => doc.data()), entriesBeforeReplay.docs.map((doc) => doc.data()));
  const winnerEntry = await assertSucceeds(cleanerDb(winnerUid).doc(`${root}/cleanerAgenda/${winnerId}__${job.id}`).get());
  assert.deepEqual([winnerEntry.get("kind"), winnerEntry.get("notes"), winnerEntry.get("offeredCompensation")],
    ["ASSIGNED", "synthetic-job-instructions", 140]);
  for (const [loserId, loserUid] of losers) {
    const visible = await assertSucceeds(cleanerDb(loserUid).collection(`${root}/cleanerAgenda`).where("cleanerId", "==", loserId).get());
    const entries = visible.docs.map((doc) => doc.data());
    assert.deepEqual(entries.map((entry) => [entry.jobId, entry.kind, entry.offerStatus]), [[job.id, "OFFER", "ALREADY_TAKEN"]]);
    const serialized = JSON.stringify(entries);
    for (const privateValue of [winnerId, "Synthetic Client", "private-guest", "synthetic-job-instructions", "clientPrice", "cleanerPayout"]) {
      assert.ok(!serialized.includes(privateValue), `loser must not see ${privateValue}`);
    }
    await assertFails(cleanerDb(loserUid).doc(`${root}/cleanerAgenda/${winnerId}__${job.id}`).get());
    await assertFails(cleanerDb(loserUid).doc(`${job.path}/offers/${winnerId}`).get());
  }
  assert.equal((await events.get()).size, 1);
  await rescheduleJob.run(managerRequest({ jobId: job.id, scheduledDate: dateKey(4), scheduledStart: "13:00" }));
  await sync(job.id);
  const assigned = (await agendaFor(winnerId)).find((entry) => entry.kind === "ASSIGNED");
  assert.deepEqual([assigned.scheduledDate, assigned.scheduledStart], [dateKey(4), "13:00"]);
  for (const [id] of losers) {
    const [lost] = await agendaFor(id);
    assert.deepEqual([lost.offerStatus, lost.scheduledDate, lost.scheduledStart], ["ALREADY_TAKEN", dateKey(3), "10:30"]);
    assert.equal(lost.jobStatus, "OFFERED");
  }

  await createChecklistRun.run(managerRequest({ jobId: job.id }));
  assert.equal((await openMyChecklist.run(cleanerRequest(winnerUid, { jobId: job.id }))).state, "ready");
  for (const [, uid] of losers) {
    assert.equal((await openMyChecklist.run(cleanerRequest(uid, { jobId: job.id }))).state, "unavailable");
  }
});

test("three simultaneous acceptances fill exactly two versioned slots and retries keep the same assignments", async () => {
  await createJob("auto-two-slots-race", { requiredCleanerCount: 2, cleanerPayout: 150.01 });
  const job = jobDocument("auto-two-slots-race");
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: automaticCleaners.map(([id]) => id) }));
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);

  const results = await Promise.all(automaticCleaners.map(([, uid]) => accept(job.id, uid)));
  assert.deepEqual(results.map(({ state }) => state).sort(), ["already-taken", "assigned", "assigned"]);
  const winners = automaticCleaners.filter((_, index) => results[index].state === "assigned");
  const [loserId, loserUid] = automaticCleaners.find((_, index) => results[index].state === "already-taken");
  const committedJob = (await job.get()).data();
  assert.equal(committedJob.operationalStatus, "ASSIGNED");
  assert.deepEqual([...committedJob.assignedCleanerIds].sort(), winners.map(([id]) => id).sort());
  assert.equal(committedJob.checklistContextRevision, 2);
  assert.deepEqual(committedJob.automaticOfferBatch, {
    version: 2, capacity: 2, openingContextRevision: 0, currentContextRevision: 2,
  });
  assert.ok(committedJob.offerDistributionClosedAt);
  assert.equal(committedJob.firstAcceptClaim, undefined);
  assert.equal(committedJob.cleanerPayout, 150.01);

  const committedAssignments = await assignmentsFor(job);
  assert.equal(committedAssignments.length, 2);
  for (const [cleanerId, uid] of winners) {
    const offer = (await job.collection("offers").doc(cleanerId).get()).data();
    assert.equal(offer.status, "ACCEPTED");
    const assignment = (await job.collection("assignments").doc(offer.acceptedAssignmentId).get()).data();
    assert.deepEqual([assignment.cleanerId, assignment.assignmentMethod, assignment.sourceOfferId, assignment.isActive],
      [cleanerId, autoMode, cleanerId, true]);
    assert.deepEqual(await accept(job.id, uid), { state: "assigned", status: "ACCEPTED" });
  }
  assert.deepEqual(await accept(job.id, loserUid), { state: "already-taken", status: null });
  assert.equal((await job.collection("offers").doc(loserId).get()).data().status, "PENDING");
  assert.deepEqual(await assignmentsFor(job), committedAssignments);
  assert.deepEqual((await job.get()).data(), committedJob);
  assert.equal((await admin.collection(`${root}/payouts`).get()).size, 0);

  await sync(job.id);
  const loserAgenda = await assertSucceeds(cleanerDb(loserUid).collection(`${root}/cleanerAgenda`).where("cleanerId", "==", loserId).get());
  assert.deepEqual(loserAgenda.docs.map((snapshot) => [snapshot.get("kind"), snapshot.get("offerStatus")]), [["OFFER", "ALREADY_TAKEN"]]);
  for (const [winnerId, winnerUid] of winners) {
    const assigned = (await agendaFor(winnerId)).filter(({ jobId, kind }) => jobId === job.id && kind === "ASSIGNED");
    assert.equal(assigned.length, 1);
    const amount = winnerId === committedJob.assignedCleanerIds[0] ? 75.01 : 75;
    assert.deepEqual([assigned[0].acknowledged, assigned[0].offeredCompensation], [true, amount]);
    assert.equal(assigned[0].fixedHousePay, undefined);
    assert.equal(assigned[0].offeredPayEstimated, undefined);
    assert.ok(!JSON.stringify(loserAgenda.docs[0].data()).includes(winnerId));
    await assertFails(cleanerDb(loserUid).doc(`${root}/cleanerAgenda/${winnerId}__${job.id}`).get());
    await assertFails(cleanerDb(loserUid).doc(`${job.path}/offers/${winnerId}`).get());
    await assertFails(cleanerDb(winnerUid).doc(job.path).get());
  }
});

test("a partial versioned batch keeps active invitations private and allows only their authorized reset or revoke", async () => {
  await createJob("auto-two-slots-partial", { requiredCleanerCount: 2, cleanerPayout: 150.01 });
  const job = jobDocument("auto-two-slots-partial");
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-c", "cleaner-b", "cleaner-a"] }));
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);

  assert.equal((await accept(job.id, uidA)).state, "assigned");
  const partial = (await job.get()).data();
  assert.deepEqual([partial.assignedCleanerIds, partial.operationalStatus, partial.checklistContextRevision],
    [["cleaner-a"], "ASSIGNED", 1]);
  assert.equal(partial.offerDistributionClosedAt, undefined);
  await sync(job.id);
  const [pending] = await agendaFor("cleaner-b");
  assert.deepEqual([pending.kind, pending.offerStatus, pending.jobStatus, pending.offeredCompensation], ["OFFER", "PENDING", "OFFERED", 75]);
  const first = (await agendaFor("cleaner-a")).find(entry => entry.jobId === job.id && entry.kind === "ASSIGNED");
  assert.ok(first, "the first accepted cleaner has a personal assignment");
  assert.equal(first.offeredCompensation, 75.01);
  assert.equal(first.fixedHousePay, undefined);
  assert.equal(pending.offeredFirstSlotExtraCents, undefined);
  assert.equal(pending.offeredPayEstimated, true);
  assert.equal(pending.fixedHousePay, undefined);
  assert.doesNotMatch(JSON.stringify(pending), /cleaner-a|Ana Example|assignedCleanerIds|private-|clientPrice|cleanerPayout/);

  const db = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  const offerPath = `${job.path}/offers/cleaner-b`;
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await assertFails(cleanerDb(uidB).doc(offerPath).update({ publicOfferTokenHash: tokenHash }));
  await assertFails(db.doc(offerPath).update({ publicOfferTokenHash: tokenHash, acceptedAssignmentId: "forged" }));
  await assertSucceeds(db.doc(offerPath).update({ publicOfferTokenHash: tokenHash }));
  const publicLink = await requestPublicOffer("GET", token);
  assert.equal(publicLink.code, 200);
  assert.equal(publicLink.body.offer.confirmationMode, autoMode);
  assert.equal(publicLink.body.offer.status, "PENDING");
  assert.doesNotMatch(JSON.stringify(publicLink.body.offer), /cleaner-a|Ana Example|private-|clientPrice|cleanerPayout/);

  await assertSucceeds(db.doc(offerPath).update({ status: "REVOKED", revokedAt: serverTimestamp() }));
  const revoked = await requestPublicOffer("POST", token, { status: "ACCEPTED" });
  assert.equal(revoked.code, 410);
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), ["cleaner-a"]);
  assert.equal((await accept(job.id, uidB)).state, "unavailable");
  assert.equal((await accept(job.id, uidC)).state, "assigned");
  assert.ok((await job.get()).get("offerDistributionClosedAt"));
  await assertFails(db.doc(offerPath).update({ status: "PENDING" }));
});

test("manager roster correction closes the batch and cannot remove another organization's assignment", async () => {
  const jobId = "auto-two-slots-correction";
  await createJob(jobId, { requiredCleanerCount: 2 });
  const job = jobDocument(jobId);
  await createAutomaticJobOffers.run(managerRequest({ jobId, cleanerIds: automaticCleaners.map(([id]) => id) }));
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  assert.equal((await accept(jobId, uidA)).state, "assigned");
  assert.equal((await accept(jobId, uidB)).state, "assigned");
  const closedAt = (await job.get()).get("offerDistributionClosedAt");
  const assignments = job.collection("assignments");
  const [[a], [b]] = await Promise.all(["cleaner-a", "cleaner-b"].map(async (cleanerId) =>
    (await assignments.where("cleanerId", "==", cleanerId).get()).docs));
  const removal = { jobId, assignmentId: a.id };
  const offers = async () => (await job.collection("offers").get()).docs.map((snapshot) => snapshot.data());
  const originalOffers = await offers();
  const db = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  await assertFails(db.doc(a.ref.path).update({ isActive: false, removedAt: serverTimestamp(), removedByUid: "manager" }));
  await assert.rejects(removeAutomaticCleanerAssignment.run(cleanerRequest(uidA, removal)), { code: "permission-denied" });
  await assert.rejects(removeAutomaticCleanerAssignment.run({
    auth: { uid: "other-manager", token: { firebase: { sign_in_provider: "password" } } }, data: removal,
  }), { code: "permission-denied" });

  const corrected = await removeAutomaticCleanerAssignment.run(managerRequest(removal));
  assert.deepEqual(corrected, {
    jobId, assignmentId: a.id, assignedCleanerIds: ["cleaner-b"], operationalStatus: "ASSIGNED", checklistContextRevision: 3,
  });
  const removed = (await a.ref.get()).data();
  assert.equal(removed.isActive, false);
  assert.equal(removed.removedByUid, "manager");
  assert.ok(removed.removedAt);
  assert.equal((await b.ref.get()).get("isActive"), true);
  assert.ok((await job.get()).get("offerDistributionClosedAt").isEqual(closedAt));
  assert.deepEqual(await offers(), originalOffers);
  assert.equal((await accept(jobId, uidC)).state, "already-taken");
  assert.equal((await accept(jobId, uidB)).state, "assigned");
  await assert.rejects(removeAutomaticCleanerAssignment.run(managerRequest(removal)), { code: "failed-precondition" });

  await removeAutomaticCleanerAssignment.run(managerRequest({ jobId, assignmentId: b.id }));
  const empty = (await job.get()).data();
  assert.deepEqual([empty.operationalStatus, empty.assignedCleanerIds, empty.checklistContextRevision], ["UNASSIGNED", [], 4]);
  assert.ok(empty.offerDistributionClosedAt.isEqual(closedAt));
  assert.deepEqual(await offers(), originalOffers);
  assert.equal((await accept(jobId, uidC)).state, "already-taken");
});

test("a spot freed by the manager is offered again only to the cleaners chosen now", async () => {
  const jobId = "auto-offered-again";
  await createJob(jobId, { cleanerPayout: 150 });
  const job = jobDocument(jobId);
  const invitation = job.collection("offers").doc("cleaner-b");
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  const offerTo = (...cleanerIds) => createAutomaticJobOffers.run(managerRequest({ jobId, cleanerIds }));
  await offerTo("cleaner-a", "cleaner-b", "cleaner-c");
  assert.equal((await respondToMyOffer.run(cleanerRequest(uidB, { jobId, status: "DECLINED" }))).state, "answered");
  assert.equal((await accept(jobId, uidA)).state, "assigned");
  await assert.rejects(offerTo("cleaner-b"), { code: "failed-precondition" });

  const [first] = (await job.collection("assignments").where("isActive", "==", true).get()).docs;
  await removeAutomaticCleanerAssignment.run(managerRequest({ jobId, assignmentId: first.id }));
  const before = await functionDatabase.doc(invitation.path).get();
  const declined = (await invitation.get()).data();
  assert.deepEqual(await offerTo("cleaner-b"), { jobId, count: 1 });

  const open = (await job.get()).data();
  assert.deepEqual([open.operationalStatus, open.assignedCleanerIds, open.offerDistributionClosedAt, open.firstAcceptClaim],
    ["OFFERED", [], undefined, undefined]);
  const again = (await invitation.get()).data();
  assert.deepEqual([again.status, again.respondedAt, again.offeredCompensation], ["PENDING", undefined, 150]);
  // A new invitation notifies again, can be sent as a link, and the earlier answer stays on record.
  const delivery = { organizationId: org, jobId, offerId: "cleaner-b", before, after: await functionDatabase.doc(invitation.path).get() };
  assert.equal(await recordCleanerOfferInboxEvent(functionDatabase, delivery), 1);
  assert.equal(await recordCleanerOfferInboxEvent(functionDatabase, delivery), 0);
  const managerDb = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  await assertSucceeds(managerDb.doc(invitation.path).update({ publicOfferTokenHash: "a".repeat(64) }));
  await assertFails(managerDb.doc(job.collection("offers").doc("cleaner-c").path).update({ publicOfferTokenHash: "c".repeat(64) }));
  assert.deepEqual(again.earlierInvitations, [
    { status: "DECLINED", createdAt: declined.createdAt, respondedAt: declined.respondedAt },
  ]);

  await sync(jobId);
  assert.deepEqual((await agendaFor("cleaner-b")).map(({ kind, offerStatus }) => [kind, offerStatus]), [["OFFER", "PENDING"]]);
  // Neither the cleaner who left nor the one who never answered the first time can take it.
  for (const [cleanerId, uid] of [["cleaner-a", uidA], ["cleaner-c", uidC]]) {
    assert.deepEqual(await agendaFor(cleanerId), []);
    assert.equal((await accept(jobId, uid)).state, "unavailable");
  }

  await offerTo("cleaner-c");
  await assert.rejects(offerTo("cleaner-b"), { code: "already-exists" });
  assert.equal((await accept(jobId, uidB)).state, "assigned");
  assert.equal((await accept(jobId, uidC)).state, "already-taken");
  const filled = (await job.get()).data();
  assert.deepEqual([filled.operationalStatus, filled.assignedCleanerIds], ["ASSIGNED", ["cleaner-b"]]);
  assert.ok(filled.offerDistributionClosedAt);
});

test("offering a freed team spot again keeps whoever stayed and respects a private replacement offer", async () => {
  const jobId = "auto-team-offered-again";
  await createJob(jobId, { requiredCleanerCount: 2 });
  const job = jobDocument(jobId);
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  const offerTo = (...cleanerIds) => createAutomaticJobOffers.run(managerRequest({ jobId, cleanerIds }));
  await offerTo("cleaner-a");
  assert.equal((await accept(jobId, uidA)).state, "assigned");
  // The manager's own choice closed the invitations, and stays on the team.
  await assignCleanerDirectly.run(managerRequest({ jobId, cleanerId: "cleaner-b" }));
  const [a] = (await job.collection("assignments").where("cleanerId", "==", "cleaner-a").get()).docs;
  await removeAutomaticCleanerAssignment.run(managerRequest({ jobId, assignmentId: a.id }));

  await assert.rejects(offerTo("cleaner-b"), { code: "already-exists" });
  const replacement = "replacement-" + "r".repeat(20);
  await job.collection("offers").doc(replacement).set({
    organizationId: org, jobId, cleanerId: "cleaner-a", cleanerName: "Ana Example", status: "PENDING",
    offerKind: "MANUAL_REPLACEMENT", replacementOfferId: replacement, scheduleRevision: 1,
    publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 86400000), createdAt: Timestamp.now(),
  });
  await job.update({ scheduleRevision: 1, manualReplacementOffer: {
    offerId: replacement, cleanerId: "cleaner-a", scheduleRevision: 1, issuedScheduleRevision: 1,
  } });
  await assert.rejects(offerTo("cleaner-c"), { code: "failed-precondition" });
  await job.collection("offers").doc(replacement).update({ status: "DECLINED" });

  await offerTo("cleaner-c");
  const open = (await job.get()).data();
  assert.deepEqual([open.operationalStatus, open.assignedCleanerIds, open.offerDistributionClosedAt], ["ASSIGNED", ["cleaner-b"], undefined]);
  assert.equal((await accept(jobId, uidC, { scheduleRevision: 1 })).state, "assigned");
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), ["cleaner-b", "cleaner-c"]);

  const [c] = (await job.collection("assignments").where("cleanerId", "==", "cleaner-c").get()).docs;
  await removeAutomaticCleanerAssignment.run(managerRequest({ jobId, assignmentId: c.id }));
  await job.update({ startedAt: Timestamp.now() });
  await assert.rejects(offerTo("cleaner-a"), { code: "failed-precondition" });
});

test("manager roster correction preserves a saved Checklist while Job status is still assigned", async () => {
  const jobId = "auto-two-slots-checklist-started";
  await createJob(jobId, { requiredCleanerCount: 2 });
  const job = jobDocument(jobId);
  await createAutomaticJobOffers.run(managerRequest({ jobId, cleanerIds: ["cleaner-a", "cleaner-b"] }));
  await link("cleaner-a");
  assert.equal((await accept(jobId, uidA)).state, "assigned");
  await createChecklistRun.run(managerRequest({ jobId }));
  const run = job.collection("checklistRuns").doc("initial");
  const itemId = (await run.get()).get("resolvedDefinition.sections")[0].items[0].id;
  const draft = run.collection("drafts").doc("current");
  await draft.set({ revision: 1, checklistAnswers: { [itemId]: "DONE" } }, { merge: true });
  const [active] = (await job.collection("assignments").where("isActive", "==", true).get()).docs;
  const beforeJob = (await job.get()).data();
  const beforeDraft = (await draft.get()).data();
  assert.equal(beforeJob.operationalStatus, "ASSIGNED");
  await assert.rejects(removeAutomaticCleanerAssignment.run(managerRequest({ jobId, assignmentId: active.id })),
    { code: "failed-precondition" });
  assert.deepEqual((await job.get()).data(), beforeJob);
  assert.deepEqual((await draft.get()).data(), beforeDraft);
  assert.deepEqual((await active.ref.get()).data(), active.data());
});

test("an open v2 batch retains pending offers on its rescheduled date", async () => {
  await createJob("auto-two-slots-reschedule", { requiredCleanerCount: 2 });
  const job = jobDocument("auto-two-slots-reschedule");
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-a", "cleaner-b"] }));
  await link("cleaner-a");
  await link("cleaner-b");
  assert.equal((await accept(job.id, uidA)).state, "assigned");
  const invitation = job.collection("offers").doc("cleaner-b");
  const original = (await invitation.get()).data();

  await rescheduleJob.run(managerRequest({ jobId: job.id, scheduledDate: dateKey(4), scheduledStart: "13:00" }));
  const partial = (await job.get()).data();
  assert.deepEqual(partial.assignedCleanerIds, ["cleaner-a"]);
  assert.equal(partial.offerDistributionClosedAt, undefined);
  await sync(job.id);
  const [kept] = (await agendaFor("cleaner-a")).filter(({ kind }) => kind === "ASSIGNED");
  assert.deepEqual([kept.scheduledDate, kept.scheduledStart], [dateKey(4), "13:00"]);
  const [pending] = (await agendaFor("cleaner-b")).filter(({ kind }) => kind === "OFFER");
  assert.deepEqual([pending.offerStatus, pending.scheduledDate, pending.scheduledStart], ["PENDING", dateKey(4), "13:00"]);
  assert.doesNotMatch(JSON.stringify(pending), /cleaner-a|Ana Example|assignedCleanerIds|private-|clientPrice|cleanerPayout/);
  const invite = (await invitation.get()).data();
  assert.equal(invite.status, "PENDING");
  assert.ok(invite.createdAt.isEqual(original.createdAt));
  assert.ok(invite.publicOfferExpiresAt.isEqual(original.publicOfferExpiresAt));
  assert.equal(invite.offeredChecklistContextRevision, original.offeredChecklistContextRevision);

  const db = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  await assertSucceeds(db.doc(invitation.path).update({ publicOfferTokenHash: "f".repeat(64) }));
  assert.equal((await accept(job.id, uidB, { scheduleRevision: 0 })).state, "stale-schedule");
  assert.equal((await accept(job.id, uidB, { scheduleRevision: 1 })).state, "assigned");
  const filled = (await job.get()).data();
  assert.deepEqual(filled.assignedCleanerIds, ["cleaner-a", "cleaner-b"]);
  assert.ok(filled.offerDistributionClosedAt);
});

test("automatic acceptance and a simultaneous manual assignment contend for the same slot", async () => {
  await link("cleaner-a");
  const job = await createAutomaticJob("auto-manager-race");
  await createAutomaticOffer(job.id, "cleaner-a");
  const [automatic, manual] = await Promise.allSettled([
    accept(job.id, uidA),
    assignCleanerDirectly.run(managerRequest({ jobId: job.id, cleanerId: "cleaner-b" })),
  ]);
  assert.equal(automatic.status, "fulfilled");
  const assignments = await assignmentsFor(job);
  assert.equal(assignments.length, 1);
  const winner = assignments[0].cleanerId;
  assert.deepEqual((await job.get()).data().assignedCleanerIds, [winner]);
  if (winner === "cleaner-a") {
    assert.equal(automatic.value.state, "assigned");
    assert.equal(manual.status, "rejected");
    assert.equal(manual.reason.code, "failed-precondition");
  } else {
    assert.equal(winner, "cleaner-b");
    assert.equal(manual.status, "fulfilled");
    assert.equal(automatic.value.state, "already-taken");
  }
});

test("automatic acceptance denies invalid sessions, cross-organization identities, and uninvited cleaners", async () => {
  const job = await createAutomaticJob("auto-identity");
  await createAutomaticOffer(job.id, "cleaner-a");
  await link("cleaner-a");
  await link("cleaner-b");
  const claims = hubClaimsByUid.get(uidA);
  await assert.rejects(respondToMyOffer.run({ data: { jobId: job.id, status: "ACCEPTED" } }), { code: "unauthenticated" });
  await assert.rejects(accept(job.id, uidA, {}, { ...claims, organizationId: "other-org" }), { code: "permission-denied" });
  await assert.rejects(accept(job.id, uidA, {}, { ...claims, cleanerId: "cleaner-b" }), { code: "permission-denied" });
  assert.equal((await accept(job.id, uidB, { cleanerId: "cleaner-a", organizationId: org })).state, "unavailable");

  await revokeCleanerHubAccess.run(managerRequest({ cleanerId: "cleaner-a" }));
  await assert.rejects(accept(job.id, uidA, {}, claims), { code: "permission-denied" });
  await link("cleaner-a");
  await admin.doc(`${root}/cleaners/cleaner-a`).update({ active: false });
  await assert.rejects(accept(job.id, uidA), { code: "permission-denied" });
  assert.deepEqual(await assignmentsFor(job), []);
});

test("automatic acceptance leaves expired, revoked, cancelled, already assigned, and in-progress Jobs untouched", async () => {
  await link("cleaner-a");
  const cases = [
    ["expired", "expired", { scheduledDate: dateKey(-3) }, { publicOfferExpiresAt: Timestamp.fromMillis(Date.now() - 5000) }],
    ["revoked", "unavailable", {}, { status: "REVOKED", revokedAt: Timestamp.now() }],
    ["declined", "answered", {}, { status: "DECLINED" }],
    ["archived", "unavailable", { archivedAt: Timestamp.now() }],
    ["cancelled", "unavailable", { operationalStatus: "CANCELLED" }],
    ["in-progress", "unavailable", { operationalStatus: "IN_PROGRESS" }],
    ["completed", "unavailable", { operationalStatus: "COMPLETED" }],
    ["assigned", "already-taken", { operationalStatus: "ASSIGNED", assignedCleanerIds: ["cleaner-b"] }],
    ["legacy-roster", "unavailable", { assignedCleanerId: "cleaner-b" }],
    ["multi-roster", "unavailable", { assignedCleanerIds: ["cleaner-b", "cleaner-c"] }],
    ["multiple-slots", "unavailable", { requiredCleanerCount: 2 }],
    ["revised", "unavailable", { checklistContextRevision: 1 }],
    ["wrong-offer-mode", "unavailable", {}, { offerDistributionMode: null }],
  ];
  for (const [name, state, jobData, offerData] of cases) {
    const job = await createAutomaticJob(`auto-${name}`, jobData);
    await createAutomaticOffer(job.id, "cleaner-a", offerData);
    const before = (await job.get()).data();
    assert.deepEqual(await accept(job.id, uidA), { state, status: state === "answered" ? "DECLINED" : null }, name);
    assert.deepEqual(await assignmentsFor(job), [], name);
    assert.deepEqual((await job.get()).data(), before, name);
  }
});

const publicAccept = (token, scheduleRevision = 0) =>
  requestPublicOffer("POST", token, { status: "ACCEPTED", scheduleRevision });

async function issueAutomaticLink(job, cleanerId) {
  const token = randomBytes(32).toString("base64url");
  const managerDb = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  await assertSucceeds(managerDb.doc(`${job.path}/offers/${cleanerId}`).update({
    publicOfferTokenHash: createHash("sha256").update(token).digest("hex"),
  }));
  return token;
}

test("two public confirmations compete for one automatic spot and the winner can reopen the same receipt", async () => {
  const job = jobDocument("automatic-link-race");
  await createJob(job.id);
  const ids = ["cleaner-a", "cleaner-b"];
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ids }));
  const tokens = await Promise.all(ids.map(id => issueAutomaticLink(job, id)));
  for (const token of tokens) {
    const open = await requestPublicOffer("GET", token);
    assert.equal(open.code, 200);
    assert.equal(open.body.offer.confirmationMode, autoMode);
    assert.equal(open.body.offer.status, "PENDING");
    assert.doesNotMatch(JSON.stringify(open.body), /keyCodeInfo|accessInstructions|private-|synthetic-job-instructions|clientPrice/);
  }
  const unaffected = await createAutomaticJob("separate-token-job");
  await createAutomaticOffer(unaffected.id, "cleaner-a");
  const triggerJob = functionDatabase.doc(job.path);
  const beforeConfirm = await triggerJob.get();
  const results = await Promise.all(tokens.map(token => publicAccept(token)));
  assert.deepEqual(results.map(result => result.code).sort(), [200, 410]);
  const winner = results.findIndex(result => result.code === 200);
  const loser = 1 - winner;
  assert.deepEqual(results[winner].body, { status: "ACCEPTED" });
  assert.deepEqual(results[loser].body, { error: "offer_already_taken" });
  const committed = (await job.get()).data();
  assert.deepEqual(committed.assignedCleanerIds, [ids[winner]]);
  assert.ok(committed.offerDistributionClosedAt);
  assert.deepEqual((await unaffected.get()).get("assignedCleanerIds"), []);
  assert.deepEqual(await assignmentsFor(unaffected), []);
  const assignments = await assignmentsFor(job);
  assert.equal(assignments.length, 1);
  assert.deepEqual([assignments[0].cleanerId, assignments[0].sourceOfferId,
    assignments[0].assignmentMethod, assignments[0].confirmationChannel, assignments[0].isActive],
    [ids[winner], ids[winner], autoMode, "WHATSAPP_LINK", true]);
  assert.ok(assignments[0].cleanerAcknowledgedAt);
  const managerDb = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  const storedAssignment = managerDb.doc(`${job.path}/assignments/${committed.firstAcceptClaim.assignmentId}`);
  await assertFails(storedAssignment.update({ confirmationChannel: "CLEANER_HUB" }));
  const winnerPage = await requestPublicOffer("GET", tokens[winner]);
  assert.equal(winnerPage.code, 200);
  assert.equal(winnerPage.body.offer.status, "ACCEPTED");
  assert.doesNotMatch(JSON.stringify(winnerPage.body), /keyCodeInfo|accessInstructions|private-|synthetic-job-instructions|clientPrice/);
  assert.deepEqual((await publicAccept(tokens[winner])).body, { status: "ACCEPTED" });
  assert.deepEqual((await requestPublicOffer("GET", tokens[loser])).body, { error: "offer_already_taken" });
  const notices = await job.collection("managerNotificationDeliveries").get();
  const confirmation = notices.docs.filter(doc => doc.get("eventType") === "AUTO_ASSIGNMENT_CONFIRMED");
  assert.equal(confirmation.length, 1);
  const receipt = await admin.doc(`${root}/managerNotificationInbox/${confirmation[0].id}`).get();
  const recipient = (await admin.doc(`${root}/cleaners/${ids[winner]}`).get()).get("name");
  const managerOnly = { confirmationChannel: "WHATSAPP_LINK", cleanerLabel: recipient };
  assert.deepEqual(receipt.get("linkConfirmation"), managerOnly);
  const managerInbox = await listNotificationInbox.run(managerRequest({ role: "MANAGER" }));
  assert.deepEqual(managerInbox.items.find(item => item.id === confirmation[0].id)?.linkConfirmation, managerOnly);
  assert.equal(await recordCleanerJobInboxEvents(functionDatabase, {
    organizationId: org, jobId: job.id, before: beforeConfirm, after: await triggerJob.get(), eventId: "automatic-link-confirmed",
  }), 1);
  await link(ids[winner]);
  const ownInbox = await listNotificationInbox.run(cleanerRequest(winner === 0 ? uidA : uidB, { role: "CLEANER" }));
  assert.ok(ownInbox.items.some(item => item.type === "AUTO_ASSIGNED"));
  assert.ok(ownInbox.items.every(item => !Object.hasOwn(item, "linkConfirmation")));
  assert.equal((await job.get()).get("checklistContextRevision"), 1);
  assert.deepEqual(await assignmentsFor(job), assignments);
});

test("manual multi-recipient confirmation accepts past interest and a Hub and link share the last spot", async () => {
  const job = jobDocument("manual-cross-channel");
  const ids = ["cleaner-a", "cleaner-b", "cleaner-c"];
  await createJob(job.id, { operationalStatus: "OFFERED", requiredCleanerCount: 2 });
  const tokens = await manualOffers(job.id, ids);
  await link("cleaner-b");
  await link("cleaner-c");
  await job.collection("offers").doc("cleaner-a").update({ status: "INTERESTED", respondedAt: Timestamp.now() });
  const earlier = await requestPublicOffer("GET", tokens["cleaner-a"]);
  assert.equal(earlier.body.offer.confirmationMode, autoMode);
  assert.equal(earlier.body.offer.status, "INTERESTED");
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), []);
  assert.deepEqual((await publicAccept(tokens["cleaner-a"])).body, { status: "ACCEPTED" });
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), ["cleaner-a"]);
  const secondLink = await requestPublicOffer("GET", tokens["cleaner-c"]);
  assert.equal(secondLink.code, 200);
  assert.equal(secondLink.body.offer.status, "PENDING");
  const [hub, external] = await Promise.all([accept(job.id, uidB), publicAccept(tokens["cleaner-c"])]);
  const hubWon = hub.state === "assigned";
  assert.deepEqual(hub, hubWon ? { state: "assigned", status: "ACCEPTED" } : { state: "already-taken", status: null });
  assert.equal(external.code, hubWon ? 410 : 200);
  assert.deepEqual(external.body, hubWon ? { error: "offer_already_taken" } : { status: "ACCEPTED" });
  const last = hubWon ? "cleaner-b" : "cleaner-c";
  const late = hubWon ? "cleaner-c" : "cleaner-b";
  const assigned = (await assignmentsFor(job)).sort((a, b) => a.cleanerId.localeCompare(b.cleanerId));
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), ["cleaner-a", last]);
  assert.deepEqual(assigned.map(({ cleanerId, assignmentMethod, confirmationChannel }) =>
    [cleanerId, assignmentMethod, confirmationChannel]), [
    ["cleaner-a", autoMode, "WHATSAPP_LINK"], [last, autoMode, hubWon ? "CLEANER_HUB" : "WHATSAPP_LINK"],
  ]);
  assert.deepEqual((await requestPublicOffer("GET", tokens[late])).body, { error: "offer_already_taken" });
  assert.deepEqual((await publicAccept(tokens[late])).body, { error: "offer_already_taken" });
  await sync(job.id);
  const closed = (await agendaFor(late)).find(entry => entry.jobId === job.id);
  assert.deepEqual([closed.kind, closed.offerStatus], ["OFFER", "ALREADY_TAKEN"]);
  assert.doesNotMatch(JSON.stringify(closed), /private-door-code|private-access|synthetic-job-instructions|assignedCleanerIds/);
  const events = await job.collection("managerNotificationDeliveries").get();
  const forA = events.docs.filter(doc => doc.get("eventType") === "ASSIGNMENT_CONFIRMED" && doc.get("cleanerId") === "cleaner-a");
  assert.equal(forA.length, 1);
  const inbox = await admin.doc(`${root}/managerNotificationInbox/${forA[0].id}`).get();
  assert.deepEqual(inbox.get("linkConfirmation"), { confirmationChannel: "WHATSAPP_LINK", cleanerLabel: "cleaner-a" });
});

test("manual confirmation with one open spot closes both untouched and previously interested invitations", async () => {
  const job = jobDocument("one-manual-spot");
  await createJob(job.id, { operationalStatus: "OFFERED" });
  const tokens = await manualOffers(job.id, ["cleaner-a", "cleaner-b", "cleaner-c"]);
  const interest = await requestPublicOffer("POST", tokens["cleaner-b"], { status: "INTERESTED" });
  assert.deepEqual([interest.code, interest.body], [200, { status: "INTERESTED" }]);
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), []);
  assert.equal((await publicAccept(tokens["cleaner-a"])).code, 200);
  for (const cleanerId of ["cleaner-b", "cleaner-c"]) {
    const late = await publicAccept(tokens[cleanerId]);
    assert.deepEqual([late.code, late.body], [410, { error: "offer_already_taken" }]);
  }
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), ["cleaner-a"]);
  assert.equal((await assignmentsFor(job)).length, 1);
});

test("expired, withdrawn, replaced and archived invitations cannot claim a public spot", async () => {
  for (const state of ["expired", "revoked", "replaced", "archived", "archived-offer"]) {
    const job = await createAutomaticJob(`closed-link-${state}`, state === "expired" ? { scheduledDate: dateKey(-3) } : {});
    const { token, offer } = await createAutomaticOffer(job.id, "cleaner-a");
    if (state === "expired") await offer.update({ publicOfferExpiresAt: Timestamp.fromMillis(Date.now() - 10_000) });
    if (state === "revoked") await offer.update({ status: "REVOKED", revokedAt: Timestamp.now() });
    if (state === "archived") await job.update({ archivedAt: Timestamp.now() });
    if (state === "archived-offer") await offer.update({ archivedAt: Timestamp.now() });
    if (state === "replaced") await issueAutomaticLink(job, "cleaner-a");
    const before = (await job.get()).data();
    for (const answer of [await requestPublicOffer("GET", token), await publicAccept(token)]) {
      assert.equal(answer.code, state === "replaced" ? 404 : 410, state);
    }
    assert.deepEqual((await job.get()).data(), before, state);
    assert.deepEqual(await assignmentsFor(job), [], state);
    assert.equal((await job.collection("managerNotificationDeliveries").get()).size, 0, state);
  }
});


test("the manager explicitly opts in once; a browser cannot forge automatic responses, mode, or assignment", async () => {
  await createJob("auto-opt-in");
  await link("cleaner-a");
  const job = jobDocument("auto-opt-in");
  const payload = { jobId: job.id, cleanerIds: ["cleaner-a", "cleaner-b"] };
  await assert.rejects(createAutomaticJobOffers.run(cleanerRequest(uidA, payload)), { code: "permission-denied" });
  const managerDb = environment.authenticatedContext("manager", { firebase: { sign_in_provider: "password" } }).firestore();
  const browserJob = managerDb.doc(job.path);
  await assertFails(browserJob.update({ offerDistributionMode: autoMode }));
  await createAutomaticJobOffers.run(managerRequest(payload));
  const offerPath = `${job.path}/offers/cleaner-a`;
  const offer = (await admin.doc(offerPath).get()).data();
  assert.equal(offer.status, "PENDING");
  assert.equal(offer.offerDistributionMode, autoMode);
  assert.equal(offer.offeredChecklistContextRevision, 0);
  assert.ok(offer.publicOfferExpiresAt.toMillis() > Date.now());
  assert.deepEqual([(await job.get()).data().offerDistributionMode, (await job.get()).data().operationalStatus], [autoMode, "OFFERED"]);
  assert.equal(offer.offeredCompensation, 150);
  await assert.rejects(createAutomaticJobOffers.run(managerRequest(payload)), { code: "already-exists" });

  await assertFails(browserJob.update({ offerDistributionMode: "MANUAL" }));
  await assertFails(browserJob.update({ firstAcceptClaim: { cleanerId: "cleaner-a" } }));
  await assertFails(browserJob.update({ assignedCleanerIds: ["cleaner-a"], operationalStatus: "ASSIGNED", checklistContextRevision: 1 }));
  await assertFails(managerDb.doc(offerPath).update({ status: "ACCEPTED", respondedAt: new Date() }));
  await assertFails(managerDb.doc(offerPath).update({ status: "INTERESTED", respondedAt: new Date() }));
  await assertFails(managerDb.doc(`${job.path}/offers/cleaner-c`).set({ jobId: job.id, cleanerId: "cleaner-c", status: "PENDING" }));
  await assertFails(cleanerDb(uidA).doc(offerPath).update({ status: "ACCEPTED" }));
  await assertFails(cleanerDb(uidA).doc(job.path).update({ assignedCleanerIds: ["cleaner-a"] }));

  // The same authorized revocation write made by the manager browser.
  await assertSucceeds(managerDb.doc(offerPath).update({ status: "REVOKED", revokedAt: serverTimestamp() }));
  assert.equal((await accept(job.id, uidA)).state, "unavailable");
  assert.deepEqual(await assignmentsFor(job), []);
});

test("browser Job and Offer writes cannot forge or remove versioned automatic provenance", async () => {
  const db = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  const batch = { version: 2, capacity: 2, openingContextRevision: 0, currentContextRevision: 0 };
  const lastAcceptance = { cleanerId: "cleaner-a", assignmentId: "forged" };
  for (const fields of [{ automaticOfferBatch: batch }, { lastAutomaticOfferAcceptance: lastAcceptance }]) {
    await assertFails(db.doc(`${root}/jobs/forged-new`).set({
      organizationId: org, schemaVersion: 2, operationalStatus: "UNASSIGNED", assignedCleanerIds: [], ...fields,
    }));
  }

  await createJob("manual-provenance");
  const manual = db.doc(`${root}/jobs/manual-provenance`);
  await assertFails(manual.update({ automaticOfferBatch: batch }));
  await assertFails(manual.update({ lastAutomaticOfferAcceptance: lastAcceptance }));
  for (const fields of [{ automaticOfferBatchVersion: 2 }, { acceptedAssignmentId: "forged" }]) {
    await assertFails(manual.collection("offers").doc("forged").set({
      jobId: manual.id, cleanerId: "cleaner-a", status: "PENDING", ...fields,
    }));
  }
  const ordinaryOffer = manual.collection("offers").doc("ordinary");
  await assertSucceeds(ordinaryOffer.set({ jobId: manual.id, cleanerId: "cleaner-a", status: "PENDING" }));
  await assertFails(ordinaryOffer.update({ automaticOfferBatchVersion: 2 }));
  await assertFails(ordinaryOffer.update({ acceptedAssignmentId: "forged" }));

  await createJob("automatic-provenance", { requiredCleanerCount: 2 });
  await createAutomaticJobOffers.run(managerRequest({ jobId: "automatic-provenance", cleanerIds: ["cleaner-a", "cleaner-b"] }));
  await link("cleaner-a");
  assert.equal((await accept("automatic-provenance", uidA)).state, "assigned");
  const automatic = db.doc(`${root}/jobs/automatic-provenance`);
  await assertFails(automatic.update({ "automaticOfferBatch.capacity": 3 }));
  await assertFails(automatic.update({ automaticOfferBatch: null }));
  await assertFails(automatic.update({ lastAutomaticOfferAcceptance: null }));
});

async function rescheduleWithInbox(job, day, scheduledStart) {
  const triggerRef = functionDatabase.doc(job.path);
  const before = await triggerRef.get();
  const scheduledDate = dateKey(day);
  const result = await rescheduleJob.run(managerRequest({ jobId: job.id, scheduledDate, scheduledStart }));
  const after = await triggerRef.get();
  const delivery = {
    organizationId: org, jobId: job.id, before, after, eventId: `${job.id}-revision-${result.scheduleRevision}`,
  };
  const people = after.get("schemaVersion") === 2
    ? after.get("assignedCleanerIds") : [after.get("assignedCleanerId")].filter(Boolean);
  assert.equal(await recordCleanerJobInboxEvents(functionDatabase, delivery), people.length);
  assert.equal(await recordCleanerJobInboxEvents(functionDatabase, delivery), 0);
  return { ...result, scheduledDate, scheduledStart };
}

async function reschedulePrompt(uid, scheduleRevision) {
  const { items } = await listNotificationInbox.run(cleanerRequest(uid, { role: "CLEANER" }));
  const item = items.find(({ type, reschedule }) => type === "RESCHEDULED" && reschedule?.scheduleRevision === scheduleRevision);
  assert.ok(item, "assigned cleaner sees the current reschedule prompt in her Inbox");
  return item;
}

function answerReschedule(uid, eventId, scheduleRevision, decision, claims) {
  return respondToMyReschedule.run(cleanerRequest(uid, { eventId, scheduleRevision, decision }, claims));
}

function answerAgendaReschedule(uid, jobId, scheduleRevision, decision, claims) {
  return respondToMyReschedule.run(cleanerRequest(uid, { jobId, scheduleRevision, decision }, claims));
}

async function assignedReschedule(cleanerId, jobId) {
  const snapshot = await admin.doc(`${root}/cleanerAgenda/${cleanerId}__${jobId}`).get();
  return snapshot.get("reschedule");
}

test("reschedule confirmation is private and one final response belongs to each active assignment", async () => {
  const job = jobDocument("reschedule-own-confirmation");
  await createJob(job.id, { requiredCleanerCount: 2 });
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  for (const cleanerId of ["cleaner-a", "cleaner-b"]) {
    await assignCleanerDirectly.run(managerRequest({ jobId: job.id, cleanerId }));
  }
  const moved = await rescheduleWithInbox(job, 4, "12:15");
  const [promptA, promptB] = await Promise.all([
    reschedulePrompt(uidA, moved.scheduleRevision), reschedulePrompt(uidB, moved.scheduleRevision),
  ]);
  assert.notEqual(promptA.id, promptB.id);
  await sync(job.id);
  for (const prompt of [promptA, promptB]) {
    assert.equal(prompt.jobId, job.id);
    assert.deepEqual(prompt.reschedule, {
      state: "PENDING", scheduleRevision: moved.scheduleRevision, scheduledDate: moved.scheduledDate, scheduledStart: "12:15",
      previousScheduledDate: dateKey(3), previousScheduledStart: "10:30",
    });
    assert.doesNotMatch(JSON.stringify(prompt), /private-|synthetic-job-instructions|clientPrice|cleanerPayout|assignmentId|byCleaner|cleaner-[abc]/);
  }
  assert.equal((await listNotificationInbox.run(cleanerRequest(uidC, { role: "CLEANER" }))).items.length, 0);
  assert.deepEqual(await assignedReschedule("cleaner-a", job.id), promptA.reschedule);
  assert.deepEqual(await assignedReschedule("cleaner-b", job.id), promptB.reschedule);
  assert.equal(await assignedReschedule("cleaner-c", job.id), undefined);
  const agendaPath = `${root}/cleanerAgenda/cleaner-a__${job.id}`;
  const foreignClaims = { ...hubClaimsByUid.get(uidA), organizationId: "other-org" };
  await assertFails(cleanerDb(uidC).doc(agendaPath).get());
  await assertFails(cleanerDb(uidA, foreignClaims).doc(agendaPath).get());
  const before = (await job.get()).data();
  const payload = { eventId: promptA.id, scheduleRevision: moved.scheduleRevision, decision: "CONFIRMED" };
  await assert.rejects(respondToMyReschedule.run({ data: payload }), { code: "unauthenticated" });
  await assert.rejects(respondToMyReschedule.run(managerRequest(payload)), { code: "permission-denied" });
  await assert.rejects(respondToMyReschedule.run(cleanerRequest(uidB, payload)), { code: "permission-denied" });
  await assert.rejects(respondToMyReschedule.run(cleanerRequest(uidC, payload)), { code: "permission-denied" });
  await assert.rejects(respondToMyReschedule.run(cleanerRequest(uidA, payload, {
    ...hubClaimsByUid.get(uidA), organizationId: "other-org",
  })), { code: "permission-denied" });
  await assert.rejects(answerAgendaReschedule(uidC, job.id, moved.scheduleRevision, "DECLINED"));
  await assert.rejects(answerAgendaReschedule(uidA, job.id, moved.scheduleRevision, "DECLINED", foreignClaims),
    { code: "permission-denied" });
  await assert.rejects(respondToMyReschedule.run(cleanerRequest(uidA, { ...payload, jobId: job.id })),
    { code: "invalid-argument" });
  assert.deepEqual((await job.get()).data(), before);
  const managerDb = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  await assertFails(managerDb.doc(job.path).update({ "scheduleConfirmation.byCleaner.cleaner-a.state": "CONFIRMED" }));
  await assertFails(cleanerDb(uidA).doc(job.path).update({ "scheduleConfirmation.byCleaner.cleaner-a.state": "CONFIRMED" }));

  const outcome = { state: "CONFIRMED", scheduleRevision: moved.scheduleRevision };
  const answer = (decision) => answerReschedule(uidA, promptA.id, moved.scheduleRevision, decision);
  const fromAgenda = () => answerAgendaReschedule(uidA, job.id, moved.scheduleRevision, "CONFIRMED");
  assert.deepEqual(await Promise.all([fromAgenda(), answer("CONFIRMED")]), [outcome, outcome]);
  const committed = (await job.get()).data();
  const audit = job.collection("scheduleHistory").doc(String(moved.scheduleRevision)).collection("responses");
  const [record] = (await audit.get()).docs;
  assert.equal(record.id, "cleaner-a");
  assert.deepEqual([record.get("state"), record.get("actorUid"), record.get("scheduleRevision")],
    ["CONFIRMED", uidA, moved.scheduleRevision]);
  assert.ok(record.get("respondedAt"));
  assert.deepEqual(await answer("DECLINED"), outcome);
  assert.deepEqual((await job.get()).data(), committed);
  const replay = (await audit.get()).docs;
  assert.equal(replay.length, 1);
  assert.deepEqual(replay[0].data(), record.data());
  assert.equal(committed.scheduleConfirmation.byCleaner["cleaner-a"].state, "CONFIRMED");
  assert.equal(committed.scheduleConfirmation.byCleaner["cleaner-b"].state, "PENDING");
  assert.deepEqual(committed.assignedCleanerIds, ["cleaner-a", "cleaner-b"]);
  assert.equal((await reschedulePrompt(uidA, moved.scheduleRevision)).reschedule.state, "CONFIRMED");
  await sync(job.id);
  assert.deepEqual(await assignedReschedule("cleaner-a", job.id), { ...promptA.reschedule, state: "CONFIRMED" });
  assert.deepEqual(await assignedReschedule("cleaner-b", job.id), promptB.reschedule);

  const claimsB = hubClaimsByUid.get(uidB);
  await revokeCleanerHubAccess.run(managerRequest({ cleanerId: "cleaner-b" }));
  await assert.rejects(answerReschedule(uidB, promptB.id, moved.scheduleRevision, "CONFIRMED", claimsB), { code: "permission-denied" });
  assert.equal((await audit.get()).size, 1);
});

test("legacy agenda lookups disclose only this cleaner's current revision and leave the projection untouched", async () => {
  for (const id of ["cleaner-a", "cleaner-b"]) await link(id);
  const mine = jobDocument("legacy-agenda-mine");
  const other = jobDocument("legacy-agenda-other");
  for (const [job, cleanerId] of [[mine, "cleaner-a"], [other, "cleaner-b"]]) {
    await createJob(job.id);
    await assignCleanerDirectly.run(managerRequest({ jobId: job.id, cleanerId }));
    await rescheduleWithInbox(job, 4, "14:30");
    await sync(job.id);
  }
  const revision = (await mine.get()).get("scheduleRevision");
  const ownEntry = admin.doc(`${root}/cleanerAgenda/cleaner-a__${mine.id}`);
  const expected = (await ownEntry.get()).get("reschedule");
  assert.equal(expected.previousScheduledStart, "10:30");
  await ownEntry.update({ reschedule: FieldValue.delete() });
  const before = await ownEntry.get();
  const agendaRevisions = [
    { jobId: mine.id, scheduleRevision: revision },
    { jobId: other.id, scheduleRevision: revision },
    { jobId: "other-job", scheduleRevision: revision },
  ];
  const lookup = (uid, requested, claims) => listNotificationInbox.run(
    cleanerRequest(uid, { role: "CLEANER", agendaRevisions: requested }, claims),
  );
  assert.deepEqual(await lookup(uidA, agendaRevisions), {
    confirmations: [{ jobId: mine.id, scheduleRevision: revision, reschedule: expected }],
  });
  assert.deepEqual(await lookup(uidB, [{ jobId: mine.id, scheduleRevision: revision }]), { confirmations: [] });
  assert.deepEqual(await lookup(uidA, [{ jobId: mine.id, scheduleRevision: revision + 1 }]), { confirmations: [] });
  await assert.rejects(lookup(uidA, agendaRevisions, { ...hubClaimsByUid.get(uidA), organizationId: "other-org" }),
    { code: "permission-denied" });
  await assert.rejects(listNotificationInbox.run(managerRequest({ role: "MANAGER", agendaRevisions })));
  assert.ok((await ownEntry.get()).updateTime.isEqual(before.updateTime));
});

test("the cleaner can answer on the agenda before the reschedule Inbox trigger arrives", async () => {
  const job = jobDocument("schedule-before-inbox");
  await createJob(job.id);
  await link("cleaner-a");
  await assignCleanerDirectly.run(managerRequest({ jobId: job.id, cleanerId: "cleaner-a" }));
  const target = functionDatabase.doc(job.path);
  const before = await target.get();
  const moved = await rescheduleJob.run(managerRequest({ jobId: job.id, scheduledDate: dateKey(6), scheduledStart: "12:30" }));
  const after = await target.get();
  await sync(job.id);
  const agenda = await assignedReschedule("cleaner-a", job.id);
  assert.equal(agenda.state, "PENDING");
  const unread = await listNotificationInbox.run(cleanerRequest(uidA, { role: "CLEANER" }));
  assert.ok(!unread.items.some(({ type }) => type === "RESCHEDULED"));
  assert.equal((await answerAgendaReschedule(uidA, job.id, agenda.scheduleRevision, "CONFIRMED")).state, "CONFIRMED");
  await recordCleanerJobInboxEvents(functionDatabase, { organizationId: org, jobId: job.id, before, after, eventId: "delayed-revision" });
  const delivered = await reschedulePrompt(uidA, moved.scheduleRevision);
  assert.deepEqual(delivered.reschedule, { ...agenda, state: "CONFIRMED" });
});

test("a schedule with no previous time or date is still answerable without inventing earlier values", async () => {
  await link("cleaner-a");
  for (const previousDate of [dateKey(3), null]) {
    const job = jobDocument(previousDate ? "previous-date-only" : "previous-unscheduled");
    await createJob(job.id, { scheduledDate: previousDate, scheduledStart: null });
    await assignCleanerDirectly.run(managerRequest({ jobId: job.id, cleanerId: "cleaner-a" }));
    const moved = await rescheduleWithInbox(job, 5, "15:00");
    const inbox = await listNotificationInbox.run(cleanerRequest(uidA, { role: "CLEANER" }));
    await sync(job.id);
    const agenda = await assignedReschedule("cleaner-a", job.id);
    assert.deepEqual(agenda, {
      state: "PENDING", scheduleRevision: moved.scheduleRevision, scheduledDate: moved.scheduledDate,
      scheduledStart: "15:00", ...(previousDate ? { previousScheduledDate: previousDate } : {}),
    });
    assert.ok(inbox.items.some(({ reschedule }) => reschedule?.state === "PENDING"
      && reschedule.scheduledStart === "15:00" && reschedule.previousScheduledDate === (previousDate ?? undefined)
      && reschedule.previousScheduledStart === undefined));
    assert.equal((await answerAgendaReschedule(uidA, job.id, moved.scheduleRevision, "CONFIRMED")).state, "CONFIRMED");
  }
});

test("reschedule decline removes only that assignment, audits once, and keeps a filled batch closed", async () => {
  const job = jobDocument("reschedule-decline-one");
  await createJob(job.id, { requiredCleanerCount: 2 });
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-a", "cleaner-b", "cleaner-c"] }));
  assert.equal((await accept(job.id, uidA)).state, "assigned");
  assert.equal((await accept(job.id, uidB)).state, "assigned");
  const closedAt = (await job.get()).get("offerDistributionClosedAt");
  const originalOffers = (await job.collection("offers").get()).docs.map((doc) => doc.data());
  const moved = await rescheduleWithInbox(job, 5, "09:45");
  const prompt = await reschedulePrompt(uidA, moved.scheduleRevision);
  const before = (await job.get()).data();
  const assignmentId = before.scheduleConfirmation.byCleaner["cleaner-a"].assignmentId;
  assert.ok(assignmentId);
  const result = { state: "DECLINED", scheduleRevision: moved.scheduleRevision };
  assert.deepEqual(await answerAgendaReschedule(uidA, job.id, moved.scheduleRevision, "DECLINED"), result);
  assert.deepEqual(await answerReschedule(uidA, prompt.id, moved.scheduleRevision, "DECLINED"), result);

  const after = (await job.get()).data();
  assert.deepEqual([after.assignedCleanerIds, after.operationalStatus, after.checklistContextRevision],
    [["cleaner-b"], "ASSIGNED", before.checklistContextRevision + 1]);
  assert.ok(after.offerDistributionClosedAt.isEqual(closedAt));
  assert.equal(after.scheduleConfirmation.byCleaner["cleaner-a"].state, "DECLINED");
  assert.equal(after.scheduleConfirmation.byCleaner["cleaner-b"].state, "PENDING");
  const assignment = (await job.collection("assignments").doc(assignmentId).get()).data();
  assert.deepEqual([
    assignment.cleanerId, assignment.isActive, assignment.removedByUid, assignment.removalReason, assignment.removalScheduleRevision,
  ], ["cleaner-a", false, uidA, "RESCHEDULE_DECLINED", moved.scheduleRevision]);
  assert.ok(assignment.removedAt);
  assert.equal((await job.collection("assignments").where("isActive", "==", true).get()).size, 1);
  const audit = job.collection("scheduleHistory").doc(String(moved.scheduleRevision)).collection("responses");
  assert.equal((await audit.get()).size, 1);
  const record = (await audit.doc("cleaner-a").get()).data();
  assert.deepEqual([record.state, record.actorUid, record.assignmentId], ["DECLINED", uidA, assignmentId]);
  assert.ok(record.respondedAt);
  assert.deepEqual((await job.collection("offers").get()).docs.map((doc) => doc.data()), originalOffers);
  assert.equal((await accept(job.id, uidC, { scheduleRevision: moved.scheduleRevision })).state, "already-taken");
  assert.equal((await job.collection("managerNotificationDeliveries").where("eventType", "==", "RESCHEDULE_DECLINED").get()).size, 1);
  const manager = await listNotificationInbox.run(managerRequest({ role: "MANAGER" }));
  assert.equal(manager.items.filter((item) => item.type === "RESCHEDULE_DECLINED").length, 1);
  assert.equal((await reschedulePrompt(uidB, moved.scheduleRevision)).reschedule.state, "PENDING");
  await sync(job.id);
  assert.equal(await assignedReschedule("cleaner-a", job.id), undefined);
  assert.equal((await assignedReschedule("cleaner-b", job.id)).state, "PENDING");
  const former = (await listNotificationInbox.run(cleanerRequest(uidA, { role: "CLEANER" }))).items.find(({ id }) => id === prompt.id);
  assert.equal(former.openable, false);
  assert.equal(former.jobId, undefined);
  assert.equal(former.reschedule?.previousScheduledDate, undefined);
  assert.equal(former.serviceLabel, null);
});

test("a previous invitee can privately express interest in a new manual replacement without reopening the automatic batch", async () => {
  const job = jobDocument("reschedule-replacement-interest");
  const hourly = { mode: "HOURLY", rateCents: 3125 };
  await createJob(job.id, { requiredCleanerCount: 2, pay: hourly });
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-a", "cleaner-b", "cleaner-c"] }));
  assert.equal((await accept(job.id, uidA)).state, "assigned");
  assert.equal((await accept(job.id, uidB)).state, "assigned");
  const originalOffer = job.collection("offers").doc("cleaner-c");
  const original = (await originalOffer.get()).data();
  const closedAt = (await job.get()).get("offerDistributionClosedAt");
  const moved = await rescheduleWithInbox(job, 5, "10:45");
  const prompt = await reschedulePrompt(uidA, moved.scheduleRevision);
  await answerReschedule(uidA, prompt.id, moved.scheduleRevision, "DECLINED");

  const payload = { jobId: job.id, cleanerId: "cleaner-c", scheduleRevision: moved.scheduleRevision };
  await assert.rejects(createManualReplacementOffer.run(cleanerRequest(uidC, payload)), { code: "permission-denied" });
  const request = () => createManualReplacementOffer.run(managerRequest(payload));
  const [created, repeated] = await Promise.all([request(), request()]);
  assert.match(created.offerId, /^replacement-[A-Za-z0-9]{20}$/);
  assert.deepEqual(repeated, created);
  const ref = job.collection("offers").doc(created.offerId);
  const raw = (await ref.get()).data();
  assert.deepEqual(raw.offeredPay, hourly);
  assert.equal(raw.offeredCompensation, undefined);
  assert.deepEqual([raw.offerKind, raw.cleanerId, raw.status, raw.scheduleRevision, raw.publicOfferTokenHash],
    ["MANUAL_REPLACEMENT", "cleaner-c", "PENDING", moved.scheduleRevision, undefined]);
  assert.deepEqual((await originalOffer.get()).data(), original);
  const managerDb = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  await assertFails(managerDb.doc(ref.path).update({ publicOfferTokenHash: "e".repeat(64) }));
  await assertFails(cleanerDb(uidC).doc(ref.path).get());

  await sync(job.id);
  const targetAgenda = await assertSucceeds(cleanerDb(uidC).doc(`${root}/cleanerAgenda/cleaner-c__${job.id}`).get());
  assert.deepEqual([targetAgenda.get("replacementOfferId"), targetAgenda.get("scheduledDate"), targetAgenda.get("scheduledStart")],
    [created.offerId, moved.scheduledDate, "10:45"]);
  await assertFails(cleanerDb(uidB).doc(targetAgenda.ref.path).get());
  const jobBeforeInterest = (await job.get()).data();
  const options = { offerId: created.offerId, scheduleRevision: moved.scheduleRevision };
  assert.equal((await accept(job.id, uidA, options)).state, "unavailable");
  assert.equal((await accept(job.id, uidC, options)).state, "unavailable");
  assert.equal((await accept(job.id, uidC, { scheduleRevision: moved.scheduleRevision })).state, "already-taken");
  const interest = (revision) => respondToMyOffer.run(cleanerRequest(uidC, {
    jobId: job.id, status: "INTERESTED", offerId: created.offerId, scheduleRevision: revision,
  }));
  assert.deepEqual(await interest(0), { state: "stale-schedule", status: null });
  const assign = () => assignCleanerDirectly.run(managerRequest({
    jobId: job.id, cleanerId: "cleaner-c", replacementOfferId: created.offerId,
  }));
  await assert.rejects(assign(), (error) => error.details?.reason === "replacement-unavailable");
  assert.deepEqual(await interest(moved.scheduleRevision), { state: "answered", status: "INTERESTED" });
  assert.deepEqual((await job.get()).data(), jobBeforeInterest);

  const assigned = await assign();
  assert.deepEqual(assigned.assignedCleanerIds, ["cleaner-b", "cleaner-c"]);
  const restored = (await job.get()).data();
  assert.deepEqual(restored.assignedCleanerIds, ["cleaner-b", "cleaner-c"]);
  assert.ok(restored.offerDistributionClosedAt.isEqual(closedAt));
  const assignment = (await job.collection("assignments").doc(assigned.assignmentId).get()).data();
  assert.deepEqual([assignment.cleanerId, assignment.sourceOfferId, assignment.replacementOfferId, assignment.isActive],
    ["cleaner-c", created.offerId, created.offerId, true]);
  const selected = (await ref.get()).data();
  assert.deepEqual([selected.status, selected.replacementAssignmentId], ["SELECTED", assigned.assignmentId]);
  assert.equal((await assign()).assignmentId, assigned.assignmentId);
  assert.deepEqual((await originalOffer.get()).data(), original);
  assert.equal((await accept(job.id, uidC, { scheduleRevision: moved.scheduleRevision })).state, "already-taken");
});

test("manual replacement waits for current automatic offers to become exhausted", async () => {
  const job = jobDocument("reschedule-replacement-exhaustion");
  await createJob(job.id, { requiredCleanerCount: 2, cleanerPayout: 150.01 });
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-a", "cleaner-b"] }));
  assert.equal((await accept(job.id, uidA)).state, "assigned");
  const moved = await rescheduleWithInbox(job, 4, "11:00");
  const prompt = await reschedulePrompt(uidA, moved.scheduleRevision);
  await answerReschedule(uidA, prompt.id, moved.scheduleRevision, "DECLINED");
  const original = job.collection("offers").doc("cleaner-b");
  const request = () => createManualReplacementOffer.run(managerRequest({
    jobId: job.id, cleanerId: "cleaner-c", scheduleRevision: moved.scheduleRevision,
  }));
  const before = (await job.get()).data();
  assert.equal(before.offerDistributionClosedAt, undefined);
  assert.deepEqual(before.assignedCleanerIds, []);
  await assert.rejects(request(), (error) => error.details?.reason === "automatic-offers-active");
  assert.deepEqual((await job.get()).data(), before);
  assert.equal((await job.collection("offers").get()).size, 2);

  assert.deepEqual(await respondToMyOffer.run(cleanerRequest(uidB, {
    jobId: job.id, status: "DECLINED", scheduleRevision: moved.scheduleRevision,
  })), { state: "answered", status: "DECLINED" });
  const answered = (await original.get()).data();
  const replacement = await request();
  const saved = (await job.collection("offers").doc(replacement.offerId).get()).data();
  assert.deepEqual([saved.offeredCompensation, saved.offeredFirstSlotExtraCents, saved.fixedHousePay],
    [75, 1, { totalCents: 15001, teamSize: 2 }]);
  await sync(job.id);
  const [visible] = await agendaFor("cleaner-c");
  assert.deepEqual([visible.offeredCompensation, visible.offeredFirstSlotExtraCents, visible.offeredPayEstimated], [75, 1, true]);
  assert.equal(visible.fixedHousePay, undefined);
  assert.match(replacement.offerId, /^replacement-[A-Za-z0-9]{20}$/);
  assert.ok((await job.get()).get("offerDistributionClosedAt"));
  assert.deepEqual((await original.get()).data(), answered);
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), []);
  assert.equal((await job.collection("offers").get()).size, 3);
});

test("a response racing a newer reschedule cannot settle the newer generation", async () => {
  const job = jobDocument("reschedule-stale-race");
  await createJob(job.id);
  await link("cleaner-a");
  await assignCleanerDirectly.run(managerRequest({ jobId: job.id, cleanerId: "cleaner-a" }));
  const prior = await rescheduleWithInbox(job, 4, "12:00");
  const oldPrompt = await reschedulePrompt(uidA, prior.scheduleRevision);
  await sync(job.id);
  const firstAgendaRevision = (await assignedReschedule("cleaner-a", job.id)).scheduleRevision;
  const [reply, refreshed] = await Promise.allSettled([
    answerReschedule(uidA, oldPrompt.id, prior.scheduleRevision, "CONFIRMED"),
    rescheduleWithInbox(job, 5, "14:00"),
  ]);
  assert.equal(refreshed.status, "fulfilled");
  const current = refreshed.value;
  if (reply.status === "fulfilled") {
    assert.deepEqual(reply.value, { state: "CONFIRMED", scheduleRevision: prior.scheduleRevision });
  } else {
    assert.equal(reply.reason.details?.reason, "stale-schedule");
  }
  const read = (revision) => job.collection("scheduleHistory").doc(String(revision)).collection("responses").get();
  assert.equal((await read(prior.scheduleRevision)).size, Number(reply.status === "fulfilled"));
  assert.equal((await read(current.scheduleRevision)).size, 0);
  const currentPrompt = await reschedulePrompt(uidA, current.scheduleRevision);
  assert.equal(currentPrompt.reschedule.state, "PENDING");
  assert.equal(currentPrompt.reschedule.previousScheduledDate, prior.scheduledDate);
  assert.equal(currentPrompt.reschedule.previousScheduledStart, prior.scheduledStart);
  await sync(job.id);
  assert.deepEqual(await assignedReschedule("cleaner-a", job.id), currentPrompt.reschedule);
  const stale = (error) => error.details?.reason === "stale-schedule";
  await assert.rejects(answerAgendaReschedule(uidA, job.id, firstAgendaRevision, "DECLINED"), stale);
  await assert.rejects(answerReschedule(uidA, oldPrompt.id, prior.scheduleRevision, "DECLINED"), stale);
  await assert.rejects(answerReschedule(uidA, oldPrompt.id, current.scheduleRevision, "DECLINED"), stale);
  await assert.rejects(answerReschedule(uidA, currentPrompt.id, prior.scheduleRevision, "DECLINED"), stale);
  assert.equal((await read(current.scheduleRevision)).size, 0);

  await job.update({ archivedAt: Timestamp.now() });
  await assert.rejects(answerReschedule(uidA, currentPrompt.id, current.scheduleRevision, "DECLINED"), stale);
  assert.equal((await read(current.scheduleRevision)).size, 0);
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), ["cleaner-a"]);
});

test("a legacy singular cleaner can decline a reschedule and leave a manual invitation on the new date", async () => {
  const job = jobDocument("reschedule-legacy-manual");
  await createJob(job.id, { schemaVersion: 1, operationalStatus: "ASSIGNED" });
  await job.update({ assignedCleanerIds: FieldValue.delete(), assignedCleanerId: "cleaner-a", assignedCleanerName: "Ana Example" });
  await link("cleaner-a");
  await link("cleaner-b");
  const token = randomBytes(32).toString("base64url");
  const invitation = job.collection("offers").doc("cleaner-b");
  await invitation.set({
    organizationId: org, jobId: job.id, cleanerId: "cleaner-b", status: "PENDING", offeredCompensation: 145,
    publicOfferTokenHash: createHash("sha256").update(token).digest("hex"),
    publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
  });
  const before = (await invitation.get()).data();

  const moved = await rescheduleWithInbox(job, 4, "11:30");
  const prompt = await reschedulePrompt(uidA, moved.scheduleRevision);
  assert.deepEqual(await answerReschedule(uidA, prompt.id, moved.scheduleRevision, "DECLINED"),
    { state: "DECLINED", scheduleRevision: moved.scheduleRevision });
  const after = (await job.get()).data();
  assert.deepEqual([after.schemaVersion, after.operationalStatus, after.assignedCleanerId, after.assignedCleanerIds],
    [1, "OFFERED", undefined, undefined]);
  assert.deepEqual((await invitation.get()).data(), before);
  const receipt = await job.collection("scheduleHistory").doc(String(moved.scheduleRevision)).collection("responses").doc("cleaner-a").get();
  assert.deepEqual([receipt.get("state"), receipt.get("assignmentId")], ["DECLINED", null]);
  await sync(job.id);
  const [pending] = (await agendaFor("cleaner-b")).filter(({ kind }) => kind === "OFFER");
  assert.deepEqual([pending.scheduledDate, pending.scheduledStart, pending.offerStatus], [moved.scheduledDate, "11:30", "PENDING"]);
  const publicLink = await requestPublicOffer("GET", token);
  assert.equal(publicLink.code, 200);
  assert.equal(publicLink.body.offer.scheduledDate, moved.scheduledDate);
  assert.equal(publicLink.body.offer.scheduledStart, "11:30");
  assert.equal((await respondToMyOffer.run(cleanerRequest(uidB, {
    jobId: job.id, status: "INTERESTED", scheduleRevision: moved.scheduleRevision,
  }))).state, "answered");
  assert.equal((await job.get()).get("assignedCleanerId"), undefined);
});

test("rescheduling an unversioned automatic batch still invalidates its earlier invitation", async () => {
  const job = await createAutomaticJob("auto-rescheduled");
  await link("cleaner-a");
  const original = await createAutomaticOffer(job.id, "cleaner-a");
  await rescheduleJob.run(managerRequest({ jobId: job.id, scheduledDate: dateKey(4), scheduledStart: "13:00" }));
  assert.equal((await accept(job.id, uidA, { scheduleRevision: 1 })).state, "unavailable");
  const oldLink = await publicAccept(original.token, 0);
  assert.equal(oldLink.code, 410);
  assert.equal((await job.get()).data().scheduledStart, "13:00");
  assert.deepEqual(await assignmentsFor(job), []);
  assert.equal((await original.offer.get()).get("status"), "PENDING");
  assert.equal((await original.offer.get()).get("automaticOfferBatchVersion"), undefined);
});


test("an invitation sent weeks ahead stays open until the service day, follows a new date and then says it was taken", async () => {
  const job = jobDocument("sent-weeks-ahead");
  await createJob(job.id, { scheduledDate: dateKey(20) });
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: automaticCleaners.map(([id]) => id) }));
  // Two weeks go by without an answer: every invitation is past the date it was issued with.
  const offers = job.collection("offers");
  for (const [cleanerId] of automaticCleaners) {
    await offers.doc(cleanerId).update({ publicOfferExpiresAt: Timestamp.fromMillis(Date.now() - 7 * 86_400_000) });
  }
  const invitation = async (cleanerId) => {
    await sync(job.id);
    return (await agendaFor(cleanerId)).find((entry) => entry.jobId === job.id);
  };
  const endOf = (day) => Date.parse(`${dateKey(day)}T23:59:59-08:00`);
  assert.equal((await invitation("cleaner-a")).offerStatus, "PENDING");
  assert.ok((await invitation("cleaner-a")).offerExpiresAtMs >= endOf(20));

  // The manager can still make a link or withdraw one of them.
  const token = await issueAutomaticLink(job, "cleaner-b");
  assert.equal((await requestPublicOffer("GET", token)).code, 200);
  const managerDb = environment.authenticatedContext("manager", managerRequest().auth.token).firestore();
  await assertSucceeds(managerDb.doc(`${job.path}/offers/cleaner-c`).update({ status: "REVOKED", revokedAt: serverTimestamp() }));

  await rescheduleJob.run(managerRequest({ jobId: job.id, scheduledDate: dateKey(30), scheduledStart: "13:00" }));
  assert.ok((await invitation("cleaner-a")).offerExpiresAtMs >= endOf(30));

  assert.equal((await accept(job.id, uidA, { scheduleRevision: 1 })).state, "assigned");
  const taken = await invitation("cleaner-b");
  assert.equal(taken.offerStatus, "ALREADY_TAKEN");
  assert.ok(taken.offerExpiresAtMs <= Date.now() + 7 * 86_400_000);
  assert.equal((await publicAccept(token, 1)).code, 410);

  // Once the day is over nothing about that service can be answered or changed.
  const late = await createAutomaticJob("sent-weeks-ahead-over", { scheduledDate: dateKey(-3) });
  await createAutomaticOffer(late.id, "cleaner-a", { publicOfferExpiresAt: Timestamp.fromMillis(Date.now() - 5000) });
  await assertFails(managerDb.doc(`${late.path}/offers/cleaner-a`).update({ publicOfferTokenHash: "c".repeat(64) }));
  for (const scheduledDate of [null, "soon", "2099-02-30", 20990809]) {
    await late.update({ scheduledDate });
    await assertFails(managerDb.doc(`${late.path}/offers/cleaner-a`).update({ publicOfferTokenHash: "c".repeat(64) }));
  }
  // Months and days with a leading zero that is not octal.
  await late.update({ scheduledDate: "2099-08-09" });
  await assertSucceeds(managerDb.doc(`${late.path}/offers/cleaner-a`).update({ publicOfferTokenHash: "c".repeat(64) }));
});

test("one tap reminds only whoever has not answered, once a day, and tells who has no phone alerts", async () => {
  const job = jobDocument("remind-unanswered");
  await createJob(job.id, { scheduledDate: dateKey(20) });
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: automaticCleaners.map(([id]) => id) }));
  const nobody = { reminded: [], missed: [] };
  assert.deepEqual(await remindUnansweredOffers.run(managerRequest({ jobId: job.id })), nobody);

  // Three days go by. One of them said she is away on that day.
  const offers = job.collection("offers");
  for (const [cleanerId] of automaticCleaners) {
    await offers.doc(cleanerId).update({ createdAt: Timestamp.fromMillis(Date.now() - 3 * 86_400_000) });
  }
  await setCleanerUnavailability.run(managerRequest({ cleanerId: "cleaner-c", startDate: dateKey(19), endDate: dateKey(21) }));
  await assert.rejects(remindUnansweredOffers.run(cleanerRequest(uidA, { jobId: job.id })), { code: "permission-denied" });
  await assert.rejects(remindUnansweredOffers.run(managerRequest({ jobId: "no-such-job" })), { code: "not-found" });
  await assert.rejects(remindUnansweredOffers.run(managerRequest({ jobId: "jobs/other" })), { code: "invalid-argument" });

  const delivered = [];
  const remind = () => remindUnansweredOffersForManager(functionDatabase, {
    organizationId: org, jobId: job.id, actorUid: "manager",
    deliver: async (cleanerId, eventId) => {
      delivered.push([cleanerId, eventId]);
      if (cleanerId === "cleaner-b") throw new Error("Provider unavailable.");
      return { acceptedByFcmDevices: 1 };
    },
  });
  // Two taps at the same time are still one reminder.
  const results = await Promise.all([remind(), remind()]);
  assert.deepEqual(results.find(({ reminded }) => reminded.length), { reminded: ["cleaner-a", "cleaner-b"], missed: ["cleaner-b"] });
  assert.deepEqual(results.find(({ reminded }) => !reminded.length), nobody);
  assert.deepEqual(delivered.map(([cleanerId]) => cleanerId).sort(), ["cleaner-a", "cleaner-b"]);
  assert.equal((await offers.doc("cleaner-a").get()).data().remindedByUid, "manager");
  assert.equal((await offers.doc("cleaner-c").get()).data().remindedAt, undefined);

  // It waits in her inbox and opens the offer, without the amount or the address.
  const [, eventId] = delivered.find(([cleanerId]) => cleanerId === "cleaner-a");
  const { items } = await listNotificationInbox.run(cleanerRequest(uidA, { role: "CLEANER" }));
  const notice = items.find((item) => item.id === eventId);
  assert.equal(notice.type, "OFFER_REMINDER");
  assert.equal(notice.openable, true);
  assert.doesNotMatch(JSON.stringify(notice), /ompensation|address|price/i);
  const opened = await openNotificationInboxItem.run(cleanerRequest(uidA, { role: "CLEANER", id: eventId }));
  assert.deepEqual(opened.destination, { kind: "OFFER", jobId: job.id });
  assert.equal((await accept(job.id, uidA)).state, "assigned");
});

test("send to more cleaners adds offers to the open automatic batch and never reopens a full one", async () => {
  const job = jobDocument("auto-extend");
  await createJob(job.id, { requiredCleanerCount: 2 });
  for (const [cleanerId] of automaticCleaners) await link(cleanerId);
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-a"] }));
  const before = (await job.get()).data();
  const firstOffer = (await job.collection("offers").doc("cleaner-a").get()).data();

  assert.equal((await accept(job.id, uidA)).state, "assigned");
  const extended = await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-b"] }));
  assert.deepEqual(extended, { jobId: job.id, count: 1 });
  const added = (await job.collection("offers").doc("cleaner-b").get()).data();
  assert.deepEqual(
    [added.status, added.offerDistributionMode, added.automaticOfferBatchVersion, added.offeredChecklistContextRevision, added.offeredCompensation],
    ["PENDING", autoMode, 2, before.automaticOfferBatch.openingContextRevision, 75],
  );
  assert.equal(added.syncExtendedBatchAgenda, true);
  assert.equal(firstOffer.syncExtendedBatchAgenda, undefined);
  assert.equal((await job.collection("offers").doc("cleaner-a").get()).data().publicOfferExpiresAt.isEqual(firstOffer.publicOfferExpiresAt), true);
  await assert.rejects(createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-a"] })), { code: "already-exists" });

  assert.equal((await accept(job.id, uidB)).state, "assigned");
  assert.deepEqual((await job.get()).data().assignedCleanerIds, ["cleaner-a", "cleaner-b"]);
  await assert.rejects(createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-c"] })), { code: "failed-precondition" });
  assert.equal((await job.collection("offers").doc("cleaner-c").get()).exists, false);
});

test("hourly offers are snapshotted; only their cleaner can read the rate through the Hub", async () => {
  const job = jobDocument("hourly-offer");
  const offeredPay = { mode: "HOURLY", rateCents: 3179 };
  await createJob(job.id, { pay: offeredPay, billing: { mode: "HOURLY", hourlyRateCents: 7654 } });
  await link("cleaner-a");
  await link("cleaner-b");
  await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-a"] }));
  const offer = job.collection("offers").doc("cleaner-a");
  assert.deepEqual((await offer.get()).get("offeredPay"), offeredPay);
  assert.equal((await offer.get()).get("offeredCompensation"), undefined);
  await job.update({ "pay.rateCents": 2000 });
  await sync(job.id);
  const entryPath = `${root}/cleanerAgenda/cleaner-a__${job.id}`;
  const own = cleanerDb(uidA).doc(entryPath);
  const projected = (await assertSucceeds(own.get())).data();
  assert.deepEqual(projected.offeredPay, offeredPay);
  assert.equal(projected.billing, undefined);
  assert.equal(projected.pay, undefined);
  assert.equal(projected.clientPrice, undefined);
  await assertFails(cleanerDb(uidB).doc(entryPath).get());
  await assertFails(cleanerDb(uidB).doc(entryPath).update({ offeredPay }));
  await assertFails(own.update({ offeredPay }));
  await assertFails(cleanerDb(uidA).doc(offer.path).update({ offeredPay }));
  await assertFails(environment.authenticatedContext("other-manager", managerRequest().auth.token).firestore().doc(entryPath).get());
  assert.equal((await accept(job.id, uidA)).state, "assigned");
  await sync(job.id);
  assert.deepEqual((await own.get()).get("offeredPay"), offeredPay);
});

test("an automatic offer falls back to the Property cleaner price when the Job has none", async () => {
  const job = jobDocument("auto-property-price");
  await createJob(job.id);
  await job.update({ cleanerPayout: FieldValue.delete() });
  await admin.doc(`${root}/properties/property`).update({ defaultCleanerPrice: 95 });
  try {
    await createAutomaticJobOffers.run(managerRequest({ jobId: job.id, cleanerIds: ["cleaner-a"] }));
    assert.equal((await job.collection("offers").doc("cleaner-a").get()).data().offeredCompensation, 95);
  } finally {
    await admin.doc(`${root}/properties/property`).update({ defaultCleanerPrice: FieldValue.delete() });
  }
});

test("worked time follows the roster, lets only the manager correct an unpaid approval, and exposes only personal time", async () => {
  const { reportMyWorkedTime, approveWorkedTime, removeWorkedTimeApproval } = functionsIndex;
  const jobId = "synthetic-hourly-job";
  await link("cleaner-a");
  await link("cleaner-b");
  await link("cleaner-c");
  await createJob(jobId, { assignedCleanerIds: ["cleaner-a", "cleaner-b"], operationalStatus: "ASSIGNED",
    pay: { mode: "HOURLY", rateCents: 2100 }, billing: { mode: "HOURLY", hourlyRateCents: 3200 } });
  const job = admin.doc(`${root}/jobs/${jobId}`);
  for (const [cleanerId, rate] of [["cleaner-a", 2401], ["cleaner-b", 2600]]) {
    await job.collection("assignments").doc(cleanerId).set({
      jobId, organizationId: org, cleanerId, isActive: true, source: "MANAGER_DIRECT",
      paySnapshot: { offeredPay: { mode: "HOURLY", rateCents: rate } },
    });
  }
  const request = (uid, minutes) => cleanerRequest(uid, { jobId, minutes, cleanerId: "cleaner-b" });
  await assert.rejects(reportMyWorkedTime.run(request(uidC, 105)), { code: "permission-denied" });
  await assert.rejects(reportMyWorkedTime.run(request(uidA, 105)), { code: "failed-precondition" });
  await job.collection("checklistRuns").doc("initial").set({ jobId, organizationId: org, status: "READY_FOR_REVIEW" });
  assert.deepEqual(await reportMyWorkedTime.run(request(uidA, 123)), { minutes: 125 });
  const firstReport = (await job.collection("assignments").doc("cleaner-a").get()).data().reportedWork;
  assert.equal((await job.collection("assignments").doc("cleaner-b").get()).data().reportedWork, undefined);
  assert.deepEqual(await reportMyWorkedTime.run(request(uidA, 123)), { minutes: 125 });
  await assert.rejects(reportMyWorkedTime.run(request(uidA, 124)), { code: "failed-precondition" });
  await assert.rejects(reportMyWorkedTime.run(request(uidA, 122)), { code: "failed-precondition" });
  assert.deepEqual((await job.collection("assignments").doc("cleaner-a").get()).data().reportedWork, firstReport);
  // 2 minutes rounds to 0 h, so a new report is refused; the manager can still approve 0 explicitly.
  await assert.rejects(reportMyWorkedTime.run(request(uidB, 2)), { code: "invalid-argument" });
  const approval = { jobId, assignmentId: "cleaner-a", minutes: 118 };
  await assert.rejects(approveWorkedTime.run(cleanerRequest(uidA, approval)), { code: "permission-denied" });
  await assert.rejects(approveWorkedTime.run({ auth: { uid: "other-manager" }, data: approval }), { code: "permission-denied" });
  assert.deepEqual(await approveWorkedTime.run(managerRequest(approval)), { minutes: 120, payoutCents: 4802 });
  assert.equal((await job.get()).data().billing.hours, undefined);
  const manager = environment.authenticatedContext("manager").firestore();
  const assignmentPath = job.collection("assignments").doc("cleaner-a").path;
  for (const field of ["approvedWork", "reportedWork", "payoutCents", "paySnapshot", "payAdjustment"]) {
    await assertFails(manager.doc(assignmentPath).update({ [field]: null }));
    await assertFails(cleanerDb(uidA).doc(assignmentPath).update({ [field]: null }));
  }
  assert.deepEqual((await job.get()).data().approvedAssignments, { "cleaner-a": "cleaner-a" });
  const managerJob = manager.doc(job.path);
  await assertSucceeds(managerJob.update({ serviceType: "DEEP_CLEANING" }));
  await assertFails(cleanerDb(uidA).doc(job.path).update({ approvedAssignments: {} }));
  for (const patch of [{ "billing.hourlyRateCents": 4000 }, { billing: { mode: "FIXED" } }, { pay: { mode: "FIXED" } }, { approvedAssignments: {} }]) {
    await assertFails(managerJob.update(patch));
  }
  const rosterEdit = manager.batch();
  rosterEdit.update(manager.doc(assignmentPath), { isActive: false });
  rosterEdit.update(managerJob, { assignedCleanerIds: ["cleaner-b"], checklistContextRevision: 1 });
  await assertFails(rosterEdit.commit());
  await assert.rejects(removeWorkedTimeApproval.run(cleanerRequest(uidA, approval)), { code: "permission-denied" });
  assert.deepEqual(await removeWorkedTimeApproval.run(managerRequest(approval)), { removed: true });
  assert.deepEqual(await removeWorkedTimeApproval.run(managerRequest(approval)), { removed: false });
  const removed = (await admin.doc(assignmentPath).get()).data();
  assert.equal(removed.approvedWork, undefined);
  assert.equal(removed.payoutCents, undefined);
  assert.equal(removed.reportedWork.minutes, 125);
  await assert.rejects(reportMyWorkedTime.run(request(uidA, 120)), { code: "failed-precondition" });
  const history = await job.collection("corrections").get();
  assert.deepEqual(history.docs.map(doc => doc.get("kind")).sort(), ["APPROVAL_REMOVED", "WORKED_TIME"]);
  await functionsIndex.updateJobPricing.run(managerRequest({ jobId, prices: {
    billing: { mode: "HOURLY", hourlyRateCents: 4000 }, pay: { mode: "HOURLY", rateCents: 3000 },
  } }));
  assert.deepEqual(await approveWorkedTime.run(managerRequest(approval)), { minutes: 120, payoutCents: 4802 });
  await assertFails(cleanerDb(uidB).doc(assignmentPath).get());
  await assertFails(environment.authenticatedContext("other-manager").firestore().doc(assignmentPath).get());
  await assert.rejects(reportMyWorkedTime.run(request(uidA, 60)), { code: "failed-precondition" });
  const approvalB = { jobId, assignmentId: "cleaner-b", minutes: 0 };
  await job.update({ payoutIdsByCleaner: { "cleaner-b": "synthetic-existing-receipt" } });
  await assert.rejects(approveWorkedTime.run(managerRequest(approvalB)), { code: "failed-precondition" });
  await job.update({ payoutIdsByCleaner: {} });
  assert.deepEqual(await approveWorkedTime.run(managerRequest(approvalB)), { minutes: 0, payoutCents: 0 });
  assert.deepEqual((await job.get()).data().billing.hours, {
    source: "APPROVED_ASSIGNMENTS", approved: true, approvedMinutes: 120, roster: ["cleaner-a", "cleaner-b"],
    assignmentIds: ["cleaner-a", "cleaner-b"],
  });
  // A manager correction before payment recomputes the pay and the client hours.
  assert.deepEqual(await approveWorkedTime.run(managerRequest({ ...approval, minutes: 148 })), { minutes: 150, payoutCents: 6003 });
  assert.equal((await job.get()).data().billing.hours.approvedMinutes, 150);
  await job.update({ payoutIdsByCleaner: { "cleaner-a": "synthetic-existing-receipt" } });
  const beforePaid = (await admin.doc(assignmentPath).get()).data();
  await assert.rejects(approveWorkedTime.run(managerRequest(approval)), { code: "failed-precondition" });
  await assert.rejects(removeWorkedTimeApproval.run(managerRequest(approval)), { code: "failed-precondition" });
  assert.deepEqual((await admin.doc(assignmentPath).get()).data(), beforePaid);
  await job.update({ payoutIdsByCleaner: {} });
  assert.deepEqual(await approveWorkedTime.run(managerRequest(approval)), { minutes: 120, payoutCents: 4802 });
  assert.equal((await job.get()).data().billing.hours.approvedMinutes, 120);
  await assertFails(manager.doc(job.path).update({ "billing.hours.approvedMinutes": 500 }));
  await sync(jobId);
  const ownEntry = (await agendaFor("cleaner-a")).find(item => item.kind === "ASSIGNED");
  const teammate = (await agendaFor("cleaner-b")).find(item => item.kind === "ASSIGNED");
  assert.deepEqual(ownEntry.workedTime, { reportedMinutes: 125, approvedMinutes: 120, payoutCents: 4802 });
  assert.deepEqual(teammate.workedTime, { reportedMinutes: null, approvedMinutes: 0, payoutCents: 0 });
  assert.equal(ownEntry.billing, undefined);
  assert.equal(ownEntry.approvedByUid, undefined);
  await assertFails(cleanerDb(uidB).doc(`${root}/cleanerAgenda/cleaner-a__${jobId}`).get());
});

test("the manager types the hours of a past service nobody opened, and the same save completes it", async () => {
  const { reportMyWorkedTime, approveWorkedTime, syncCleanerAgendaOnJobWrite } = functionsIndex;
  assert.ok(syncCleanerAgendaOnJobWrite);
  await link("cleaner-a");
  await link("cleaner-b");
  const createHourlyJob = async (jobId, extra = {}) => {
    await createJob(jobId, { assignedCleanerIds: ["cleaner-a", "cleaner-b"], operationalStatus: "ASSIGNED",
      scheduledDate: dateKey(-1), checklistContextRevision: 4,
      pay: { mode: "HOURLY", rateCents: 2500 }, billing: { mode: "HOURLY", hourlyRateCents: 4500 }, ...extra });
    const job = admin.doc(`${root}/jobs/${jobId}`);
    for (const cleanerId of ["cleaner-a", "cleaner-b"]) {
      await job.collection("assignments").doc(cleanerId).set({
        jobId, organizationId: org, cleanerId, isActive: true, source: "MANAGER_DIRECT",
        paySnapshot: { offeredPay: { mode: "HOURLY", rateCents: 2500 } },
      });
    }
    return job;
  };
  const save = (jobId, assignmentId, minutes, extra = {}) =>
    approveWorkedTime.run(managerRequest({ jobId, assignmentId, minutes, ...extra }));
  const state = async job => {
    const data = (await job.get()).data();
    return [data.operationalStatus, data.checklistContextRevision, Boolean(data.completedAt)];
  };

  const past = await createHourlyJob("past-hours-job");
  // The cleaner still needs to start the work or send the checklist.
  await assert.rejects(reportMyWorkedTime.run(cleanerRequest(uidA, { jobId: past.id, minutes: 180 })), { code: "failed-precondition" });
  await assert.rejects(approveWorkedTime.run(cleanerRequest(uidA, { jobId: past.id, assignmentId: "cleaner-a", minutes: 180, completeJob: true })),
    { code: "permission-denied" });
  assert.deepEqual(await state(past), ["ASSIGNED", 4, false]);
  assert.deepEqual(await save(past.id, "cleaner-a", 180, { completeJob: true }), { minutes: 180, payoutCents: 7500, completed: true });
  assert.deepEqual(await state(past), ["COMPLETED", 5, true]);
  const completedAt = (await past.get()).data().completedAt;
  // The second cleaner of the team, and a repeated tap, find it already completed.
  assert.deepEqual(await save(past.id, "cleaner-b", 120, { completeJob: true }), { minutes: 120, payoutCents: 5000 });
  assert.deepEqual(await save(past.id, "cleaner-a", 180, { completeJob: true }), { minutes: 180, payoutCents: 7500 });
  assert.deepEqual(await state(past), ["COMPLETED", 5, true]);
  assert.ok((await past.get()).data().completedAt.isEqual(completedAt));
  assert.equal((await past.get()).data().billing.hours.approvedMinutes, 300);

  // Without the explicit choice only the hours are saved.
  const hoursOnly = await createHourlyJob("past-hours-only-job");
  assert.deepEqual(await save(hoursOnly.id, "cleaner-a", 60), { minutes: 60, payoutCents: 2500 });
  assert.deepEqual(await state(hoursOnly), ["ASSIGNED", 4, false]);

  // A checklist keeps its own way of finishing: a stale screen cannot skip it.
  const withChecklist = await createHourlyJob("past-hours-checklist-job");
  await withChecklist.collection("checklistRuns").doc("initial").set({ jobId: withChecklist.id, organizationId: org, status: "DRAFT" });
  await assert.rejects(save(withChecklist.id, "cleaner-a", 60, { completeJob: true }),
    error => error.code === "failed-precondition" && error.details?.reason === "checklist-run-exists");
  assert.equal((await withChecklist.collection("assignments").doc("cleaner-a").get()).data().approvedWork, undefined);
  assert.deepEqual(await save(withChecklist.id, "cleaner-a", 60), { minutes: 60, payoutCents: 2500 });
  assert.deepEqual(await state(withChecklist), ["ASSIGNED", 4, false]);

  // Nothing can be typed before the service day.
  const future = await createHourlyJob("future-hours-job", { scheduledDate: dateKey(1) });
  for (const extra of [{}, { completeJob: true }]) {
    await assert.rejects(save(future.id, "cleaner-a", 60, extra), { code: "failed-precondition" });
  }
  assert.deepEqual(await state(future), ["ASSIGNED", 4, false]);
});

test("only the asked cleaner can accept a server-owned pay proposal", async () => {
  const { askCleanerPayChange, answerMyPayProposal } = functionsIndex;
  const jobId = "pay-question-job";
  await link("cleaner-a");
  await link("cleaner-b");
  await createJob(jobId, { operationalStatus: "COMPLETED", assignedCleanerIds: ["cleaner-a", "cleaner-b"], cleanerPayout: 120 });
  const job = admin.doc(`${root}/jobs/${jobId}`);
  const offer = job.collection("offers").doc("cleaner-a");
  const own = job.collection("assignments").doc("cleaner-a");
  const teammate = job.collection("assignments").doc("cleaner-b");
  await offer.set({ jobId, organizationId: org, cleanerId: "cleaner-a", status: "ACCEPTED", offeredCompensation: 60 });
  await own.set({ jobId, organizationId: org, cleanerId: "cleaner-a", isActive: true, source: "OFFER", sourceOfferId: "cleaner-a" });
  await teammate.set({ jobId, organizationId: org, cleanerId: "cleaner-b", isActive: true, source: "MANAGER_DIRECT",
    paySnapshot: { offeredCompensation: 60 } });
  const entry = async id => (await admin.doc(`${root}/cleanerAgenda/${id}__${jobId}`).get()).data();
  await sync(jobId);
  const before = await entry("cleaner-b");
  const { proposalId } = await askCleanerPayChange.run(managerRequest({ jobId, assignmentId: "cleaner-a", amountCents: 8500 }));
  await sync(jobId);
  assert.deepEqual((await entry("cleaner-a")).payProposal, { proposalId, amountCents: 8500, fromCents: 6000 });
  assert.deepEqual(await entry("cleaner-b"), before);
  for (const browser of [environment.authenticatedContext("manager").firestore(), cleanerDb(uidA)]) {
    await assertFails(browser.doc(own.path).update({ payProposal: { state: "ACCEPTED" } }));
  }
  const data = { jobId, proposalId, decision: "ACCEPTED" };
  await assert.rejects(answerMyPayProposal.run(cleanerRequest(uidB, data)), { code: "failed-precondition" });
  assert.equal((await own.get()).get("payAdjustment"), undefined);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await answerMyPayProposal.run(cleanerRequest(uidA, data)), { state: "ACCEPTED", proposalId });
  }
  assert.equal((await job.collection("corrections").get()).size, 1);
  await sync(jobId);
  assert.equal((await entry("cleaner-a")).offeredCompensation, 85);
  assert.equal((await entry("cleaner-a")).payProposal, undefined);
});

test("a pay adjustment is server-owned, stays private and never reaches a paid cleaner, an offer or a teammate", async () => {
  const { adjustCleanerPay } = functionsIndex;
  const jobId = "pay-adjustment-job";
  await link("cleaner-a");
  await link("cleaner-b");
  await createJob(jobId, { operationalStatus: "COMPLETED", assignedCleanerIds: ["cleaner-a", "cleaner-b"], cleanerPayout: 120 });
  const job = admin.doc(`${root}/jobs/${jobId}`);
  const offer = job.collection("offers").doc("cleaner-a");
  const own = job.collection("assignments").doc("cleaner-a");
  const teammate = job.collection("assignments").doc("cleaner-b");
  await offer.set({ jobId, organizationId: org, cleanerId: "cleaner-a", status: "ACCEPTED", offeredCompensation: 60 });
  await own.set({ jobId, organizationId: org, cleanerId: "cleaner-a", isActive: true, source: "OFFER", sourceOfferId: "cleaner-a" });
  await teammate.set({ jobId, organizationId: org, cleanerId: "cleaner-b", isActive: true, source: "MANAGER_DIRECT",
    paySnapshot: { offeredCompensation: 60 } });
  const unchanged = async () => {
    const { hasPayAdjustments: _marker, ...jobFields } = (await job.get()).data();
    return [(await offer.get()).data(), (await teammate.get()).data(), jobFields];
  };
  const before = await unchanged();
  const inboxes = async () => (await admin.collectionGroup("items").get()).size;
  const notices = await inboxes();
  const data = { jobId, assignmentId: "cleaner-a", amountCents: 8500, reason: "Synthetic extra work" };

  for (const uid of [uidA, uidB]) {
    await assert.rejects(adjustCleanerPay.run(cleanerRequest(uid, data)), { code: "permission-denied" });
  }
  await assert.rejects(adjustCleanerPay.run({ auth: { uid: "other-manager" }, data }), { code: "permission-denied" });
  await assert.rejects(adjustCleanerPay.run({ data }), { code: "unauthenticated" });
  assert.equal((await own.get()).get("payAdjustment"), undefined);

  assert.deepEqual(await adjustCleanerPay.run(managerRequest(data)), { unchanged: false });
  assert.deepEqual(await adjustCleanerPay.run(managerRequest(data)), { unchanged: true });
  assert.equal((await own.get()).get("payAdjustment.amountCents"), 8500);
  assert.deepEqual(await unchanged(), before);
  assert.equal(await inboxes(), notices);

  // Neither browser can write the adjustment, and only the manager can read its history.
  const manager = environment.authenticatedContext("manager").firestore();
  const managerJob = manager.doc(job.path);
  assert.equal((await job.get()).get("hasPayAdjustments"), true);
  for (const value of [false, null]) await assertFails(managerJob.update({ hasPayAdjustments: value }));
  const { hasPayAdjustments: _removed, ...withoutMarker } = (await managerJob.get()).data();
  await assertFails(managerJob.set(withoutMarker));
  await assertFails(manager.doc(`${root}/jobs/forged-marker`).set({ ...(await job.get()).data(), hasPayAdjustments: true }));
  for (const database of [manager, cleanerDb(uidA)]) {
    await assertFails(database.doc(own.path).update({ payAdjustment: { amountCents: 99999 } }));
    await assertFails(database.doc(own.path).update({ "payAdjustment.amountCents": 99999 }));
  }
  const created = manager.batch();
  created.set(manager.doc(`${job.path}/assignments/new-one`), { jobId, organizationId: org, cleanerId: "cleaner-c", isActive: true,
    payAdjustment: { amountCents: 99999 } });
  created.update(manager.doc(job.path), { assignedCleanerIds: ["cleaner-a", "cleaner-b", "cleaner-c"], checklistContextRevision: 1 });
  await assertFails(created.commit());
  const history = await job.collection("corrections").get();
  assert.equal(history.size, 1);
  assert.deepEqual([history.docs[0].get("kind"), history.docs[0].get("before.payoutCents"), history.docs[0].get("after.payoutCents"),
    history.docs[0].get("reason"), history.docs[0].get("byUid")], ["PAY_ADJUSTMENT", 6000, 8500, "Synthetic extra work", "manager"]);
  await assertSucceeds(manager.doc(history.docs[0].ref.path).get());
  await assertFails(manager.doc(history.docs[0].ref.path).update({ reason: "Changed" }));
  await assertFails(manager.doc(`${job.path}/corrections/forged`).set({ kind: "PAY_ADJUSTMENT" }));
  for (const uid of [uidA, uidB]) await assertFails(cleanerDb(uid).doc(history.docs[0].ref.path).get());

  // The cleaner sees only the new amount. The teammate's entry does not change.
  await sync(jobId);
  const entry = id => admin.doc(`${root}/cleanerAgenda/${id}__${jobId}`).get();
  const ownEntry = (await entry("cleaner-a")).data();
  assert.equal(ownEntry.offeredCompensation, 85);
  assert.equal(ownEntry.payAdjusted, true);
  assert.doesNotMatch(JSON.stringify(ownEntry), /Synthetic extra work|byUid|payAdjustment|8500/);
  assert.equal((await entry("cleaner-b")).get("offeredCompensation"), 60);

  // An older app build links a payout without reading adjustments. It is refused for the whole team,
  // and a payment by a current build never opens the way for a later one.
  const oldPayment = (cleanerId, id) => managerJob.update({ [`payoutIdsByCleaner.${cleanerId}`]: id });
  const payment = (cleanerId, id, check = id) => managerJob.update({
    [`payoutIdsByCleaner.${cleanerId}`]: id, [`payoutAdjustmentChecks.${cleanerId}`]: check,
  });
  for (const cleanerId of ["cleaner-a", "cleaner-b"]) await assertFails(oldPayment(cleanerId, "old-receipt"));
  await assertFails(payment("cleaner-b", "receipt-b", "another-receipt"));
  await assertFails(managerJob.update({ payoutId: "whole-job", payoutPaidAt: new Date() }));
  await assertFails(managerJob.update({ "payoutIdsByCleaner.cleaner-a": "old", "payoutAdjustmentChecks.cleaner-b": "old" }));
  await assertSucceeds(payment("cleaner-b", "receipt-b"));
  await assertFails(oldPayment("cleaner-a", "old-receipt"));
  await assertSucceeds(managerJob.update({ notes: "Synthetic note" }));
  await job.update({ payoutIdsByCleaner: FieldValue.delete(), payoutAdjustmentChecks: FieldValue.delete(), notes: before[2].notes });

  assert.deepEqual(await adjustCleanerPay.run(managerRequest({ ...data, amountCents: null, reason: "Synthetic undo" })), { unchanged: false });
  assert.equal((await own.get()).get("payAdjustment"), undefined);
  assert.equal((await job.get()).get("hasPayAdjustments"), undefined);
  // Without an adjustment, older builds keep working.
  await assertSucceeds(oldPayment("cleaner-b", "receipt-b"));
  await job.update({ payoutIdsByCleaner: FieldValue.delete() });
  await admin.doc(`${root}/payouts/pay-adjustment-receipt`).set({ organizationId: org, jobIds: [jobId], cleanerId: "cleaner-a" });
  await assert.rejects(adjustCleanerPay.run(managerRequest(data)), { code: "failed-precondition" });
  assert.equal((await job.collection("corrections").get()).size, 2);
});

test("an adjustment stays through hour and price corrections and never returns with a new approval", async () => {
  const { adjustCleanerPay, approveWorkedTime, removeWorkedTimeApproval, updateJobPricing } = functionsIndex;
  const jobId = "pay-adjustment-orders";
  await createJob(jobId, { operationalStatus: "IN_PROGRESS", assignedCleanerIds: ["cleaner-a", "cleaner-b"],
    pay: { mode: "HOURLY", rateCents: 2100 } });
  const job = admin.doc(`${root}/jobs/${jobId}`);
  const at = id => job.collection("assignments").doc(id);
  for (const cleanerId of ["cleaner-a", "cleaner-b"]) {
    await at(cleanerId).set({ jobId, organizationId: org, cleanerId, isActive: true, source: "MANAGER_DIRECT" });
  }
  const approve = (assignmentId, minutes) => approveWorkedTime.run(managerRequest({ jobId, assignmentId, minutes }));
  const adjust = (assignmentId, amountCents) => adjustCleanerPay.run(managerRequest({ jobId, assignmentId, amountCents, reason: "Synthetic reason" }));
  const state = async id => {
    const { payoutCents, payAdjustment } = (await at(id).get()).data();
    return [payoutCents, payAdjustment?.amountCents, (await job.get()).get("hasPayAdjustments")];
  };
  await assert.rejects(adjust("cleaner-a", 5000), { code: "failed-precondition" });
  await approve("cleaner-a", 60);
  await approve("cleaner-b", 60);
  await adjust("cleaner-a", 5000);
  await adjust("cleaner-b", 4000);
  assert.deepEqual(await state("cleaner-a"), [2100, 5000, true]);

  // Corrected hours and a new Job rate change only the calculated amount.
  await approve("cleaner-a", 120);
  assert.deepEqual(await state("cleaner-a"), [4200, 5000, true]);
  await updateJobPricing.run(managerRequest({ jobId, cleanerOnly: true, prices: { pay: { mode: "HOURLY", rateCents: 3000 } } }));
  assert.deepEqual(await state("cleaner-a"), [6000, 5000, true]);

  // Returning to the calculated amount uses the current one. A teammate's adjustment keeps the marker.
  await adjust("cleaner-a", null);
  assert.deepEqual(await state("cleaner-a"), [6000, undefined, true]);
  await adjust("cleaner-a", 7000);

  const remove = assignmentId => removeWorkedTimeApproval.run(managerRequest({ jobId, assignmentId }));
  await remove("cleaner-a");
  assert.deepEqual(await state("cleaner-a"), [undefined, undefined, true]);
  await approve("cleaner-a", 60);
  assert.deepEqual(await state("cleaner-a"), [3000, undefined, true]);
  await remove("cleaner-b");
  assert.deepEqual(await state("cleaner-b"), [undefined, undefined, undefined]);
  const cleared = (await job.collection("corrections").where("kind", "==", "PAY_ADJUSTMENT_CLEARED").get()).docs;
  assert.deepEqual(cleared.map(doc => [doc.get("before.cleanerId"), doc.get("before.payoutCents")]).sort(),
    [["cleaner-a", 7000], ["cleaner-b", 4000]]);
  const changes = (await job.collection("corrections").where("kind", "==", "PAY_ADJUSTMENT").get()).docs
    .map(doc => [doc.get("before.payoutCents"), doc.get("after.payoutCents")]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  assert.deepEqual(changes, [[2100, 4000], [2100, 5000], [5000, 6000], [6000, 7000]]);
});

test("worked time uses the corrected job rate and clears incomplete crew totals", async () => {
  const { approveWorkedTime, updateJobPricing } = functionsIndex;
  const cleanerId = "cleaner-a";
  const jobId = "worked-time-crew";
  await createJob(jobId, { operationalStatus: "IN_PROGRESS", assignedCleanerIds: [cleanerId],
    pay: { mode: "HOURLY", rateCents: 2100 }, billing: { mode: "HOURLY", hourlyRateCents: 3200 } });
  const job = admin.doc(`${root}/jobs/${jobId}`);
  const assignments = job.collection("assignments");
  await assignments.doc("assigned").set({ cleanerId, isActive: true, reportedWork: { minutes: 60 }, jobId, organizationId: org });
  const approval = managerRequest({ jobId, assignmentId: "assigned" });
  assert.deepEqual(await approveWorkedTime.run(approval), { minutes: 60, payoutCents: 2100 });
  assert.equal((await job.get()).data().billing.hours.approvedMinutes, 60);
  await updateJobPricing.run(managerRequest({ jobId, prices: { pay: { mode: "HOURLY", rateCents: 3000 },
    billing: { mode: "HOURLY", hourlyRateCents: 4000 } } }));
  const updated = (await assignments.doc("assigned").get()).data();
  assert.equal(updated.approvedWork.minutes, 60);
  assert.equal(updated.payoutCents, 3000);
  assert.equal((await job.get()).data().billing.hours.approvedMinutes, 60);
  const [correction] = (await job.collection("corrections").get()).docs;
  assert.equal(correction.get("kind"), "CLEANER_PAY");
  assert.equal(correction.get("before.payoutCents"), 2100);
  assert.equal(correction.get("after.payoutCents"), 3000);

  // A legacy aggregate may outlive an incomplete crew before the next approval.
  await job.update({ assignedCleanerIds: [cleanerId, "cleaner-b"] });
  await assignments.doc("new-assignment").set({ cleanerId: "cleaner-b", isActive: true, jobId, organizationId: org });
  await approveWorkedTime.run(managerRequest({ ...approval.data, minutes: 55 }));
  assert.equal((await job.get()).data().billing.hours, undefined);
  await approveWorkedTime.run(managerRequest({ jobId, assignmentId: "new-assignment", minutes: 30 }));
  assert.equal((await job.get()).data().billing.hours.approvedMinutes, 85);
});

test("a partial payout preserves paid work while pricing and client corrections update independently", async () => {
  const { approveWorkedTime, correctJobPrices, updateJobPricing } = functionsIndex;
  const jobId = "worked-time-partial-price-update";
  const job = jobDocument(jobId);
  await createJob(jobId, { assignedCleanerIds: ["cleaner-a", "cleaner-b"], operationalStatus: "COMPLETED",
    pay: { mode: "HOURLY", rateCents: 2400 }, clientPrice: 80 });
  const first = job.collection("assignments").doc("first");
  const second = job.collection("assignments").doc("second");
  await first.set({ cleanerId: "cleaner-a", isActive: true });
  await second.set({ cleanerId: "cleaner-b", isActive: true });
  await approveWorkedTime.run(managerRequest({ jobId, assignmentId: first.id, minutes: 60 }));
  await approveWorkedTime.run(managerRequest({ jobId, assignmentId: second.id, minutes: 90 }));
  await job.update({ payoutIdsByCleaner: { "cleaner-a": "recorded" } });
  const paidBefore = (await first.get()).data();
  await updateJobPricing.run(managerRequest({ jobId, cleanerOnly: true, prices: { pay: { mode: "HOURLY", rateCents: 3000 } } }));
  await correctJobPrices.run(managerRequest({
    jobId, clientPricing: { mode: "HOURLY", hourlyRateCents: 4800 }, reason: "Apply hourly client pricing",
  }));
  assert.deepEqual((await first.get()).data(), paidBefore);
  assert.equal((await second.get()).get("payoutCents"), 4500);
  assert.equal((await job.get()).get("billing.hours.approvedMinutes"), 150);
  assert.deepEqual((await job.collection("corrections").get()).docs.map(doc => doc.get("kind")).sort(),
    ["CLEANER_PAY", "CLIENT_PRICE"]);
});

test("roster edits require a fresh crew total when a worker returns", async () => {
  const jobId = "worked-time-changed-roster";
  const path = `${root}/jobs/${jobId}`;
  const cleanerId = "cleaner-a";
  await createJob(jobId, { operationalStatus: "ASSIGNED", assignedCleanerIds: [cleanerId], requiredCleanerCount: 1,
    billing: { mode: "HOURLY", hourlyRateCents: 3200,
      hours: { approved: true, source: "APPROVED_ASSIGNMENTS", approvedMinutes: 60, roster: [cleanerId] } } });
  const job = admin.doc(path);
  await job.collection("assignments").doc("former").set({ cleanerId, isActive: true, executionStatus: "ASSIGNED" });
  const manager = environment.authenticatedContext("manager").firestore();
  const reference = manager.doc(path);
  await assertFails(reference.update({ "billing.hours": deleteField() }));
  const batch = manager.batch();
  batch.update(manager.doc(`${path}/assignments/former`), { isActive: false });
  batch.update(reference, { assignedCleanerIds: [], operationalStatus: "UNASSIGNED", checklistContextRevision: 1,
    "billing.hours": deleteField() });
  await assertSucceeds(batch.commit());
  const add = manager.batch();
  add.set(manager.doc(`${path}/assignments/current`), { cleanerId, isActive: true, executionStatus: "ASSIGNED" });
  add.update(reference, { assignedCleanerIds: [cleanerId], operationalStatus: "ASSIGNED", checklistContextRevision: 2 });
  await assertSucceeds(add.commit());
  assert.equal((await job.get()).data().billing.hours, undefined);
  assert.equal((await job.collection("assignments").doc("current").get()).data().approvedWork, undefined);
});

test("client hours recover after a paid approval and closed fields stay protected", async () => {
  const { approveWorkedTime } = functionsIndex;
  const jobId = "worked-time-client-recovery";
  const cleanerId = "cleaner-a";
  await createJob(jobId, { operationalStatus: "COMPLETED", assignedCleanerIds: [cleanerId], requiredCleanerCount: 2,
    pay: { mode: "HOURLY", rateCents: 2100 }, billing: { mode: "HOURLY", hourlyRateCents: 3200 },
    approvedAssignments: { assigned: cleanerId }, payoutIdsByCleaner: { [cleanerId]: "synthetic-receipt" } });
  const job = admin.doc(`${root}/jobs/${jobId}`);
  const assignment = job.collection("assignments").doc("assigned");
  await assignment.set({ cleanerId, isActive: true, jobId, organizationId: org, approvedWork: { minutes: 60 }, payoutCents: 2100,
    paySnapshot: { offeredPay: { mode: "HOURLY", rateCents: 2100 } } });
  const before = (await assignment.get()).data();
  const request = managerRequest({ jobId, assignmentId: "assigned", refreshClientHours: true });
  assert.deepEqual(await approveWorkedTime.run(request), { approvedMinutes: 60 });
  assert.deepEqual((await assignment.get()).data(), before);
  assert.deepEqual((await job.get()).data().billing.hours, { approved: true, approvedMinutes: 60,
    source: "APPROVED_ASSIGNMENTS", roster: [cleanerId], assignmentIds: ["assigned"] });
  const manager = environment.authenticatedContext("manager").firestore();
  await assertFails(manager.doc(job.path).update({ requiredCleanerCount: 1, "billing.hours": deleteField() }));
  await assertFails(manager.doc(assignment.path).update({ paySnapshot: { offeredPay: { mode: "HOURLY", rateCents: 9900 } } }));
});

test("a payout and a concurrent approval correction settle on one amount", async () => {
  const { approveWorkedTime, removeWorkedTimeApproval } = functionsIndex;
  const jobId = "worked-time-settlement";
  const cleanerId = "cleaner-a";
  await createJob(jobId, { operationalStatus: "COMPLETED", assignedCleanerIds: [cleanerId],
    pay: { mode: "HOURLY", rateCents: 2100 } });
  const job = admin.doc(`${root}/jobs/${jobId}`);
  const assignment = job.collection("assignments").doc("assigned");
  await assignment.set({ jobId, organizationId: org, cleanerId, isActive: true });
  const approval = minutes => managerRequest({ jobId, assignmentId: assignment.id, minutes });
  await approveWorkedTime.run(approval(60));

  const manager = environment.authenticatedContext("manager").firestore();
  const receipt = manager.collection(`${root}/payouts`).doc();
  const payout = manager.runTransaction(async transaction => {
    const jobSnapshot = await transaction.get(manager.doc(job.path));
    const shareSnapshot = await transaction.get(manager.doc(assignment.path));
    const previous = jobSnapshot.data().payoutIdsByCleaner;
    assert.equal(previous?.[cleanerId], undefined);
    const cents = shareSnapshot.data().payoutCents;
    transaction.set(receipt, { status: "PAID", jobIds: [jobId], cleanerId, jobAmountsCents: { [jobId]: cents } });
    transaction.update(manager.doc(job.path), { payoutIdsByCleaner: { ...previous, [cleanerId]: receipt.id } });
    return cents;
  });
  const [paid, correction] = await Promise.allSettled([payout, approveWorkedTime.run(approval(120))]);
  assert.equal(paid.status, "fulfilled", paid.reason?.message);
  const final = (await assignment.get()).data();
  assert.equal(paid.value, final.payoutCents);
  if (correction.status === "fulfilled") assert.equal(paid.value, 4200);
  else {
    assert.equal(correction.reason.code, "failed-precondition");
    assert.equal(paid.value, 2100);
  }
  await assert.rejects(removeWorkedTimeApproval.run(approval()), { code: "failed-precondition" });
  await assertFails(manager.doc(job.path).update({ payoutIdsByCleaner: {} }));
  assert.deepEqual((await assignment.get()).data(), final);
});

test("agenda sync adds only the recipient's payment date", async () => {
  const jobId = "paid-service";
  await createJob(jobId, { operationalStatus: "COMPLETED", assignedCleanerIds: ["a", "b"] });
  await sync(jobId);
  await admin.doc(`${root}/payouts/payment`).set({
    status: "PAID", cleanerId: "a", jobIds: [jobId], paidAt: new Date("2026-12-27T07:30:00Z"),
  });
  await admin.doc(`${root}/jobs/${jobId}`).update({ payoutIdsByCleaner: { a: "payment" } });
  assert.equal((await sync(jobId)).written, 1);
  assert.equal((await admin.doc(`${root}/cleanerAgenda/a__${jobId}`).get()).data().paidOn, "2026-12-26");
});
