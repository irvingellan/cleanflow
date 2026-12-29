import { before, after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { syntheticChecklistPng } from "./syntheticChecklistImages.mjs";

// Fail before loading Admin SDK/handlers unless all access is explicitly local and disposable.
const firestorePort = Number(process.env.CLEANFLOW_SECURITY_FIRESTORE_PORT || 8080);
const storagePort = Number(process.env.CLEANFLOW_SECURITY_STORAGE_PORT || 9199);
for (const port of [firestorePort, storagePort]) {
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65_535);
}
for (const [variable, expected] of Object.entries({
  GCLOUD_PROJECT: "demo-cleanflow",
  FIRESTORE_EMULATOR_HOST: `127.0.0.1:${firestorePort}`,
  FIREBASE_STORAGE_EMULATOR_HOST: `127.0.0.1:${storagePort}`,
})) {
  assert.equal(process.env[variable], expected, `Security tests require local ${variable}`);
}

const { initializeApp } = await import("firebase-admin/app");
initializeApp({ projectId: "demo-cleanflow", storageBucket: "demo-cleanflow.appspot.com" });
const { FieldValue, getFirestore, Timestamp } = await import("firebase-admin/firestore");
const { deleteField, serverTimestamp } = await import("firebase/firestore");
const { cleanerSelectionHistoryLimit, cleanerSelectionScheduleLimit, committedCleanerStatuses } =
  await import("../src/features/jobs/cleanerSelectionContext.js");
const {
  createChecklistRun,
  approveChecklistRun,
  assignCleanerDirectly,
  completeJobWithoutChecklist,
  abandonChecklistRunAndCompleteJob,
  getChecklistRun,
  getChecklistCapability,
  getChecklistEvidence,
  getJobPhotoCounts,
  getClientReportCapability,
  createClientReport,
  revokeClientReport,
  issueChecklistCapability,
  revokeChecklistCapability,
  registerManagerPushDevice,
  deactivateManagerPushDevice,
  getManagerNotificationDiagnostics,
  reportManagerNotificationHealth,
  sendDeveloperTestNotification,
  sendCurrentManagerTestNotification,
  submitFeedback,
  publicOffer,
  publicChecklist,
  publicClientReport,
  publicClientPortal,
  clientPortalAccess,
  correctChecklistAnswer,
  correctJobPrices, updateJobPricing,
  rescheduleJob, setJobCleanerSpots, respondToMyOffer,
  getMyJobAccess, getMyJobAccessPhoto, getPropertyAccessPhoto, removePropertyAccessPhoto, uploadPropertyAccessPhoto,
} = await import("../functions/src/index.js");
// index.js only declares Functions; the Functions Admin app starts with the runtime module.
await import("../functions/src/runtime/firebase.js");
const { authorizedManagerDevices } = await import("../functions/src/managerAuthorization.js");
const { checklistCapabilityState } = await import("../functions/src/checklistCapabilityService.js");
const { syncCleanerAgendaForJob } = await import("../functions/src/cleanerAgenda.js");
const { cleanerInbox, managerInboxCollection } = await import("../functions/src/notificationInboxEvents.js");
const { sendCurrentManagerTestNotification: dispatchCurrentDeviceTest } = await import("../functions/src/currentDeviceNotificationTest.js");
const { processChecklistReviewNotification } = await import("../functions/src/checklistReviewNotifications.js");
const { loadEligibleManagerPushDevices } = await import("../functions/src/managerFcmDelivery.js");
const {
  managerOperationalNotificationTypes,
  processManagerOperationalNotification,
} = await import("../functions/src/managerOperationalNotifications.js");
const { createHash } = await import("node:crypto");
const admin = getFirestore();
// Direct service tests must use the Functions dependency's Admin SDK, matching
// its FieldValue classes; root SDK fixtures remain wire-compatible via emulator.
const functionDatabase = createRequire(new URL("../functions/src/index.js", import.meta.url))(
  "firebase-admin/firestore",
).getFirestore();
const org = "cleanflow-demo";
const root = `organizations/${org}`;
const paths = ["clients/client", "properties/property", "cleaners/cleaner", "jobs/job",
  "jobs/job/offers/offer", "jobs/job/issues/issue", "payouts/payout"];
const assignmentPath = "jobs/job/assignments/assignment";
const proofPath = `${root}/payouts/payout/proof/payment-proof`;
let environment;

function account(uid, anonymous = false) {
  return environment.authenticatedContext(uid, { firebase: { sign_in_provider: anonymous ? "anonymous" : "password" } });
}

function request(uid, data = {}, anonymous = false) {
  return {
    auth: uid ? { uid, token: { firebase: { sign_in_provider: anonymous ? "anonymous" : "password" } } } : undefined,
    data,
  };
}

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-cleanflow",
    firestore: { host: "127.0.0.1", port: firestorePort, rules: await readFile("firestore.rules", "utf8") },
    storage: { host: "127.0.0.1", port: storagePort, rules: await readFile("storage.rules", "utf8") },
  });
});
after(async () => { await environment?.cleanup(); });

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.clearStorage();
  const batch = admin.batch();
  for (const path of [...paths, assignmentPath]) batch.set(admin.doc(`${root}/${path}`), { organizationId: org, fixture: true });
  for (const uid of ["manager", "anonymous-member"]) {
    batch.set(admin.doc(`${root}/members/${uid}`), { role: "MANAGER", active: true });
  }
  batch.set(admin.doc(`${root}/members/inactive`), { role: "MANAGER", active: false });
  batch.set(admin.doc(`${root}/members/cleaner`), { role: "CLEANER", active: true });
  batch.set(admin.doc("organizations/other/members/other-manager"), { role: "MANAGER", active: true });
  batch.set(admin.doc("organizations/other/jobs/job"), { organizationId: "other" });
  await batch.commit();
  await environment.withSecurityRulesDisabled(async (context) => {
    await context.storage().ref(proofPath).put(new Uint8Array([1, 2, 3]), { contentType: "image/jpeg" });
  });
});

test("only active same-organization managers read availability and every browser is read-only", async () => {
  const collection = `${root}/cleanerUnavailability`;
  const path = `${collection}/synthetic-block`;
  const data = { organizationId: org, cleanerId: "cleaner", startDate: "2099-12-10", endDate: "2099-12-11",
    createdBy: "CLEANER", createdAt: Timestamp.now() };
  await admin.doc(path).set(data);
  const manager = account("manager").firestore();
  await assertSucceeds(manager.doc(path).get());
  const listed = await assertSucceeds(manager.collection(collection).where("endDate", ">=", "2099-12-10").get());
  assert.equal(listed.size, 1);
  const others = [account("other-manager"), account("inactive"), account("cleaner"), environment.unauthenticatedContext()];
  for (const actor of others) {
    const db = actor.firestore();
    await assertFails(db.doc(path).get());
    await assertFails(db.collection(collection).get());
  }
  for (const db of [manager, account("other-manager").firestore(), account("cleaner").firestore()]) {
    await assertFails(db.doc(`${collection}/new`).set({ organizationId: org, cleanerId: "cleaner" }));
    await assertFails(db.doc(path).update({ startDate: "2099-12-09" }));
    await assertFails(db.doc(path).delete());
  }
  const internalPath = `${root}/cleanerUnavailabilityState/cleaner`;
  await assertFails(manager.doc(internalPath).get());
  await assertFails(manager.doc(internalPath).set({ count: 0 }));
  assert.deepEqual((await admin.doc(path).get()).data(), data);
});

test("active manager can read/query/create/update only supported operational documents", async () => {
  const db = account("manager").firestore();
  for (const path of paths) {
    await assertSucceeds(db.doc(`${root}/${path}`).get());
    await assertSucceeds(db.doc(`${root}/${path}`).update({ updated: true }));
    const collection = db.doc(`${root}/${path}`).parent;
    await assertSucceeds(collection.get());
    const added = collection.doc("new-record");
    await assertSucceeds(added.set({ organizationId: org }));
  }
});

test("manual offer pay is editable while pending and is frozen after response", async () => {
  const path = `${root}/jobs/job/offers/offer`;
  await admin.doc(path).update({ status: "PENDING", offeredCompensation: 40 });
  const managerOffer = account("manager").firestore().doc(path);
  await assertSucceeds(managerOffer.update({ offeredCompensation: 45 }));
  await assertFails(managerOffer.update({ status: "INTERESTED", offeredCompensation: 55 }));
  await assertSucceeds(managerOffer.update({ status: "INTERESTED" }));
  for (const patch of [
    { offeredCompensation: 55 }, { offeredPay: { mode: "HOURLY", rateCents: 2500 } },
    { offeredFirstSlotExtraCents: 1 }, { fixedHousePay: { totalCents: 9000, teamSize: 2 } }, { status: "PENDING" },
  ]) {
    await assertFails(managerOffer.update(patch));
  }
  await assertSucceeds(managerOffer.update({ managerDecision: "NOT_SELECTED" }));
});

test("Job price correction records are readable only by active managers of that organization", async () => {
  const path = `${root}/jobs/job/corrections`;
  await admin.doc(`${path}/correction`).set({ kind: "CLIENT_PRICE" });
  const manager = account("manager").firestore().collection(path);
  await assertSucceeds(manager.doc("correction").get());
  await assertSucceeds(manager.orderBy("kind").get());
  for (const actor of [account("cleaner"), account("other-manager"), account("inactive")]) {
    const collection = actor.firestore().collection(path);
    await assertFails(collection.doc("correction").get());
    await assertFails(collection.get());
    await assertFails(collection.doc("new").set({ kind: "CLIENT_PRICE" }));
  }
  await assertFails(manager.doc("new").set({ kind: "CLIENT_PRICE" }));
  await assertFails(manager.doc("correction").update({ reason: "Rewritten reason" }));
  await assertFails(manager.doc("correction").delete());
});

test("only active managers of the company read and save what its invoices carry, and nothing else fits there", async () => {
  const path = `${root}/settings/statement`;
  const now = serverTimestamp();
  const logo = { data: "data:image/jpeg;base64,/9j/AA==", width: 640, height: 273 };
  const settings = { companyName: "Example Cleaning", howToPay: "Zelle: 555 0100", logo, updatedAt: now, updatedByUid: "manager" };
  const manager = account("manager").firestore();
  await assertSucceeds(manager.doc(path).get());
  await assertSucceeds(manager.doc(path).set(settings));
  await assertSucceeds(manager.doc(path).set({ ...settings, companyName: "", howToPay: "", logo: null }));
  await assertSucceeds(manager.doc(path).get());
  for (const [reason, change] of Object.entries({
    "another field": { apiKey: "x" },
    "a long name": { companyName: "x".repeat(81) },
    "a long text": { howToPay: "x".repeat(501) },
    "a logo that is a link": { logo: { ...logo, data: "https://example.com/logo.jpg" } },
    "a logo that is a page": { logo: { ...logo, data: "data:text/html;base64,PGI+" } },
    "a heavy logo": { logo: { ...logo, data: `data:image/jpeg;base64,${"A".repeat(400_000)}` } },
    "a logo without a size": { logo: { data: logo.data } },
    "a logo of zero width": { logo: { ...logo, width: 0 } },
    "someone else's name on the change": { updatedByUid: "other-manager" },
    "an invented date": { updatedAt: new Date(0) },
  })) {
    await assert.doesNotReject(assertFails(manager.doc(path).set({ ...settings, ...change })), reason);
  }
  const { logo: _logo, ...withoutLogo } = settings;
  await assertFails(manager.doc(path).set(withoutLogo));
  await assertFails(manager.doc(path).delete());
  await assertFails(manager.collection(`${root}/settings`).get());
  await assertFails(manager.doc(`${root}/settings/other`).set(settings));
  for (const uid of ["cleaner", "inactive", "other-manager", "outsider"]) {
    const other = account(uid).firestore();
    await assertFails(other.doc(path).get());
    await assertFails(other.doc(path).set({ ...settings, updatedByUid: uid }));
  }
  await assertFails(environment.unauthenticatedContext().firestore().doc(path).get());
});

test("a manager adds an extra charge to a Job, and it survives a price change that stays server-owned", async () => {
  const job = account("manager").firestore().doc(`${root}/jobs/job`);
  const additionalFees = [{ id: "fee", amountCents: 4000, reason: "Extra dirty", addedAt: "2026-12-28T18:00:00.000Z", addedByUid: "manager" }];
  await assertSucceeds(job.update({ "billing.additionalFees": additionalFees, updatedAt: serverTimestamp() }));
  await assertFails(job.update({ "billing.mode": "HOURLY", "billing.hourlyRateCents": 9900 }));
  await assertFails(job.update({ billing: { additionalFees, hourlyRateCents: 9900 } }));
  await assertFails(account("cleaner").firestore().doc(job.path).update({ "billing.additionalFees": [] }));
  const stored = async () => (await admin.doc(job.path).get()).data();

  await updateJobPricing.run(request("manager", { jobId: "job", prices: { clientPrice: 350, cleanerPayout: 200 } }));
  assert.deepEqual((await stored()).billing, { additionalFees });
  await updateJobPricing.run(request("manager", { jobId: "job", prices: { billing: { mode: "HOURLY", hourlyRateCents: 4500 }, cleanerPayout: 200 } }));
  assert.deepEqual((await stored()).billing, { additionalFees, mode: "HOURLY", hourlyRateCents: 4500 });
  await updateJobPricing.run(request("manager", { jobId: "job", prices: { clientPrice: 300, cleanerPayout: 200 } }));
  assert.deepEqual((await stored()).billing, { additionalFees, mode: "FIXED" });
  assert.equal((await stored()).clientPrice, 300);
});

test("a finished Job takes an extra charge after its hours are approved and its cleaner is paid, and keeps both", async () => {
  const path = `${root}/jobs/job`;
  const hours = { approved: true, approvedMinutes: 240, source: "APPROVED_ASSIGNMENTS", roster: ["cleaner"], assignmentIds: ["assignment"] };
  const paid = {
    schemaVersion: 2, operationalStatus: "COMPLETED", assignedCleanerIds: ["cleaner"], approvedAssignments: { assignment: "cleaner" },
    billing: { mode: "HOURLY", hourlyRateCents: 4500, hours }, hasPayAdjustments: true,
    payoutIdsByCleaner: { cleaner: "payout" }, payoutAdjustmentChecks: { cleaner: "payout" },
  };
  await admin.doc(path).set({ organizationId: org, fixture: true, ...paid });
  const job = account("manager").firestore().doc(path);
  const additionalFees = [{ id: "fee", amountCents: 4000, reason: "", addedAt: "2026-12-28T18:00:00.000Z", addedByUid: "manager" }];
  await assertSucceeds(job.update({ "billing.additionalFees": additionalFees, updatedAt: serverTimestamp() }));
  await assertFails(job.update({ "billing.additionalFees": [], "billing.hours.approvedMinutes": 60 }));
  const stored = (await admin.doc(path).get()).data();
  assert.deepEqual(stored.billing, { ...paid.billing, additionalFees });
  assert.deepEqual(stored.payoutIdsByCleaner, paid.payoutIdsByCleaner);
  await assertSucceeds(job.update({ "billing.additionalFees": [], updatedAt: serverTimestamp() }));
});

test("the background work record is readable only by active managers and written only by the server", async () => {
  const path = `${root}/jobs/job/workActivity`;
  await admin.doc(`${path}/cleaner`).set({ cleanerId: "cleaner", firstActionSource: "CHECKLIST_ANSWER" });
  const manager = account("manager").firestore().collection(path);
  await assertSucceeds(manager.doc("cleaner").get());
  await assertSucceeds(manager.get());
  for (const actor of [account("cleaner"), account("other-manager"), account("inactive")]) {
    const collection = actor.firestore().collection(path);
    await assertFails(collection.doc("cleaner").get());
    await assertFails(collection.get());
    await assertFails(collection.doc("cleaner").set({ firstActionSource: "CHECKLIST_ANSWER" }));
  }
  await assertFails(manager.doc("new").set({ firstActionSource: "CHECKLIST_ANSWER" }));
  await assertFails(manager.doc("cleaner").update({ firstActionSource: "CHECKLIST_SENT" }));
  await assertFails(manager.doc("cleaner").delete());
});

test("the paid Job client price changes through the callable with an auditable history", async () => {
  const path = `${root}/jobs/job`;
  const job = admin.doc(path);
  const hours = { approved: true, quantity: 3 };
  const cleanerFields = { pay: { mode: "FIXED", perCleanerCents: 8000 } };
  await job.update({ clientPrice: 100, billing: { hours }, ...cleanerFields });
  const browser = account("manager").firestore().doc(path);
  await updateJobPricing.run(request("manager", { jobId: "job", prices: { clientPrice: 120, pay: cleanerFields.pay } }));
  await assertSucceeds(browser.update({ payoutId: "payout", payoutPaidAt: serverTimestamp() }));
  const { payoutPaidAt } = (await job.get()).data();
  await assertFails(browser.update({ clientPrice: 150 }));
  await assertFails(browser.update({ "billing.mode": "HOURLY", "billing.hourlyRateCents": 6000 }));
  await assertFails(browser.update({ payoutId: deleteField(), payoutPaidAt: deleteField() }));
  const data = { jobId: "job", clientPricing: { mode: "HOURLY", hourlyRateCents: 6000 }, reason: "Confirmed hourly rate" };
  await assert.rejects(correctJobPrices.run(request("cleaner", data)), { code: "permission-denied" });
  await assert.rejects(correctJobPrices.run(request("other-manager", data)), { code: "permission-denied" });
  assert.deepEqual(await correctJobPrices.run(request("manager", data)), { unchanged: false });
  assert.deepEqual(await correctJobPrices.run(request("manager", data)), { unchanged: true });
  assert.deepEqual((await job.get()).data(), {
    organizationId: org, fixture: true, payoutId: "payout", payoutPaidAt, ...cleanerFields,
    billing: { mode: "HOURLY", hourlyRateCents: 6000, hours },
  });
  const records = await job.collection("corrections").get();
  assert.equal(records.size, 1);
  const { at, ...record } = records.docs[0].data();
  assert.ok(at instanceof Timestamp);
  assert.deepEqual(record, {
    kind: "CLIENT_PRICE",
    before: { mode: "FIXED", amountCents: 12000 },
    after: data.clientPricing,
    reason: data.reason,
    byUid: "manager",
    afterPayout: true,
  });
});

test("a manager browser archives and updates operational documents but cannot delete them", async () => {
  const db = account("manager").firestore();
  for (const path of [...paths, assignmentPath]) {
    const reference = db.doc(`${root}/${path}`);
    await assertFails(reference.delete());
    assert.equal((await admin.doc(`${root}/${path}`).get()).exists, true);
  }
  const batch = db.batch();
  batch.update(db.doc(`${root}/jobs/job`), { updated: true });
  batch.delete(db.doc(`${root}/${assignmentPath}`));
  await assertFails(batch.commit());
  for (const path of ["clients/client", "properties/property", "cleaners/cleaner"]) {
    const reference = db.doc(`${root}/${path}`);
    await assertSucceeds(reference.update({ archivedAt: serverTimestamp() }));
    await assertSucceeds(reference.update({ archivedAt: deleteField() }));
  }
  // Archiving a Job changes its checklist context, so each step advances the revision.
  const job = db.doc(`${root}/jobs/job`);
  await assertSucceeds(job.update({
    archivedAt: serverTimestamp(), archivedBy: "manager", archiveReason: "OTHER", archiveNote: "Synthetic note",
    checklistContextRevision: 1,
  }));
  // Any manager can list the deleted services with their reason; no developer access is involved.
  const deletedJobs = await assertSucceeds(db.collection(`${root}/jobs`)
    .where("archivedAt", ">", new Date(0)).orderBy("archivedAt", "desc").limit(101).get());
  assert.deepEqual(deletedJobs.docs.map((snapshot) => [snapshot.id, snapshot.get("archiveReason")]), [["job", "OTHER"]]);
  await assertSucceeds(job.update({ archivedAt: deleteField(), checklistContextRevision: 2 }));
  await assertSucceeds(db.doc(`${root}/payouts/payout`).update({ status: "VOID" }));
  await assertSucceeds(db.doc(`${root}/jobs/job/issues/issue`).update({ status: "RESOLVED" }));
  await assertSucceeds(db.doc(`${root}/jobs/job/offers/offer`).update({ status: "CANCELLED" }));
});

test("only Functions write Property access photo metadata and no browser can access the objects", async () => {
  const path = `${root}/properties/property`;
  const photo = { id: "a".repeat(32), caption: "Synthetic gate" };
  const manager = account("manager").firestore().doc(path);
  const fresh = account("manager").firestore().doc(`${root}/properties/new-photo-property`);
  await assertFails(fresh.set({ organizationId: org, cleanerAccessPhotos: [] }));
  await assertSucceeds(fresh.set({ organizationId: org }));
  await assertFails(manager.update({ cleanerAccessPhotos: [photo] }));
  await admin.doc(path).update({ cleanerAccessPhotos: [photo] });
  await assertFails(manager.update({ cleanerAccessPhotos: [{ ...photo, caption: "Changed" }] }));
  await assertFails(manager.update({ cleanerAccessPhotos: deleteField() }));
  await assertFails(manager.set({ organizationId: org, name: "Replacement" }));
  await assertSucceeds(manager.update({ name: "Allowed Property edit" }));
  assert.deepEqual((await manager.get()).data().cleanerAccessPhotos, [photo]);

  const object = `${path}/accessPhotos/${photo.id}.jpg`;
  const bytes = new Uint8Array([255, 216, 255, 217]);
  await environment.withSecurityRulesDisabled((context) => context.storage().ref(object).put(bytes, { contentType: "image/jpeg" }));
  for (const actor of [account("cleaner"), account("inactive"), account("other-manager"), environment.unauthenticatedContext()]) {
    await assertFails(actor.firestore().doc(path).get());
  }
  for (const actor of [account("manager"), account("cleaner"), environment.unauthenticatedContext()]) {
    const file = actor.storage().ref(object);
    await assertFails(file.getMetadata());
    await assertFails(file.put(bytes, { contentType: "image/jpeg" }));
    await assertFails(file.delete());
  }
});

test("access photos round-trip through authenticated callables without entering agenda or Inbox documents", async () => {
  const propertyId = "property";
  const caption = "Synthetic access-photo caption";
  const { photo } = await uploadPropertyAccessPhoto.run(request("manager", {
    propertyId, contentType: "image/png", dataBase64: syntheticChecklistPng().toString("base64"), caption,
  }));
  const { id: photoId } = photo;
  const property = admin.doc(`${root}/properties/${propertyId}`);
  const stored = (await property.get()).data().cleanerAccessPhotos[0];
  assert.deepEqual([stored.id, stored.caption, stored.createdByUid], [photoId, caption, "manager"]);
  assert.equal(typeof stored.createdAt.toMillis, "function");
  const managerRead = await getPropertyAccessPhoto.run(request("manager", { propertyId, photoId }));
  assert.deepEqual(Object.keys(managerRead).sort(), ["contentType", "dataBase64"]);
  assert.equal(managerRead.contentType, "image/jpeg");
  assert.equal(Buffer.from(managerRead.dataBase64, "base64").length, stored.sizeBytes);

  const jobId = "job";
  const cleanerId = "cleaner";
  const sessionId = "synthetic-session";
  await admin.doc(`${root}/members/cleaner`).update({ organizationId: org, cleanerId, sessionId });
  await admin.doc(`${root}/cleaners/cleaner`).update({ active: true });
  await admin.doc(`${root}/jobs/${jobId}`).update({
    propertyId, operationalStatus: "IN_PROGRESS", schemaVersion: 2, assignedCleanerIds: [cleanerId],
    scheduledDate: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date()),
  });
  await property.update({ cleanerAccess: { shared: true } });
  const cleaner = request("cleaner", { jobId, photoId });
  cleaner.auth.token.cleanerHub = { organizationId: org, cleanerId, sessionId };
  assert.deepEqual((await getMyJobAccess.run(cleaner)).photos, [{ id: photoId, caption }]);
  assert.deepEqual(await getMyJobAccessPhoto.run(cleaner), managerRead);

  // A caption and the order change through the same manager callable, without a new image.
  const { photo: second } = await uploadPropertyAccessPhoto.run(request("manager", {
    propertyId, contentType: "image/png", dataBase64: syntheticChecklistPng().toString("base64"),
  }));
  const secondCaption = "Synthetic second caption";
  const edited = await uploadPropertyAccessPhoto.run(request("manager", {
    propertyId, photoId: second.id, caption: secondCaption, position: 0,
  }));
  assert.deepEqual(edited.photos.map((entry) => entry.id), [second.id, photoId]);
  // Only the caption and the place change; every other stored value stays as it was.
  const plain = (entries) => entries.map((entry) => ({ ...entry, createdAt: entry.createdAt.toMillis() }));
  assert.deepEqual(plain((await property.get()).data().cleanerAccessPhotos), plain([{ ...second, caption: secondCaption }, stored]));
  assert.deepEqual((await getMyJobAccess.run(cleaner)).photos, [{ id: second.id, caption: secondCaption }, { id: photoId, caption }]);
  await assert.rejects(uploadPropertyAccessPhoto.run(request("cleaner", { propertyId, photoId, caption: "x" })), { code: "permission-denied" });
  assert.deepEqual(await removePropertyAccessPhoto.run(request("manager", { propertyId, photoId: second.id })), { removed: true });

  await syncCleanerAgendaForJob(functionDatabase, { organizationId: org, jobId });
  const agenda = await admin.collection(`${root}/cleanerAgenda`).get();
  assert.ok(agenda.size > 0);
  const serialized = JSON.stringify(agenda.docs.map((entry) => entry.data()));
  for (const privateValue of [photoId, caption, managerRead.dataBase64]) assert.equal(serialized.includes(privateValue), false);
  const organization = admin.doc(root);
  assert.equal((await cleanerInbox(organization, cleanerId).get()).empty, true);
  assert.equal((await organization.collection(managerInboxCollection).get()).empty, true);
  await property.update({ cleanerAccess: { shared: false } });
  assert.deepEqual(await getMyJobAccessPhoto.run(cleaner), { state: "not-provided" });
  assert.deepEqual(await removePropertyAccessPhoto.run(request("manager", { propertyId, photoId })), { removed: true });
  assert.deepEqual((await property.get()).data().cleanerAccessPhotos, []);
  await assert.rejects(getPropertyAccessPhoto.run(request("manager", { propertyId, photoId })), { code: "not-found" });
});

test("only an active manager can update Job price snapshots without changing checklist context", async () => {
  const managerJob = account("manager").firestore().doc(`${root}/jobs/job`);
  const cleanerJob = account("cleaner").firestore().doc(`${root}/jobs/job`);

  const prices = { clientPrice: 350, cleanerPayout: 200 };
  await assertFails(managerJob.update(prices));
  await assertFails(cleanerJob.update(prices));
  await assert.rejects(updateJobPricing.run(request("cleaner", { jobId: "job", prices })), { code: "permission-denied" });
  await updateJobPricing.run(request("manager", { jobId: "job", prices }));
  const updated = (await admin.doc(managerJob.path).get()).data();
  assert.equal(updated.clientPrice, 350);
  assert.equal(updated.cleanerPayout, 200);
  assert.equal(updated.checklistContextRevision, undefined);
});

test("only a manager can write a known Job service type without changing the checklist access revision", async () => {
  const jobs = account("manager").firestore().collection(`${root}/jobs`);
  const legacy = jobs.doc("job");
  await assertSucceeds(legacy.update({ notes: "Synthetic note" }));
  assert.equal((await legacy.get()).data().serviceType, undefined);

  for (const serviceType of ["STANDARD", "AIRBNB_TOUCH_UP", "DEEP_CLEANING", "MOVE_IN_OUT", "POST_CONSTRUCTION"]) {
    const created = jobs.doc();
    await assertSucceeds(created.set({ organizationId: org, serviceType }));
    await assertSucceeds(legacy.update({ serviceType }));
  }
  assert.equal((await legacy.get()).data().checklistContextRevision, undefined);
  const existing = jobs.doc("typed");
  await assertSucceeds(existing.set({ organizationId: org, serviceType: "DEEP_CLEANING", checklistContextRevision: 0 }));
  await assertSucceeds(existing.update({ serviceType: "POST_CONSTRUCTION" }));
  assert.equal((await existing.get()).data().checklistContextRevision, 0);

  for (const serviceType of ["OTHER", null, 1, ["STANDARD"]]) {
    await assertFails(jobs.doc().set({ organizationId: org, serviceType }));
    await assertFails(legacy.update({ serviceType }));
  }
  for (const uid of ["cleaner", "other-manager", "inactive"]) {
    const inaccessibleJobs = account(uid).firestore().collection(`${root}/jobs`);
    await assertFails(inaccessibleJobs.doc("job").update({ serviceType: "STANDARD" }));
    await assertFails(inaccessibleJobs.doc().set({ organizationId: org, serviceType: "STANDARD" }));
  }
});

test("manager browser cannot complete a Job directly even with the correct context revision", async () => {
  const jobs = account("manager").firestore().collection(`${root}/jobs`);
  const job = jobs.doc("job");
  await admin.doc(`${root}/jobs/job`).set({
    organizationId: org,
    operationalStatus: "ASSIGNED",
    checklistContextRevision: 1,
  });

  await assertSucceeds(job.update({ operationalStatus: "IN_PROGRESS" }));
  await assertFails(job.update({ operationalStatus: "COMPLETED", checklistContextRevision: 2 }));
  const afterDeniedCompletion = (await admin.doc(`${root}/jobs/job`).get()).data();
  assert.equal(afterDeniedCompletion.operationalStatus, "IN_PROGRESS");
  assert.equal(afterDeniedCompletion.checklistContextRevision, 1);
  await assertSucceeds(job.update({ notes: "Unrelated manager edit" }));
  await assertFails(job.update({ completedAt: new Date() }));
  await assertFails(jobs.doc("completed-on-create").set({
    organizationId: org,
    operationalStatus: "COMPLETED",
    checklistContextRevision: 0,
  }));
  await assertFails(jobs.doc("timestamp-on-create").set({
    organizationId: org,
    operationalStatus: "ASSIGNED",
    completedAt: new Date(),
  }));
});

test("direct Assignment callable requires active manager and creates no Offer", async () => {
  await admin.doc(`${root}/jobs/job`).set({
    organizationId: org, schemaVersion: 2, operationalStatus: "UNASSIGNED",
    assignedCleanerIds: [], checklistContextRevision: 0,
  });
  await admin.doc(`${root}/cleaners/cleaner-a`).set({ organizationId: org, name: "Example Cleaner", active: true });
  const existingOffer = (await admin.doc(`${root}/jobs/job/offers/offer`).get()).data();
  await assert.rejects(assignCleanerDirectly.run(request("cleaner", { jobId: "job", cleanerId: "cleaner-a" })),
    { code: "permission-denied" });
  await assert.rejects(assignCleanerDirectly.run(request("other-manager", { jobId: "job", cleanerId: "cleaner-a" })),
    { code: "permission-denied" });
  const result = await assignCleanerDirectly.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  assert.equal(result.operationalStatus, "ASSIGNED");
  const job = (await admin.doc(`${root}/jobs/job`).get()).data();
  assert.deepEqual(job.assignedCleanerIds, ["cleaner-a"]);
  assert.equal(job.checklistContextRevision, 1);
  const assignments = await admin.doc(`${root}/jobs/job`).collection("assignments")
    .where("isActive", "==", true).get();
  assert.equal(assignments.size, 1);
  assert.equal(assignments.docs[0].data().source, "MANAGER_DIRECT");
  assert.equal(assignments.docs[0].data().sourceOfferId, undefined);
  assert.deepEqual((await admin.doc(`${root}/jobs/job/offers/offer`).get()).data(), existingOffer);
});

test("no-checklist completion callable is manager-only and refuses an existing Run", async () => {
  const jobRef = admin.doc(`${root}/jobs/job`);
  await jobRef.set({ organizationId: org, operationalStatus: "ASSIGNED", checklistContextRevision: 1 });
  await assert.rejects(completeJobWithoutChecklist.run(request("cleaner", { jobId: "job" })),
    { code: "permission-denied" });
  await jobRef.collection("checklistRuns").doc("initial").set({ status: "DRAFT" });
  await assert.rejects(completeJobWithoutChecklist.run(request("manager", { jobId: "job" })),
    { code: "failed-precondition" });
  assert.equal((await jobRef.get()).data().operationalStatus, "ASSIGNED");
  await jobRef.collection("checklistRuns").doc("initial").delete();
  assert.deepEqual(await completeJobWithoutChecklist.run(request("manager", { jobId: "job" })),
    { completed: true, operationalStatus: "COMPLETED" });
  assert.equal((await jobRef.get()).data().operationalStatus, "COMPLETED");
  await assertFails(account("manager").firestore().doc(`${root}/jobs/job`)
    .update({ completedAt: new Date("2026-09-29T00:00:00Z") }));
  await assertFails(account("manager").firestore().doc(`${root}/jobs/job`)
    .update({ operationalStatus: "IN_PROGRESS", checklistContextRevision: 3 }));
  assert.deepEqual(await completeJobWithoutChecklist.run(request("manager", { jobId: "job" })),
    { completed: false, operationalStatus: "COMPLETED" });
});

test("explicit DRAFT abandonment is manager-only, preserves saved work, and revokes the cleaner link", async () => {
  await seedEligibleChecklistJob();
  const runRef = admin.doc(`${root}/jobs/job/checklistRuns/initial`);
  const jobRef = admin.doc(`${root}/jobs/job`);
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const draftRef = runRef.collection("drafts").doc("current");
  const evidenceRef = runRef.collection("evidence").doc("living-belongings");
  await draftRef.set({ revision: 1, checklistAnswers: { "living-belongings": "DONE" }, inventoryAnswers: { "hand-soap": "LOW" } });
  await evidenceRef.set({ requirementId: "living-belongings", status: "SAVED" });
  const beforeDraft = (await draftRef.get()).data();
  const beforeEvidence = (await evidenceRef.get()).data();

  for (const [uid, anonymous, code] of [
    [null, false, "unauthenticated"],
    ["anonymous-member", true, "unauthenticated"],
    ["cleaner", false, "permission-denied"],
    ["inactive", false, "permission-denied"],
    ["other-manager", false, "permission-denied"],
  ]) {
    await assert.rejects(abandonChecklistRunAndCompleteJob.run(request(uid, { jobId: "job" }, anonymous)), { code });
  }
  await assertFails(account("manager").firestore().doc(runRef.path).update({ status: "ABANDONED" }));
  assert.equal((await publicChecklistGet(issued.token)).code, 200);

  const first = await abandonChecklistRunAndCompleteJob.run(request("manager", { jobId: "job" }));
  assert.deepEqual(first, { completed: true, operationalStatus: "COMPLETED" });
  const job = (await jobRef.get()).data();
  const run = (await runRef.get()).data();
  const capability = (await runRef.collection("checklistCapabilities").doc("active").get()).data();
  assert.equal(job.operationalStatus, "COMPLETED");
  assert.ok(job.completedAt);
  assert.equal(job.checklistContextRevision, 2);
  assert.equal(run.status, "ABANDONED");
  assert.ok(run.abandonedAt);
  assert.equal(run.abandonedByUid, "manager");
  assert.equal(capability.status, "REVOKED");
  assert.equal((await publicChecklistGet(issued.token)).code, 410);
  assert.deepEqual((await draftRef.get()).data(), beforeDraft);
  assert.deepEqual((await evidenceRef.get()).data(), beforeEvidence);
  const { run: managerView } = await getChecklistRun.run(request("manager", { jobId: "job" }));
  assert.equal(managerView.status, "ABANDONED");
  assert.equal(managerView.draft.checklistAnswers["living-belongings"], "DONE");
  assert.equal(managerView.draft.inventoryAnswers["hand-soap"], "LOW");
  assert.equal(job.clientPrice, 999);

  const completedAt = job.completedAt.toMillis();
  const retry = await abandonChecklistRunAndCompleteJob.run(request("manager", { jobId: "job" }));
  assert.deepEqual(retry, { completed: false, operationalStatus: "COMPLETED" });
  assert.equal((await jobRef.get()).data().completedAt.toMillis(), completedAt);
  assert.equal((await jobRef.get()).data().checklistContextRevision, 2);
});

test("READY and archived checklist Jobs cannot use DRAFT abandonment", async () => {
  await seedEligibleChecklistJob();
  const runRef = admin.doc(`${root}/jobs/job/checklistRuns/initial`);
  const jobRef = admin.doc(`${root}/jobs/job`);
  await runRef.update({ status: "READY_FOR_REVIEW" });
  await assert.rejects(abandonChecklistRunAndCompleteJob.run(request("manager", { jobId: "job" })),
    { code: "failed-precondition" });
  assert.equal((await jobRef.get()).data().operationalStatus, "ASSIGNED");
  assert.equal((await runRef.get()).data().status, "READY_FOR_REVIEW");

  await runRef.update({ status: "DRAFT" });
  await jobRef.update({ archivedAt: Timestamp.now() });
  await assert.rejects(abandonChecklistRunAndCompleteJob.run(request("manager", { jobId: "job" })),
    { code: "failed-precondition" });
  assert.equal((await jobRef.get()).data().operationalStatus, "ASSIGNED");
  assert.equal((await runRef.get()).data().status, "DRAFT");
});

test("browser-created Jobs cannot begin with an arbitrary schedule revision", async () => {
  const jobs = account("manager").firestore().collection(`${root}/jobs`);
  await assertFails(jobs.doc("revision-one").set({ organizationId: org, scheduleRevision: 1 }));
  await assertFails(jobs.doc("revision-negative").set({ organizationId: org, scheduleRevision: -1 }));
  await assertSucceeds(jobs.doc("revision-zero").set({ organizationId: org, scheduleRevision: 0 }));
});

test("manager browsers cannot directly read or mutate server-only checklist notification and client report records", async () => {
  const db = account("manager").firestore();
  const pathsToProtect = [
    "clientReportTokenLookups/" + "a".repeat(64),
    root + "/jobs/job/checklistRuns/initial/clientReportCapabilities/active",
    root + "/jobs/job/checklistRuns/initial/managerNotificationDeliveries/" + "b".repeat(64),
    root + "/managerNotificationDeviceHealth/" + "c".repeat(64),
    root + "/developerNotificationTests/test-attempt",
    root + "/developerNotificationTestCooldowns/manager",
  ];
  for (const path of pathsToProtect) {
    await assertFails(db.doc(path).get());
    await assertFails(db.doc(path).set({ status: "ACTIVE" }));
    await assertFails(db.doc(path).update({ status: "ACTIVE" }));
    await assertFails(db.doc(path).delete());
  }
});

for (const [label, context] of [
  ["unrelated authenticated user", () => account("outsider")],
  ["signed-out user", () => environment.unauthenticatedContext()],
  ["anonymous user even with a membership", () => account("anonymous-member", true)],
  ["other organization's manager", () => account("other-manager")],
  ["inactive member", () => account("inactive")],
  ["non-manager member", () => account("cleaner")],
]) {
  test(`${label} cannot read/write operations or payout proofs`, async () => {
    const client = context();
    for (const path of [...paths, assignmentPath]) {
      await assertFails(client.firestore().doc(`${root}/${path}`).get());
      await assertFails(client.firestore().doc(`${root}/${path}`).set({ organizationId: org }));
    }
    await assertFails(client.storage().ref(proofPath).getMetadata());
    await assertFails(client.storage().ref(proofPath).put(new Uint8Array([1]), { contentType: "image/jpeg" }));
  });
}

test("organization A manager cannot use organization B paths regardless of payload orgId", async () => {
  const client = account("manager");
  await assertFails(client.firestore().doc("organizations/other/jobs/job").get());
  await assertFails(client.firestore().doc("organizations/other/jobs/job").set({ organizationId: org }));
  await assertFails(client.storage().ref("organizations/other/payouts/p/proof/payment-proof")
    .put(new Uint8Array([1]), { contentType: "image/jpeg" }));
});

test("Job checklist context revision is monotonic and Assignment mutations advance it atomically", async () => {
  const db = account("manager").firestore();
  const job = db.doc(`${root}/jobs/job`);
  const assignment = db.doc(`${root}/${assignmentPath}`);

  await assertFails(assignment.set({ cleanerId: "cleaner-a", isActive: true }));

  const assign = db.batch();
  assign.update(job, {
    assignedCleanerIds: ["cleaner-a"],
    operationalStatus: "ASSIGNED",
    checklistContextRevision: 1,
  });
  assign.set(assignment, { cleanerId: "cleaner-a", isActive: true });
  await assertSucceeds(assign.commit());

  await assertSucceeds(job.update({ notes: "Unrelated manager edit" }));
  await assertFails(job.update({ checklistContextRevision: 0 }));
  await assertFails(job.update({ checklistContextRevision: -1 }));
  await assertFails(job.update({ scheduledDate: "2026-09-22", checklistContextRevision: 1 }));
  await assertFails(job.update({ scheduledDate: "2026-09-22", checklistContextRevision: 2 }));
  await assertFails(job.update({ scheduledStart: "11:00", checklistContextRevision: 2 }));
  await assertFails(job.update({ scheduleRevision: 1 }));
  await assertFails(job.set({ organizationId: org, fixture: true }));

  await assertFails(assignment.update({ cleanerId: "cleaner-b" }));
  await assertFails(assignment.update({ isActive: false }));
  const remove = db.batch();
  remove.update(job, {
    assignedCleanerIds: [],
    operationalStatus: "OFFERED",
    checklistContextRevision: 2,
  });
  remove.update(assignment, { isActive: false });
  await assertSucceeds(remove.commit());
});

test("browser roster writes cannot forge or erase server-owned attendance acknowledgment", async () => {
  const db = account("manager").firestore();
  const job = db.doc(`${root}/jobs/job`);
  const assignment = db.doc(`${root}/${assignmentPath}`);
  for (const field of ["cleanerAcknowledgedAt", "cleanerAcknowledgedOfferId"]) {
    const create = db.batch();
    create.update(job, { assignedCleanerIds: ["cleaner-a"], checklistContextRevision: 1 });
    create.set(assignment, { cleanerId: "cleaner-a", isActive: true, [field]: "forged" });
    await assertFails(create.commit());
    await assertFails(assignment.update({ [field]: "forged" }));
  }

  await admin.doc(`${root}/${assignmentPath}`).set({
    cleanerId: "cleaner-a", isActive: true, sourceOfferId: "offer-a",
    cleanerAcknowledgedAt: Timestamp.fromMillis(1), cleanerAcknowledgedOfferId: "offer-a",
  });
  for (const field of ["cleanerAcknowledgedAt", "cleanerAcknowledgedOfferId"]) {
    await assertFails(assignment.update({ [field]: deleteField() }));
    const forgedRemoval = db.batch();
    forgedRemoval.update(job, { assignedCleanerIds: [], checklistContextRevision: 1 });
    forgedRemoval.update(assignment, { isActive: false, [field]: "forged" });
    await assertFails(forgedRemoval.commit());
  }
  const remove = db.batch();
  remove.update(job, { assignedCleanerIds: [], checklistContextRevision: 1 });
  remove.update(assignment, { isActive: false });
  await assertSucceeds(remove.commit());
  const retained = (await admin.doc(`${root}/${assignmentPath}`).get()).data();
  assert.equal(retained.cleanerAcknowledgedOfferId, "offer-a");
  assert.equal(retained.cleanerAcknowledgedAt.toMillis(), 1);
});

async function seedRescheduleJob({ jobId = "job", status = "UNASSIGNED", revisions = {}, archivedAt } = {}) {
  const jobReference = admin.doc(`${root}/jobs/${jobId}`);
  await jobReference.set({
    organizationId: org,
    propertyId: "property",
    propertyName: "Fixture Property",
    clientId: "client",
    clientName: "Fixture Client",
    scheduledDate: "2026-10-01",
    scheduledStart: "10:00",
    operationalStatus: status,
    clientPrice: 350,
    cleanerPayout: 200,
    notes: "Keep this note",
    guestName: "Existing guest",
    dataProvenance: "REAL",
    assignedCleanerIds: status === "ASSIGNED" ? ["cleaner-a"] : [],
    ...(archivedAt ? { archivedAt } : {}),
    ...revisions,
  });
  return jobReference;
}

test("active manager reschedules an unassigned Job with an atomic actor/time/revision audit", async () => {
  const jobReference = await seedRescheduleJob();
  await admin.doc(`${root}/jobs/second-job`).set({
    organizationId: org,
    operationalStatus: "UNASSIGNED",
    scheduledDate: "2026-10-03",
  });
  const result = await rescheduleJob.run(request("manager", {
    jobId: "job",
    scheduledDate: "2026-10-05",
    scheduledStart: "14:30",
  }));

  assert.deepEqual(result, {
    jobId: "job",
    changed: true,
    scheduledDate: "2026-10-05",
    scheduledStart: "14:30",
    scheduleRevision: 1,
    checklistContextRevision: 1,
  });
  const [job, history] = await Promise.all([
    jobReference.get(),
    jobReference.collection("scheduleHistory").doc("1").get(),
  ]);
  assert.equal(job.data().scheduledDate, "2026-10-05");
  assert.equal(job.data().scheduledStart, "14:30");
  assert.equal(job.data().scheduleRevision, 1);
  assert.equal(job.data().checklistContextRevision, 1);
  assert.equal(history.data().previousScheduledDate, "2026-10-01");
  assert.equal(history.data().previousScheduledStart, "10:00");
  assert.equal(history.data().newScheduledDate, "2026-10-05");
  assert.equal(history.data().newScheduledStart, "14:30");
  assert.equal(history.data().actorUid, "manager");
  assert.ok(history.data().changedAt instanceof Timestamp);
  assert.deepEqual({
    propertyId: job.data().propertyId,
    clientId: job.data().clientId,
    clientPrice: job.data().clientPrice,
    cleanerPayout: job.data().cleanerPayout,
    notes: job.data().notes,
    guestName: job.data().guestName,
    dataProvenance: job.data().dataProvenance,
  }, {
    propertyId: "property",
    clientId: "client",
    clientPrice: 350,
    cleanerPayout: 200,
    notes: "Keep this note",
    guestName: "Existing guest",
    dataProvenance: "REAL",
  });

  const ordered = await admin.collection(`${root}/jobs`).orderBy("scheduledDate").get();
  const orderedIds = ordered.docs.map((document) => document.id);
  assert.ok(orderedIds.indexOf("second-job") < orderedIds.indexOf("job"));
  assert.equal(ordered.docs.find((document) => document.id === "job").data().scheduledDate, "2026-10-05");
  const { buildManagerReminder, managerReminderTypes } = await import("../functions/src/managerReminders.js");
  const reminder = buildManagerReminder({
    type: managerReminderTypes.TODAY_07,
    jobs: [job.data()],
    now: new Date("2026-10-05T12:00:00.000Z"),
    timeZone: "UTC",
  });
  assert.equal(reminder.jobCount, 1);
});

test("OFFERED and ASSIGNED rescheduling preserves Offers and Assignments", async () => {
  for (const status of ["OFFERED", "ASSIGNED"]) {
    const jobId = `job-${status.toLowerCase()}`;
    const jobReference = await seedRescheduleJob({ jobId, status });
    const offerReference = jobReference.collection("offers").doc("offer");
    const assignmentReference = jobReference.collection("assignments").doc("assignment");
    await offerReference.set({ status: "INTERESTED", offeredCompensation: 125 });
    await assignmentReference.set({ cleanerId: "cleaner-a", isActive: true, executionStatus: "ASSIGNED" });

    await rescheduleJob.run(request("manager", {
      jobId, scheduledDate: "2026-10-03", scheduledStart: "",
    }));

    assert.deepEqual((await offerReference.get()).data(), { status: "INTERESTED", offeredCompensation: 125 });
    assert.deepEqual((await assignmentReference.get()).data(), {
      cleanerId: "cleaner-a", isActive: true, executionStatus: "ASSIGNED",
    });
    assert.equal((await jobReference.get()).data().scheduledStart, undefined);
    assert.equal((await jobReference.collection("scheduleHistory").doc("1").get()).data().newScheduledStart, null);
  }
});

test("reschedule rejects archived, in-progress and completed Jobs without mutation", async () => {
  for (const [jobId, options] of [
    ["job-archived", { status: "ASSIGNED", archivedAt: Timestamp.now() }],
    ["job-in-progress", { status: "IN_PROGRESS" }],
    ["job-completed", { status: "COMPLETED" }],
  ]) {
    const jobReference = await seedRescheduleJob({ ...options, jobId });
    const before = (await jobReference.get()).data();
    await assert.rejects(rescheduleJob.run(request("manager", {
      jobId, scheduledDate: "2026-10-04", scheduledStart: "11:00",
    })), { code: "failed-precondition" });
    assert.deepEqual((await jobReference.get()).data(), before);
    assert.equal((await jobReference.collection("scheduleHistory").get()).size, 0);
  }
});

test("invalid schedule inputs, non-managers, and Jobs with started checklist work are rejected safely", async () => {
  const jobReference = await seedRescheduleJob();
  for (const uid of ["cleaner", "other-manager", "inactive", null]) {
    await assert.rejects(rescheduleJob.run(request(uid, {
      jobId: "job", scheduledDate: "2026-10-02", scheduledStart: "10:00",
    })), uid === null ? { code: "unauthenticated" } : { code: "permission-denied" });
  }
  for (const [scheduledDate, scheduledStart] of [
    ["2026-02-30", "10:00"], ["10/02/2026", "10:00"], ["2026-10-02", "24:00"], ["2026-10-02", "09:60"],
  ]) {
    await assert.rejects(rescheduleJob.run(request("manager", {
      jobId: "job", scheduledDate, scheduledStart,
    })), { code: "invalid-argument" });
  }
  const runReference = jobReference.collection("checklistRuns").doc("initial");
  const before = (await jobReference.get()).data();
  for (const [status, startedPath] of [
    ["READY_FOR_REVIEW", null],
    ["DRAFT", "drafts/current"],
    ["DRAFT", "evidenceState/current"],
  ]) {
    const run = { status, jobSnapshot: { scheduledDate: "2026-10-01", scheduledStart: "10:00" } };
    await runReference.set(run);
    const started = startedPath && admin.doc(`${runReference.path}/${startedPath}`);
    if (started) await started.set({ revision: 1 });
    await assert.rejects(rescheduleJob.run(request("manager", {
      jobId: "job", scheduledDate: "2026-10-02", scheduledStart: "10:00",
    })), (error) => error.code === "failed-precondition" && error.details.reason === "checklist-run-exists");
    assert.deepEqual((await jobReference.get()).data(), before);
    assert.deepEqual((await runReference.get()).data(), run);
    assert.equal((await jobReference.collection("scheduleHistory").get()).size, 0);
    if (started) await started.delete();
  }
});

test("a blank checklist follows the new date and its issued link becomes stale", async () => {
  const jobReference = await seedRescheduleJob({ status: "ASSIGNED" });
  const runReference = jobReference.collection("checklistRuns").doc("initial");
  const run = {
    status: "DRAFT", createdByUid: "manager",
    jobSnapshot: { scheduledDate: "2026-10-01", scheduledStart: "10:00", serviceType: "STANDARD" },
  };
  await runReference.set(run);
  const capability = {
    status: "ACTIVE", cleanerId: "cleaner-a", contextRevision: 0, expiresAt: Timestamp.fromMillis(Date.now() + 60_000),
  };
  assert.equal(checklistCapabilityState(capability, (await jobReference.get()).data(), run), "ACTIVE");

  await rescheduleJob.run(request("manager", { jobId: "job", scheduledDate: "2026-10-02", scheduledStart: "12:00" }));
  const movedRun = (await runReference.get()).data();
  assert.deepEqual(movedRun, {
    ...run, jobSnapshot: { scheduledDate: "2026-10-02", scheduledStart: "12:00", serviceType: "STANDARD" },
  });
  const job = (await jobReference.get()).data();
  assert.equal(job.scheduledDate, "2026-10-02");
  assert.equal(checklistCapabilityState(capability, job, movedRun), "STALE");
  assert.equal((await jobReference.collection("scheduleHistory").get()).size, 1);

  await rescheduleJob.run(request("manager", { jobId: "job", scheduledDate: "2026-10-03", scheduledStart: "" }));
  assert.equal((await runReference.get()).data().jobSnapshot.scheduledStart, null);
});

test("repeated request is idempotent and a history conflict leaves the Job unchanged", async () => {
  const jobReference = await seedRescheduleJob();
  const payload = { jobId: "job", scheduledDate: "2026-10-02", scheduledStart: "10:00" };
  const first = await rescheduleJob.run(request("manager", payload));
  const retry = await rescheduleJob.run(request("manager", payload));
  assert.equal(first.changed, true);
  assert.equal(retry.changed, false);
  assert.equal((await jobReference.collection("scheduleHistory").get()).size, 1);

  const conflictJobId = "history-collision-job";
  const conflictJob = await seedRescheduleJob({ jobId: conflictJobId });
  const collision = conflictJob.collection("scheduleHistory").doc("1");
  await collision.set({ scheduleRevision: 1, fixture: true });
  const before = (await conflictJob.get()).data();
  await assert.rejects(rescheduleJob.run(request("manager", { ...payload, jobId: conflictJobId })), { code: "failed-precondition" });
  assert.deepEqual((await conflictJob.get()).data(), before);
  assert.deepEqual((await collision.get()).data(), { scheduleRevision: 1, fixture: true });
});

test("concurrent identical reschedule requests produce one schedule revision and one history record", async () => {
  const jobReference = await seedRescheduleJob();
  const payload = { jobId: "job", scheduledDate: "2026-10-02", scheduledStart: "10:00" };
  const results = await Promise.all([
    rescheduleJob.run(request("manager", payload)),
    rescheduleJob.run(request("manager", payload)),
  ]);
  assert.equal(results.filter((result) => result.changed).length, 1);
  assert.equal((await jobReference.get()).data().scheduleRevision, 1);
  assert.equal((await jobReference.collection("scheduleHistory").get()).size, 1);
});

test("malformed revision state fails closed without changing the Job or writing history", async () => {
  for (const [jobId, revisions] of [
    ["job-negative-schedule-revision", { scheduleRevision: -1 }],
    ["job-malformed-context-revision", { checklistContextRevision: "not-a-number" }],
  ]) {
    const jobReference = await seedRescheduleJob({ jobId, revisions });
    const before = (await jobReference.get()).data();
    await assert.rejects(rescheduleJob.run(request("manager", {
      jobId, scheduledDate: "2026-10-02", scheduledStart: "10:00",
    })), { code: "failed-precondition" });
    assert.deepEqual((await jobReference.get()).data(), before);
    assert.equal((await jobReference.collection("scheduleHistory").get()).size, 0);
  }
});

test("membership is own-get only; neither manager nor outsider can self-escalate or list members", async () => {
  for (const uid of ["manager", "outsider"]) {
    const db = account(uid).firestore();
    await assertSucceeds(db.doc(`${root}/members/${uid}`).get());
    await assertFails(db.collection(`${root}/members`).get());
    await assertFails(db.doc(`${root}/members/cleaner`).get());
    await assertFails(db.doc(`${root}/members/${uid}`).set({ role: "MANAGER", active: true }));
    await assertFails(db.doc(`${root}/members/${uid}`).delete());
    const batch = db.batch();
    batch.set(db.doc(`${root}/members/${uid}`), { role: "MANAGER", active: true });
    batch.set(db.doc(`${root}/jobs/escalated`), { organizationId: org });
    await assertFails(batch.commit());
  }
});

function managerPageLoadEvent(uid = "manager") {
  return {
    page: "dashboard",
    durationMs: 120,
    dataDurationMs: 100,
    result: "success",
    uid,
    sessionId: "session-identifier-1",
    deviceId: "device-identifier-1",
    deviceClass: "mobile",
    browser: "safari",
    platform: "ios",
    standalone: true,
    connection: { effectiveType: "4g", rtt: 75, downlink: 10, saveData: false },
    viewport: { width: 390, height: 844 },
    appVersion: "v0.9.3",
    createdAt: serverTimestamp(),
  };
}

function managerOperationEvent(overrides = {}) {
  return {
    page: "job-detail",
    operation: "offers",
    phase: "initial",
    result: "success",
    uid: "manager",
    pageVisitId: "123e4567-e89b-42d3-a456-426614174000",
    startedAtMs: Date.UTC(2026, 8, 29, 10),
    durationMs: 120,
    sessionId: "session-identifier-1",
    deviceId: "device-identifier-1",
    deviceClass: "mobile",
    browser: "safari",
    platform: "ios",
    standalone: true,
    viewport: { width: 390, height: 844 },
    appVersion: "v0.9.3",
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

test("manager page-load telemetry is readable by active managers and remains append-only", async () => {
  const managerDb = account("manager").firestore();
  const event = managerDb.doc(`${root}/managerPageLoadEvents/event-1`);
  await assertSucceeds(event.set(managerPageLoadEvent()));
  await assertSucceeds(event.get());
  await assertSucceeds(managerDb.collection(`${root}/managerPageLoadEvents`).get());
  await assertFails(event.update({ durationMs: 1 }));
  await assertFails(event.delete());
  await assertFails(managerDb.doc(`${root}/managerPageLoadEvents/spoofed`).set(managerPageLoadEvent("outsider")));
  await assertFails(account("outsider").firestore()
    .doc(`${root}/managerPageLoadEvents/outsider-event`).set(managerPageLoadEvent("outsider")));

  const deniedReaders = [
    account("outsider").firestore(),
    environment.unauthenticatedContext().firestore(),
    account("anonymous-member", true).firestore(),
    account("other-manager").firestore(),
    account("inactive").firestore(),
    account("cleaner").firestore(),
  ];
  for (const db of deniedReaders) {
    await assertFails(db.doc(`${root}/managerPageLoadEvents/event-1`).get());
    await assertFails(db.collection(`${root}/managerPageLoadEvents`).get());
  }
});

test("manager operation diagnostics are append-only and readable only to active managers", async () => {
  const managerDb = account("manager").firestore();
  const event = managerDb.doc(`${root}/managerOperationEvents/event-1`);
  await assertSucceeds(event.set(managerOperationEvent({
    operation: "checklist-run",
    phase: "refresh",
    result: "error",
    connection: { effectiveType: "4g", rtt: 75, downlink: 10, saveData: false },
  })));
  await assertSucceeds(event.get());
  await assertSucceeds(managerDb.collection(`${root}/managerOperationEvents`).get());
  await assertFails(event.update({ durationMs: 1 }));
  await assertFails(event.delete());

  for (const [label, context] of [
    ["outsider", account("outsider")],
    ["signed-out", environment.unauthenticatedContext()],
    ["anonymous-member", account("anonymous-member", true)],
    ["other-organization manager", account("other-manager")],
    ["inactive manager", account("inactive")],
    ["cleaner", account("cleaner")],
  ]) {
    const db = context.firestore();
    await assertFails(db.doc(`${root}/managerOperationEvents/${label}`).set(managerOperationEvent()));
    await assertFails(db.doc(`${root}/managerOperationEvents/event-1`).get());
    await assertFails(db.collection(`${root}/managerOperationEvents`).get());
  }
  await assertFails(managerDb.doc("organizations/other/managerOperationEvents/wrong-org")
    .set(managerOperationEvent()));
});

test("manager operation event payload rejects spoofing, malformed fields, and customer content", async () => {
  const managerDb = account("manager").firestore();
  const invalidEvents = [
    { page: "jobs" },
    { operation: "payments" },
    { phase: "retry" },
    { result: "timeout" },
    { uid: "outsider" },
    { pageVisitId: "job-1" },
    { pageVisitId: "x".repeat(65) },
    { startedAtMs: "2026-09-29" },
    { startedAtMs: 4102444800001 },
    { durationMs: -1 },
    { durationMs: 600001 },
    { durationMs: "120" },
    { sessionId: "s".repeat(129) },
    { deviceId: "d".repeat(129) },
    { deviceClass: "tablet" },
    { browser: "unknown-browser" },
    { platform: "unknown-platform" },
    { standalone: "true" },
    { viewport: { width: 10001, height: 844 } },
    { connection: { effectiveType: "x".repeat(17) } },
    { appVersion: "v".repeat(51) },
    { appVersion: "raw error text" },
    { createdAt: new Date("2026-09-29T00:00:00Z") },
    { jobId: "job-1" },
    { content: "private checklist content" },
    { rawError: "private error detail" },
  ];
  for (const [index, changes] of invalidEvents.entries()) {
    await assertFails(managerDb.doc(`${root}/managerOperationEvents/invalid-${index}`)
      .set(managerOperationEvent(changes)));
  }
  const { pageVisitId: _omitted, ...missingPageVisitId } = managerOperationEvent();
  await assertFails(managerDb.doc(`${root}/managerOperationEvents/missing-field`).set(missingPageVisitId));
});

test("server metadata, unknown subcollections and future checklist namespaces are default denied", async () => {
  const db = account("manager").firestore();
  for (const path of [
    "managerPushDevices/forged", `${root}/managerReminderDeliveries/forged`,
    `${root}/managerNotificationEvents/forged`, `${root}/publicOfferTokens/token`,
    `${root}/checklistRuns/run`, `${root}/checklistSettings/default`,
    `${root}/properties/property/checklistSettings/default`,
    `${root}/jobs/job/checklistRuns/run`, `${root}/jobs/job/checklistRuns/run/photos/photo`,
    `${root}/jobs/job/checklistRuns/run/checklistCapabilities/active`,
    `${root}/jobs/job/checklistRuns/run/drafts/current`,
    `${root}/jobs/job/checklistRuns/run/draftMutations/mutation-identifier-1`,
    `${root}/jobs/job/managerNotificationDeliveries/forged`,
    `${root}/jobs/job/checklistRuns/run/deliveries/delivery`, `${root}/jobs/job/unknown/record`,
  ]) {
    await assertFails(db.doc(path).get());
    await assertFails(db.doc(path).set({ active: true }));
  }
  await assertFails(account("manager").storage()
    .ref(`${root}/jobs/job/checklistRuns/run/photos/photo`)
    .put(new Uint8Array([1]), { contentType: "image/jpeg" }));
});

test("operational manager notification delivery claims are server-only for every browser identity", async () => {
  const deliveryPath = `${root}/jobs/job/managerNotificationDeliveries/synthetic-interest-event`;
  await admin.doc(deliveryPath).set({ status: "PENDING", eventType: "CLEANER_INTEREST" });
  for (const context of [
    account("manager"), account("cleaner"), account("inactive"), account("other-manager"),
    account("anonymous-member", true), environment.unauthenticatedContext(),
  ]) {
    const db = context.firestore();
    const reference = db.doc(deliveryPath);
    await assertFails(reference.get());
    await assertFails(reference.parent.get());
    await assertFails(reference.parent.doc("forged-event").set({ status: "PENDING" }));
    await assertFails(reference.update({ status: "FCM_ACCEPTED" }));
    await assertFails(reference.delete());
  }
  assert.deepEqual((await admin.doc(deliveryPath).get()).data(), {
    status: "PENDING", eventType: "CLEANER_INTEREST",
  });
});

test("payout proof size/type/path limits survive; current authorized upload/read still works", async () => {
  const storage = account("manager").storage();
  const proof = storage.ref(proofPath);
  await assertSucceeds(proof.put(new Uint8Array([4, 5]), { contentType: "image/png" }));
  await assertSucceeds(proof.getMetadata());
  await assertFails(proof.put(new Uint8Array([1]), { contentType: "text/plain" }));
  await assertFails(proof.put(new Uint8Array(10 * 1024 * 1024 + 1), { contentType: "image/jpeg" }));
  await assertFails(storage.ref(`${proofPath}-unexpected`).put(new Uint8Array([1]), { contentType: "image/jpeg" }));
});

test("revocation or removal denies subsequent reads/writes, enrollment and recipient selection", async () => {
  const client = account("manager");
  await assertSucceeds(client.firestore().doc(`${root}/jobs/job`).get());
  const data = { deviceId: "local-device-0001", token: "x".repeat(64) };
  assert.deepEqual(await registerManagerPushDevice.run(request("manager", data)), { registered: true, registrationRevision: 1 });
  const devices = await admin.collection("managerPushDevices").get();
  assert.equal(devices.docs[0].data().organizationId, org);
  assert.equal((await authorizedManagerDevices(admin, org, devices.docs)).length, 1);
  await admin.doc(`${root}/members/manager`).update({ active: false });
  await assertFails(client.firestore().doc(`${root}/jobs/job`).get({ source: "server" }));
  await assertFails(client.firestore().doc(`${root}/jobs/job`).update({ modified: true }));
  await assertFails(client.storage().ref(proofPath).getMetadata());
  await assertFails(client.storage().ref(proofPath).put(new Uint8Array([1]), { contentType: "image/jpeg" }));
  await assert.rejects(registerManagerPushDevice.run(request("manager", data)), { code: "permission-denied" });
  assert.equal((await authorizedManagerDevices(admin, org, devices.docs)).length, 0);
  await admin.doc(`${root}/members/manager`).delete();
  await assertFails(client.firestore().doc(`${root}/jobs/job`).get({ source: "server" }));
});

test("actual manager callables reject unauthorized/anonymous callers before enrollment or feedback", async () => {
  for (const [uid, anonymous, code] of [
    ["outsider", false, "permission-denied"], ["other-manager", false, "permission-denied"],
    ["inactive", false, "permission-denied"], ["cleaner", false, "permission-denied"],
    ["anonymous-member", true, "unauthenticated"], [null, false, "unauthenticated"],
  ]) {
    const input = request(uid, { organizationId: "other", deviceId: "local-device-0001", token: "x".repeat(64) }, anonymous);
    await assert.rejects(registerManagerPushDevice.run(input), { code });
    await assert.rejects(deactivateManagerPushDevice.run(request(uid, { deviceId: "local-device-0001", token: "x".repeat(64), registrationRevision: 1 }, anonymous)), { code });
    await assert.rejects(submitFeedback.run(input), { code });
  }
  assert.equal((await admin.collection("managerPushDevices").get()).size, 0);
  // An approved manager reaches payload validation, without contacting GitHub.
  await assert.rejects(submitFeedback.run(request("manager")), { code: "invalid-argument" });
});

test("versioned enrollment and exact sign-out cleanup reject stale or foreign state without extra writes", async () => {
  const data = { deviceId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", token: "synthetic-registration-token-1234567890" };
  const register = (input = data, uid = "manager") => registerManagerPushDevice.run(request(uid, input));
  const deactivate = (changes = {}, uid = "manager") => deactivateManagerPushDevice.run(request(uid, { ...data, registrationRevision: 2, ...changes }));
  assert.deepEqual(await register(), { registered: true, registrationRevision: 1 });
  assert.deepEqual(await register(), { registered: true, registrationRevision: 2 });
  const id = createHash("sha256").update(`manager:${data.deviceId}`).digest("hex");
  const ref = admin.doc(`managerPushDevices/${id}`);
  const before = (await ref.get()).data();
  for (const changes of [{ registrationRevision: 1 }, { token: `${data.token}-other` }, { deviceId: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee" }]) {
    assert.deepEqual(await deactivate(changes), { deactivated: false });
    assert.deepEqual((await ref.get()).data(), before);
  }
  await admin.doc(`${root}/members/second-manager`).set({ active: true, role: "MANAGER" });
  assert.deepEqual(await deactivate({}, "second-manager"), { deactivated: false });
  assert.deepEqual((await ref.get()).data(), before);
  for (const changes of [{ userId: "second-manager" }, { organizationId: "other" }]) {
    await assert.rejects(register({ ...data, ...changes }), { code: "invalid-argument" });
    await assert.rejects(deactivate(changes), { code: "invalid-argument" });
  }
  for (const changes of [{ userId: "second-manager" }, { organizationId: "other" }]) {
    await ref.set({ ...before, ...changes });
    await assert.rejects(register(), { code: "permission-denied" });
    await assert.rejects(deactivate(), { code: "permission-denied" });
    assert.deepEqual((await ref.get()).data(), { ...before, ...changes });
  }
  await ref.set(before);
  assert.deepEqual(await deactivate(), { deactivated: true });
  assert.equal((await ref.get()).data().deactivationReason, "SIGNED_OUT");
  assert.deepEqual(await register(), { registered: true, registrationRevision: 3 });
  await ref.update({ active: false, invalidatedAt: FieldValue.serverTimestamp() });
  await assert.rejects(register(), (error) => error.code === "failed-precondition" && error.details?.reason === "fcm-token-invalidated");
  assert.deepEqual(await register({ ...data, token: `${data.token}-rotated` }), { registered: true, registrationRevision: 4 });
  assert.equal((await admin.collection("managerPushDevices").get()).size, 1);
  assert.equal((await admin.collection(`${root}/currentDeviceNotificationTests`).get()).size, 0);
  assert.equal((await admin.collection(`${root}/developerNotificationTests`).get()).size, 0);
  await admin.doc(`${root}/members/manager`).update({ active: false });
  const revokedBefore = (await ref.get()).data();
  await assert.rejects(deactivate({ registrationRevision: 4, token: `${data.token}-rotated` }), { code: "permission-denied" });
  assert.deepEqual((await ref.get()).data(), revokedBefore);
});

test("diagnostics admit an unordered global cap can omit the newest organization event", async () => {
  const previousDeveloperUids = process.env.DEV_CENTER_DEVELOPER_UIDS;
  process.env.DEV_CENTER_DEVELOPER_UIDS = "manager";
  try {
    const batch = admin.batch();
    for (let index = 0; index < 101; index++) {
      batch.set(admin.doc(`organizations/aaa-foreign/jobs/old-${String(index).padStart(3, "0")}/managerNotificationDeliveries/event`), {
        eventType: "CLEANER_INTERESTED", deliveryStatus: "FAILED", createdAt: Timestamp.fromMillis(1),
      });
    }
    batch.set(admin.doc(`${root}/jobs/newest/managerNotificationDeliveries/event`), {
      eventType: "CLEANER_INTERESTED", deliveryStatus: "SENDING", createdAt: Timestamp.fromMillis(2_000_000),
    });
    batch.set(admin.doc(`${root}/currentDeviceNotificationTests/synthetic-audit`), {
      status: "UNKNOWN", providerAccepted: null, testType: "CURRENT_DEVICE", attemptedAt: Timestamp.fromMillis(1),
      token: "synthetic-private-token-must-not-project",
    });
    await batch.commit();
    const result = await getManagerNotificationDiagnostics.run(request("manager"));
    assert.equal(result.reviewDeliveries.length, 0);
    assert.deepEqual(result.readMetadata.reviewDeliveries, {
      readCap: 100, readCount: 100, returnedCount: 0, capReached: true, ordering: "unordered-global-sample",
      completeness: "unknown", recentHistoryComplete: false,
    });
    assert.equal(result.currentDeviceTests[0].status, "UNKNOWN");
    assert.equal(result.currentDeviceTests[0].providerAccepted, null);
    assert.equal(result.currentDeviceTests[0].testType, "CURRENT_DEVICE");
    assert.ok(!JSON.stringify(result).includes("synthetic-private-token-must-not-project"));
  } finally {
    if (previousDeveloperUids === undefined) delete process.env.DEV_CENTER_DEVELOPER_UIDS;
    else process.env.DEV_CENTER_DEVELOPER_UIDS = previousDeveloperUids;
  }
});

test("manager notification health is owner-scoped and developer test push rejects ordinary managers", async () => {
  const health = {
    deviceId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    notificationPermission: "denied",
    serviceWorker: "ready",
    fcmRegistration: "unknown",
    platform: "ios",
    browserClass: "safari",
    standalone: true,
    appVersion: "v0.9.3",
  };
  assert.deepEqual(await reportManagerNotificationHealth.run(request("manager", health)), { recorded: true });
  const stored = await admin.collection(`${root}/managerNotificationDeviceHealth`).get();
  assert.equal(stored.size, 1);
  assert.equal(stored.docs[0].data().userId, "manager");
  assert.equal(stored.docs[0].data().notificationPermission, "denied");
  assert.equal("token" in stored.docs[0].data(), false);
  assert.equal("deviceId" in stored.docs[0].data(), false);

  for (const uid of ["cleaner", "inactive", "other-manager", null]) {
    await assert.rejects(reportManagerNotificationHealth.run(request(uid, health)), {
      code: uid ? "permission-denied" : "unauthenticated",
    });
  }
  await assert.rejects(reportManagerNotificationHealth.run(request("manager", { ...health, token: "x" })), {
    code: "invalid-argument",
  });
  await assert.rejects(sendDeveloperTestNotification.run(request("manager", {
    targetRegistrationId: "a".repeat(64), confirm: true,
  })), { code: "permission-denied" });
  const previousDeveloperUids = process.env.DEV_CENTER_DEVELOPER_UIDS;
  process.env.DEV_CENTER_DEVELOPER_UIDS = "manager";
  try {
    await assert.rejects(sendDeveloperTestNotification.run(request("manager", {
      targetRegistrationId: "a".repeat(64), confirm: true, title: "arbitrary message",
    })), { code: "invalid-argument" });
    await assert.rejects(sendDeveloperTestNotification.run(request("cleaner", {
      targetRegistrationId: "a".repeat(64), confirm: true,
    })), { code: "permission-denied" });
  } finally {
    if (previousDeveloperUids === undefined) delete process.env.DEV_CENTER_DEVELOPER_UIDS;
    else process.env.DEV_CENTER_DEVELOPER_UIDS = previousDeveloperUids;
  }
  assert.equal((await admin.collection(`${root}/developerNotificationTests`).get()).size, 0);
});

const currentDeviceUuid = "11111111-2222-4333-8444-555555555555";

function currentDeviceRegistrationId(uid = "manager") {
  return createHash("sha256").update(`${uid}:${currentDeviceUuid}`).digest("hex");
}

async function seedCurrentDeviceRegistration(uid = "manager", overrides = {}) {
  const reference = admin.doc(`managerPushDevices/${currentDeviceRegistrationId(uid)}`);
  await reference.set({
    organizationId: org, userId: uid, active: true,
    token: `synthetic-${uid}-push-token-${"x".repeat(40)}`, ...overrides,
  });
  return reference;
}

test("ordinary active manager tests only the exact UID/UUID registration and server-owned audit stays browser denied", async () => {
  await registerManagerPushDevice.run(request("manager", {
    deviceId: currentDeviceUuid, token: `synthetic-manager-push-token-${"x".repeat(40)}`, language: "pt",
  }));
  const other = await seedCurrentDeviceRegistration("other-manager");
  const otherBefore = (await other.get()).data();
  const registration = await admin.doc(`managerPushDevices/${currentDeviceRegistrationId()}`).get();
  const messages = [];
  const result = await dispatchCurrentDeviceTest({
    database: functionDatabase, organizationId: org,
    request: request("manager", { deviceId: currentDeviceUuid, confirm: true }),
    sendFcm: async (message) => { messages.push(message); return "synthetic-message-id"; },
  });
  assert.equal(result.status, "FCM_ACCEPTED");
  assert.equal(result.providerAccepted, true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].token, registration.data().token);
  assert.equal(messages[0].notification.title, "CleanFlow Test");
  assert.equal(messages[0].webpush.notification.body, "Notifications are working on this device.");
  assert.deepEqual((await other.get()).data(), otherBefore);

  const audits = await admin.collection(`${root}/currentDeviceNotificationTests`).get();
  assert.equal(audits.size, 1);
  const audit = audits.docs[0];
  assert.equal(audit.data().userId, "manager");
  assert.equal(audit.data().registrationId, currentDeviceRegistrationId());
  assert.equal(audit.data().status, "FCM_ACCEPTED");
  assert.equal("token" in audit.data(), false);
  assert.equal("deviceId" in audit.data(), false);
  for (const path of [
    registration.ref.path, audit.ref.path,
    `${root}/currentDeviceNotificationTestCooldowns/manager`,
  ]) {
    const browserReference = account("manager").firestore().doc(path);
    await assertFails(browserReference.get());
    await assertFails(browserReference.set({ forged: true }));
    await assertFails(browserReference.update({ forged: true }));
    await assertFails(browserReference.delete());
  }
});

test("current-device callable rejects unauthorized callers, arbitrary target/token/message fields and malformed local UUID", async () => {
  const input = { deviceId: currentDeviceUuid, confirm: true };
  for (const [uid, anonymous, code] of [
    [null, false, "unauthenticated"], ["anonymous-member", true, "unauthenticated"],
    ["inactive", false, "permission-denied"], ["cleaner", false, "permission-denied"],
    ["other-manager", false, "permission-denied"], ["outsider", false, "permission-denied"],
  ]) {
    await assert.rejects(sendCurrentManagerTestNotification.run(request(uid, input, anonymous)), { code });
  }
  for (const extra of [
    { targetRegistrationId: currentDeviceRegistrationId("other-manager") },
    { userId: "other-manager" }, { organizationId: "other" },
    { token: "synthetic-token" }, { title: "arbitrary message" }, { body: "arbitrary body" },
    { link: "/jobs/synthetic" },
  ]) {
    await assert.rejects(sendCurrentManagerTestNotification.run(request("manager", { ...input, ...extra })),
      { code: "invalid-argument" });
  }
  await assert.rejects(sendCurrentManagerTestNotification.run(request("manager", {
    ...input, deviceId: "../managerPushDevices/another-target",
  })), { code: "invalid-argument" });
  await assert.rejects(sendCurrentManagerTestNotification.run(request("manager", {
    ...input, confirm: false,
  })), { code: "invalid-argument" });
  assert.equal((await admin.collection(`${root}/currentDeviceNotificationTests`).get()).size, 0);
});

test("current-device server refuses forged ownership, inactive registration and membership removed after enrollment", async () => {
  let sends = 0;
  const invoke = () => dispatchCurrentDeviceTest({
    database: functionDatabase, organizationId: org,
    request: request("manager", { deviceId: currentDeviceUuid, confirm: true }),
    sendFcm: async () => { sends += 1; return "synthetic-message-id"; },
  });
  await assert.rejects(invoke(), { code: "failed-precondition" });
  for (const forged of [{ userId: "other-manager" }, { organizationId: "other" }]) {
    await seedCurrentDeviceRegistration("manager", forged);
    await assert.rejects(invoke(), { code: "permission-denied" });
  }
  await seedCurrentDeviceRegistration("manager", { active: false });
  await assert.rejects(invoke(), { code: "failed-precondition" });
  await seedCurrentDeviceRegistration();
  await admin.doc(`${root}/members/manager`).delete();
  await assert.rejects(invoke(), { code: "permission-denied" });
  assert.equal(sends, 0);
  assert.equal((await admin.collection(`${root}/currentDeviceNotificationTests`).get()).size, 0);
});

test("current-device transaction prevents concurrent duplicate sends and unknown provider outcome retains cooldown", async () => {
  await seedCurrentDeviceRegistration();
  let sends = 0;
  const invoke = () => dispatchCurrentDeviceTest({
    database: functionDatabase, organizationId: org,
    request: request("manager", { deviceId: currentDeviceUuid, confirm: true }),
    sendFcm: async () => {
      sends += 1;
      throw Object.assign(new Error("Synthetic provider uncertainty"), { code: "messaging/server-unavailable" });
    },
  });
  const results = await Promise.allSettled([invoke(), invoke()]);
  const fulfilled = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");
  assert.equal(fulfilled.length, 1);
  assert.equal(fulfilled[0].value.status, "UNKNOWN");
  assert.equal(fulfilled[0].value.providerAccepted, null);
  assert.equal(fulfilled[0].value.recoveryAllowed, false);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "resource-exhausted");
  assert.equal(sends, 1);
  await seedCurrentDeviceRegistration("manager", { token: `synthetic-new-token-${"y".repeat(40)}` });
  await assert.rejects(invoke(), { code: "resource-exhausted" });
  assert.equal(sends, 1);
  const audits = await admin.collection(`${root}/currentDeviceNotificationTests`).get();
  assert.equal(audits.size, 1);
  assert.equal(audits.docs[0].data().status, "UNKNOWN");
});

test("cleaner picker's bounded day and property queries are restricted to active managers of the organization", async () => {
  const date = "2026-11-13";
  const propertyId = "fixture-property";
  const fixtures = admin.batch();
  for (let index = 0; index <= cleanerSelectionHistoryLimit; index += 1) {
    fixtures.set(admin.doc(`${root}/jobs/history-${index}`), {
      schemaVersion: 2, propertyId, operationalStatus: "COMPLETED",
      completedAt: Timestamp.fromMillis(1700000000000 + index), assignedCleanerIds: ["cleaner-a"],
    });
  }
  for (let index = 0; index <= cleanerSelectionScheduleLimit; index += 1) {
    fixtures.set(admin.doc(`${root}/jobs/same-day-${index}`), {
      schemaVersion: 2, scheduledDate: date, operationalStatus: "ASSIGNED", assignedCleanerIds: ["cleaner-b"],
    });
  }
  fixtures.set(admin.doc(`${root}/jobs/history-elsewhere`), {
    propertyId: "other-fixture", operationalStatus: "COMPLETED",
    completedAt: Timestamp.fromMillis(1800000000000), assignedCleanerId: "cleaner-a",
  });
  fixtures.set(admin.doc(`${root}/jobs/other-date`), { scheduledDate: "2026-11-14", operationalStatus: "ASSIGNED" });
  await fixtures.commit();

  const queries = (ctx) => {
    const jobs = ctx.firestore().collection(`${root}/jobs`);
    return [
      jobs.where("scheduledDate", "==", date).where("operationalStatus", "in", committedCleanerStatuses).limit(cleanerSelectionScheduleLimit + 1),
      jobs.where("propertyId", "==", propertyId).where("operationalStatus", "==", "COMPLETED").orderBy("completedAt", "desc").limit(cleanerSelectionHistoryLimit + 1),
    ];
  };
  const [schedule, history] = await Promise.all(queries(account("manager")).map((query) => assertSucceeds(query.get())));
  assert.equal(schedule.size, cleanerSelectionScheduleLimit + 1);
  assert.equal(history.size, cleanerSelectionHistoryLimit + 1);
  assert.ok(schedule.docs.every((doc) => doc.data().scheduledDate === date));
  assert.ok(history.docs.every((doc) => doc.data().propertyId === propertyId));
  for (const outsider of [account("cleaner"), account("other-manager"), account("inactive"),
    account("anonymous-member", true), environment.unauthenticatedContext()]) {
    await Promise.all(queries(outsider).map((query) => assertFails(query.get())));
  }
});

async function seedChecklistJob({ checklistSettings, serviceType } = {}) {
  await admin.doc(`${root}/properties/property`).set({
    organizationId: org,
    name: "Fixture Property",
    ...(checklistSettings ? { checklistSettings } : {}),
  });
  await admin.doc(`${root}/jobs/job`).set({
    organizationId: org,
    propertyId: "property",
    propertyName: "Fixture Property",
    ...(serviceType ? { serviceType } : {}),
  });
}

async function seedEligibleChecklistJob({ checklistSettings, multiPhoto = false, serviceType } = {}) {
  await seedChecklistJob({ checklistSettings, serviceType });
  await admin.doc(`${root}/jobs/job`).update({
    schemaVersion: 2,
    operationalStatus: "ASSIGNED",
    assignedCleanerIds: ["cleaner-a"],
    checklistContextRevision: 1,
    clientPrice: 999,
    notes: "manager-only",
    guestName: "private guest",
  });
  await admin.doc(`${root}/jobs/job/assignments/assignment`).set({
    organizationId: org,
    jobId: "job",
    cleanerId: "cleaner-a",
    cleanerNameSnapshot: "Assigned Cleaner Example",
    isActive: true,
    email: "private-cleaner@example.test",
    phone: "private-phone",
    internalNotes: "private assignment details",
  });
  await createChecklistRun.run(request("manager", { jobId: "job" }));
  // Existing tests deliberately exercise immutable historical single-photo contracts.
  // New V2 tests below opt in to the new-Run server policy.
  if (!multiPhoto) await admin.doc(`${root}/jobs/job/checklistRuns/initial`).update({ evidencePolicy: FieldValue.delete() });
}

async function completeChecklistAnswers(jobId = "job") {
  const run = (await admin.doc(`${root}/jobs/${jobId}/checklistRuns/initial`).get()).data();
  const checklistAnswers = Object.fromEntries(run.resolvedDefinition.sections
    .flatMap((section) => section.items.map((item) => [item.id, "DONE"])));
  const inventoryAnswers = Object.fromEntries(run.resolvedDefinition.inventoryItems
    .map((item) => [item.id, "HIGH"]));
  return { checklistAnswers, inventoryAnswers };
}

async function publicChecklistGet(token, extraQuery = {}) {
  const response = { code: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; }, send(data) { this.body = data; return this; } };
  await publicChecklist({ method: "GET", query: { token, ...extraQuery }, get() { return undefined; } }, response);
  return response;
}

async function publicClientReportGet(token, extraQuery = {}) {
  const response = { code: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; }, send(data) { this.body = data; return this; } };
  await publicClientReport({ method: "GET", query: { token, ...extraQuery } }, response);
  return response;
}

async function publicChecklistSave(body) {
  const response = { code: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; }, send(data) { this.body = data; return this; } };
  await publicChecklist({ method: "POST", query: {}, body, get() { return undefined; } }, response);
  return response;
}

async function publicChecklistUpload(token, requirementId, bytes, contentType = "image/jpeg") {
  const response = { code: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; }, send(data) { this.body = data; return this; } };
  await publicChecklist({
    method: "PUT",
    query: { token, organizationId: "injected", jobId: "injected" },
    rawBody: bytes,
    get(header) {
      if (header === "X-CleanFlow-Checklist-Item") return requirementId;
      if (header === "Content-Type") return contentType;
      return undefined;
    },
  }, response);
  return response;
}

async function publicChecklistDiagnostic(diagnostic, token, action = "PHOTO_UPLOAD_DIAGNOSTIC") {
  const response = { code: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.code = code; return this; }, end() { this.ended = true; return this; }, json(data) { this.body = data; return this; } };
  await publicChecklist({
    method: "POST",
    query: {},
    body: { action, diagnostic, token },
    get(header) { return header === "user-agent" ? "Mozilla/5.0 (iPhone) Version/17.0 Mobile Safari/604.1" : undefined; },
  }, response);
  return response;
}

async function saveRequiredChecklistPhoto(token) {
  const result = await publicChecklistUpload(token, "living-belongings", Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  assert.equal(result.code, 200);
  return result;
}

async function prepareReadyClientReportRun({ legacyInventory = true, serviceType } = {}) {
  await seedEligibleChecklistJob({
    serviceType,
    checklistSettings: {
      additionalChecklistItems: [{ id: "client-window-check", sectionId: "living-general", label: "Check windows" }],
      inventoryItems: [{ id: "client-tea", label: "Tea" }],
      cleanerInstructions: "Cleaner-facing instruction.",
    },
  });
  const runRef = admin.doc(`${root}/jobs/job/checklistRuns/initial`);
  if (legacyInventory) {
    await runRef.update({ definitionVersion: 1, "resolvedDefinition.definitionVersion": 1 });
  }
  const cleanerCapability = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await saveRequiredChecklistPhoto(cleanerCapability.token);
  const { checklistAnswers, inventoryAnswers } = await completeChecklistAnswers();
  // Only a guest turnover asks about supplies; without them the phone sends no supply answers at all.
  const supplies = Object.keys(inventoryAnswers).length > 0 && {
    inventoryAnswers: { ...inventoryAnswers, "hand-soap": legacyInventory ? "NEEDS_RESTOCK" : "EMPTY", "client-tea": "LOW" },
    ...(legacyInventory ? {} : { inventoryQuantities: { "hand-soap": 0 } }),
  };
  const saved = await publicChecklistSave({
    token: cleanerCapability.token,
    mutationId: "client-report-draft-0001",
    baseRevision: 0,
    changes: {
      checklistAnswers: { ...checklistAnswers, "bed-remake": "DONE", "client-window-check": "DONE" },
      ...supplies,
      issueNotes: "A lamp bulb needs replacement.",
      generalNotes: "Cleaning notes for the client.",
    },
  });
  assert.equal(saved.code, 200);
  const ready = await publicChecklistSave({
    token: cleanerCapability.token,
    action: "READY_FOR_REVIEW",
    submissionId: "client-report-review-0001",
    baseRevision: 1,
  });
  assert.equal(ready.code, 200);
  await runRef.update({
    "propertySnapshot.accessInstructions": "private access instructions",
    "propertySnapshot.propertyId": "private-property-id",
    "propertyChecklistSettingsSnapshot.keyCodeInfo": "private code",
    "jobSnapshot.managerNotes": "internal manager note",
    "jobSnapshot.clientPrice": 500,
    "jobSnapshot.guestName": "private guest",
  });
  return { cleanerCapability, runRef };
}

test("only an active manager can approve a ready Checklist Run and complete its eligible Job once", async () => {
  await prepareReadyClientReportRun();
  await admin.doc(`${root}/jobs/job`).update({ cleanerPayout: 250 });

  await assert.rejects(
    approveChecklistRun.run(request("cleaner", { jobId: "job" })),
    { code: "permission-denied" },
  );
  assert.equal((await admin.doc(`${root}/jobs/job`).get()).data().operationalStatus, "ASSIGNED");

  const first = await approveChecklistRun.run(request("manager", { jobId: "job" }));
  const completedJob = (await admin.doc(`${root}/jobs/job`).get()).data();
  assert.deepEqual(first, { completed: true, operationalStatus: "COMPLETED" });
  assert.equal(completedJob.operationalStatus, "COMPLETED");
  assert.equal(completedJob.checklistContextRevision, 2);
  assert.equal(completedJob.cleanerPayout, 250);
  assert.ok(completedJob.completedAt);
  assert.equal((await admin.doc(`${root}/jobs/job/checklistRuns/initial`).get()).data().status, "READY_FOR_REVIEW");

  const retry = await approveChecklistRun.run(request("manager", { jobId: "job" }));
  assert.deepEqual(retry, { completed: false, operationalStatus: "COMPLETED" });
  assert.equal((await admin.doc(`${root}/jobs/job`).get()).data().checklistContextRevision, 2);
});

test("active manager creates one default DRAFT Checklist Run and a retry returns it", async () => {
  await seedChecklistJob();

  const [first, retry] = await Promise.all([
    createChecklistRun.run(request("manager", { jobId: "job" })),
    createChecklistRun.run(request("manager", { jobId: "job" })),
  ]);

  assert.equal(first.runId, "initial");
  assert.equal(retry.runId, "initial");
  assert.deepEqual(new Set([first.created, retry.created]), new Set([true, false]));
  const runs = await admin.doc(`${root}/jobs/job`).collection("checklistRuns").get();
  assert.equal(runs.size, 1);
  const run = runs.docs[0].data();
  assert.equal(run.status, "DRAFT");
  assert.deepEqual(run.evidencePolicy, { version: 2, maxPhotos: 60, maxTotalBytes: 120 * 1024 * 1024 });
  assert.equal(run.definitionVersion, 2);
  assert.equal(run.jobSnapshot.serviceType, "STANDARD");
  assert.equal(run.resolvedDefinition.inventoryItems.length, 15);
  assert.equal(run.resolvedDefinition.sections.flatMap((section) => section.items).length, 28);
  assert.equal(run.createdByUid, "manager");
});

test("Checklist Run creation snapshots the service type and Property fields across edits and retries", async () => {
  await seedChecklistJob({
    serviceType: "POST_CONSTRUCTION",
    checklistSettings: {
      additionalChecklistItems: [{
        id: "kitchen-wine-glasses",
        sectionId: "kitchen",
        label: "Inspect wine glasses",
      }],
      inventoryItems: [{ id: "coffee-filters", label: "Coffee filters" }],
      requiredPhotoTypes: [{ id: "balcony", label: "Balcony photo", maximum: 2 }],
      cleanerInstructions: "Check the balcony.",
    },
  });

  const created = await createChecklistRun.run(request("manager", { jobId: "job" }));
  assert.equal(created.run.serviceType, "POST_CONSTRUCTION");
  await assertSucceeds(account("manager").firestore().doc(`${root}/jobs/job`).update({ serviceType: "MOVE_IN_OUT" }));
  await admin.doc(`${root}/properties/property`).update({
    checklistSettings: { cleanerInstructions: "Changed later." },
  });

  const runRef = admin.doc(`${root}/jobs/job/checklistRuns/initial`);
  const run = (await runRef.get()).data();
  assert.equal(run.jobSnapshot.serviceType, "POST_CONSTRUCTION");
  assert.equal(run.resolvedDefinition.sections.some(section => section.id === "service-type-post-construction"), false);
  const retried = await createChecklistRun.run(request("manager", { jobId: "job" }));
  assert.equal(retried.created, false);
  assert.equal(retried.run.serviceType, "POST_CONSTRUCTION");
  assert.deepEqual((await runRef.get()).data(), run);
  assert.equal(run.resolvedDefinition.cleanerInstructions, "Check the balcony.");
  assert.deepEqual(run.resolvedDefinition.requiredPhotoTypes, [
    { id: "balcony", label: "Balcony photo", maximum: 2 },
  ]);
  assert.ok(run.resolvedDefinition.sections
    .find((section) => section.id === "kitchen").items
    .some((item) => item.id === "kitchen-wine-glasses"));
  // Only a guest turnover asks about supplies, including the ones added for the house.
  assert.deepEqual(run.resolvedDefinition.inventoryItems, []);
});

test("Checklist Run creation rejects unauthenticated, non-manager, and wrong-organization callers", async () => {
  await seedChecklistJob();

  for (const [uid, anonymous, code] of [
    [null, false, "unauthenticated"],
    ["anonymous-member", true, "unauthenticated"],
    ["outsider", false, "permission-denied"],
    ["cleaner", false, "permission-denied"],
    ["other-manager", false, "permission-denied"],
  ]) {
    await assert.rejects(createChecklistRun.run(request(uid, { jobId: "job" }, anonymous)), { code });
  }

  assert.equal((await admin.doc(`${root}/jobs/job`).collection("checklistRuns").get()).size, 0);
});

test("Checklist Run creation fails safely for an unknown Job", async () => {
  await assert.rejects(
    createChecklistRun.run(request("manager", { jobId: "missing-job" })),
    { code: "not-found" },
  );
  assert.equal((await admin.doc(`${root}/jobs/missing-job`).get()).exists, false);
});

test("only an active manager can load the safe Checklist Run summary", async () => {
  await seedChecklistJob({
    checklistSettings: {
      cleanerInstructions: "Check the balcony.",
      requiredPhotoTypes: [{ id: "balcony", label: "Balcony", maximum: 2 }],
    },
  });
  await admin.doc(`${root}/properties/property`).update({ accessCode: "private-code" });
  await createChecklistRun.run(request("manager", { jobId: "job" }));

  const response = await getChecklistRun.run(request("manager", { jobId: "job" }));
  assert.equal(response.run.id, "initial");
  assert.equal(response.run.status, "DRAFT");
  assert.equal(response.run.checklistItemCount, 28);
  assert.deepEqual(response.run.requiredPhotoTypes, [{ id: "balcony", label: "Balcony", maximum: 2 }]);
  assert.equal(response.run.requiredPhotoCount, 2);
  assert.equal(response.run.cleanerInstructions, "Check the balcony.");
  assert.equal(Object.hasOwn(response.run, "propertyChecklistSettingsSnapshot"), false);
  assert.equal(JSON.stringify(response.run).includes("private-code"), false);

  for (const [uid, anonymous, code] of [
    [null, false, "unauthenticated"],
    ["outsider", false, "permission-denied"],
    ["cleaner", false, "permission-denied"],
    ["other-manager", false, "permission-denied"],
  ]) {
    await assert.rejects(getChecklistRun.run(request(uid, { jobId: "job" }, anonymous)), { code });
  }
});

test("Checklist capability is manager-only, rotates atomically, and public reads are frozen and side-effect free", async () => {
  await seedEligibleChecklistJob();
  const beforeJob = (await admin.doc(`${root}/jobs/job`).get()).data();
  const beforeRun = (await admin.doc(`${root}/jobs/job/checklistRuns/initial`).get()).data();
  const first = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  const firstPublic = await publicChecklistGet(first.token, { organizationId: "other", jobId: "injected" });
  assert.equal(firstPublic.code, 200);
  assert.equal(firstPublic.headers["Cache-Control"], "no-store, private");
  assert.equal(firstPublic.headers["Referrer-Policy"], "no-referrer");
  assert.equal(firstPublic.body.checklist.propertyName, "Fixture Property");
  assert.equal(firstPublic.body.draft.revision, 0);
  const serialized = JSON.stringify(firstPublic.body.checklist);
  for (const forbidden of ["private guest", "manager-only", "999", "organization", "accessCode", "jobId", "runId", "cleanerId"]) assert.equal(serialized.includes(forbidden), false);
  assert.deepEqual((await admin.doc(`${root}/jobs/job`).get()).data(), beforeJob);
  assert.deepEqual((await admin.doc(`${root}/jobs/job/checklistRuns/initial`).get()).data(), beforeRun);

  const second = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  assert.notEqual(first.token, second.token);
  assert.equal((await publicChecklistGet(first.token)).code, 404);
  assert.equal((await publicChecklistGet(second.token)).code, 200);
  assert.equal((await admin.doc(`${root}/jobs/job/checklistRuns/initial`).collection("checklistCapabilities").get()).size, 1);
  const revoked = await revokeChecklistCapability.run(request("manager", { jobId: "job" }));
  assert.equal(revoked.capability.state, "REVOKED");
  assert.equal((await publicChecklistGet(second.token)).code, 410);
});

test("capability-authorized cleaner drafts validate frozen fields, revisions, and idempotent receipts", async () => {
  await seedEligibleChecklistJob({
    checklistSettings: {
      additionalChecklistItems: [{ id: "extra-item", sectionId: "kitchen", label: "Extra" }],
      inventoryItems: [{ id: "coffee", label: "Coffee" }],
    },
  });
  await admin.doc(`${root}/properties/property`).update({
    checklistSettings: {
      additionalChecklistItems: [{ id: "later-item", sectionId: "kitchen", label: "Later" }],
    },
  });
  // The Run intentionally keeps its original frozen default after the later Property edit.
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const first = await publicChecklistSave({
    token: issued.token,
    mutationId: "draft-mutation-0001",
    baseRevision: 0,
    changes: { checklistAnswers: { "bed-remake": "DONE" }, issueNotes: "Check lamp" },
  });
  assert.equal(first.code, 200);
  assert.equal(first.body.revision, 1);
  assert.equal(first.body.duplicate, false);
  assert.equal(first.body.draft.checklistAnswers["bed-remake"], "DONE");
  assert.equal(first.body.draft.issueNotes, "Check lamp");
  const cleared = await publicChecklistSave({
    token: issued.token,
    mutationId: "draft-mutation-0002",
    baseRevision: 1,
    changes: { issueNotes: "" },
  });
  assert.equal(cleared.code, 200);
  assert.equal(cleared.body.revision, 2);
  assert.equal(cleared.body.draft.issueNotes, "");
  const retry = await publicChecklistSave({
    token: issued.token,
    mutationId: "draft-mutation-0001",
    baseRevision: 0,
    changes: { checklistAnswers: { "bed-remake": "DONE" }, issueNotes: "Check lamp" },
  });
  assert.equal(retry.code, 200);
  assert.equal(retry.body.duplicate, true);
  assert.equal(retry.body.revision, 1);
  const changedRetry = await publicChecklistSave({
    token: issued.token,
    mutationId: "draft-mutation-0001",
    baseRevision: 0,
    changes: { checklistAnswers: { "bed-remake": "DONE" }, issueNotes: "Changed" },
  });
  assert.equal(changedRetry.code, 409);
  const invalidNa = await publicChecklistSave({
    token: issued.token, mutationId: "draft-mutation-0003", baseRevision: 2,
    changes: { checklistAnswers: { "bed-remake": "NOT_APPLICABLE" } },
  });
  assert.equal(invalidNa.code, 400);
  const unknown = await publicChecklistSave({
    token: issued.token, mutationId: "draft-mutation-0004", baseRevision: 2,
    changes: { checklistAnswers: { unknown: "DONE" } },
  });
  assert.equal(unknown.code, 400);
  const [one, two] = await Promise.all([
    publicChecklistSave({ token: issued.token, mutationId: "draft-mutation-0005", baseRevision: 2, changes: { generalNotes: "A" } }),
    publicChecklistSave({ token: issued.token, mutationId: "draft-mutation-0006", baseRevision: 2, changes: { generalNotes: "B" } }),
  ]);
  assert.equal([one, two].filter((result) => result.code === 200).length, 1);
  assert.equal([one, two].filter((result) => result.code === 409).length, 1);
  const run = await getChecklistRun.run(request("manager", { jobId: "job" }));
  assert.equal(run.run.draft.revision, 3);
  assert.equal(run.run.draft.checklistAnswers["bed-remake"], "DONE");
  assert.equal(run.run.draft.checklistAnswers["extra-item"], "UNANSWERED");
  assert.equal(run.run.draft.checklistAnswers["later-item"], undefined);
  assert.equal(run.run.draft.progress.checklist.done, 1);
  assert.equal(run.run.resolvedDefinition, undefined);
  await assertFails(account("manager").firestore().doc(`${root}/jobs/job/checklistRuns/initial/drafts/current`).get());
});

test("capability-authorized DRAFT photo is server-scoped, idempotent, reloadable, and manager-only", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const first = await publicChecklistUpload(issued.token, "living-belongings", jpeg);
  assert.equal(first.code, 200);
  assert.equal(first.body.duplicate, false);
  assert.deepEqual(first.body.evidence, [{
    requirementId: "living-belongings", contentType: "image/jpeg", sizeBytes: 4, createdAt: null,
  }]);

  const evidencePath = `${root}/jobs/job/checklistRuns/initial/evidence/living-belongings`;
  const evidence = (await admin.doc(evidencePath).get()).data();
  assert.equal(evidence.runId, "initial");
  assert.equal(evidence.requirementId, "living-belongings");
  assert.equal(evidence.contentType, "image/jpeg");
  assert.equal(evidence.sizeBytes, 4);
  assert.match(evidence.storagePath, /^organizations\/cleanflow-demo\/jobs\/job\/checklistRuns\/initial\/evidence\/living-belongings\/[a-f0-9]{64}\.jpg$/);
  assert.equal(evidence.createdAt?.toDate instanceof Function, true);
  assert.equal(JSON.stringify(evidence).includes(issued.token), false);

  const retry = await publicChecklistUpload(issued.token, "living-belongings", jpeg);
  assert.equal(retry.code, 200);
  assert.equal(retry.body.duplicate, true);
  assert.equal((await admin.doc(`${root}/jobs/job/checklistRuns/initial`).collection("evidence").get()).size, 1);

  const loaded = await publicChecklistGet(issued.token);
  assert.equal(loaded.code, 200);
  assert.equal(loaded.body.checklist.assignedCleanerName, "Assigned Cleaner Example");
  assert.deepEqual(loaded.body.checklist.evidence.map(({ requirementId, contentType, sizeBytes }) => ({ requirementId, contentType, sizeBytes })), [{
    requirementId: "living-belongings", contentType: "image/jpeg", sizeBytes: 4,
  }]);
  const publicProjection = JSON.stringify(loaded.body);
  assert.equal(publicProjection.includes("private-cleaner@example.test"), false);
  assert.equal(publicProjection.includes("private-phone"), false);
  assert.equal(publicProjection.includes("private assignment details"), false);
  assert.equal(publicProjection.includes("private guest"), false);
  assert.equal(publicProjection.includes("manager-only"), false);
  assert.equal(JSON.stringify(loaded.body).includes(evidence.storagePath), false);
  const downloaded = await publicChecklistGet(issued.token, { evidenceItem: "living-belongings" });
  assert.equal(downloaded.code, 200);
  assert.deepEqual(downloaded.body, jpeg);
  assert.equal(downloaded.headers["Cache-Control"], "no-store, private");

  const managerView = await getChecklistEvidence.run(request("manager", { jobId: "job", requirementId: "living-belongings" }));
  assert.equal(managerView.contentType, "image/jpeg");
  assert.deepEqual(Buffer.from(managerView.base64, "base64"), jpeg);
  const managerRun = await getChecklistRun.run(request("manager", { jobId: "job" }));
  assert.deepEqual(managerRun.run.evidence.map(({ requirementId, contentType, sizeBytes }) => ({ requirementId, contentType, sizeBytes })), [{
    requirementId: "living-belongings", contentType: "image/jpeg", sizeBytes: 4,
  }]);
  assert.equal(JSON.stringify(managerRun.run).includes(evidence.storagePath), false);
  for (const [uid, anonymous, code] of [[null, false, "unauthenticated"], ["outsider", false, "permission-denied"], ["cleaner", false, "permission-denied"], ["other-manager", false, "permission-denied"]]) {
    await assert.rejects(getChecklistEvidence.run(request(uid, { jobId: "job", requirementId: "living-belongings" }, anonymous)), { code });
  }
  await assertFails(account("manager").firestore().doc(evidencePath).get());
  await assertFails(account("manager").storage().ref(evidence.storagePath).getMetadata());
});

test("V2 multiple photos persist privately, survive refresh, remove safely, and reach full report gallery", async () => {
  await seedEligibleChecklistJob({ multiPhoto: true });
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const first = await publicChecklistUpload(issued.token, "living-belongings", syntheticChecklistPng(1), "image/png");
  assert.equal(first.code, 200);
  const second = await publicChecklistUpload(issued.token, "additional", syntheticChecklistPng(2), "image/png");
  assert.equal(second.code, 200);
  assert.equal(second.body.evidence.length, 2);
  assert.match(second.body.evidenceId, /^[a-f0-9-]{36}$/);
  const duplicate = await publicChecklistUpload(issued.token, "additional", syntheticChecklistPng(2), "image/png");
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(duplicate.body.evidenceId, second.body.evidenceId);
  const loaded = await publicChecklistGet(issued.token);
  assert.equal(loaded.body.checklist.evidence.length, 2);
  assert.deepEqual(Object.keys(loaded.body.checklist.evidence[0]).sort(), ["contentType", "createdAt", "evidenceId", "requirementId", "sizeBytes"]);
  const png = await publicChecklistGet(issued.token, { evidenceId: second.body.evidenceId });
  assert.equal(png.code, 200);
  assert.deepEqual(png.body, syntheticChecklistPng(2));
  const managerPhoto = await getChecklistEvidence.run(request("manager", { jobId: "job", evidenceId: second.body.evidenceId }));
  assert.deepEqual(Buffer.from(managerPhoto.base64, "base64"), syntheticChecklistPng(2));
  await assert.rejects(getChecklistEvidence.run(request("cleaner", { jobId: "job", evidenceId: second.body.evidenceId })), { code: "permission-denied" });
  const remove = { token: issued.token, action: "REMOVE_EVIDENCE", evidenceId: second.body.evidenceId, mutationId: "multi-remove-one" };
  assert.equal((await publicChecklistSave(remove)).body.evidence.length, 1);
  assert.equal((await publicChecklistSave(remove)).body.duplicate, true);
  assert.equal((await publicChecklistGet(issued.token, { evidenceId: second.body.evidenceId })).code, 404);
  assert.equal((await publicChecklistUpload(issued.token, "additional", syntheticChecklistPng(2), "image/png")).code, 410);
  const third = await publicChecklistUpload(issued.token, "additional", syntheticChecklistPng(3), "image/png");
  assert.equal(third.code, 200);
  assert.equal((await publicChecklistSave({ token: issued.token, mutationId: "multi-draft-0001", baseRevision: 0, changes: await completeChecklistAnswers() })).code, 200);
  assert.equal((await publicChecklistSave({ token: issued.token, action: "READY_FOR_REVIEW", submissionId: "multi-submit-0001", baseRevision: 1 })).code, 200);
  assert.equal((await publicChecklistSave({ ...remove, evidenceId: first.body.evidenceId, mutationId: "late-remove" })).code, 410);
  const manager = await getChecklistRun.run(request("manager", { jobId: "job" }));
  assert.equal(manager.run.evidence.length, 2);
  // Services list: counts only, manager only.
  const counts = await getJobPhotoCounts.run(request("manager", { jobIds: ["job", "job-without-checklist"] }));
  assert.deepEqual(counts, { counts: { job: { photoCount: 2, checklistStatus: "READY_FOR_REVIEW" } } });
  await assert.rejects(getJobPhotoCounts.run(request("cleaner", { jobIds: ["job"] })), { code: "permission-denied" });
  await assert.rejects(getJobPhotoCounts.run(request("manager", { jobIds: "job" })), { code: "invalid-argument" });
  const reportLink = await createClientReport.run(request("manager", { jobId: "job" }));
  const report = await publicClientReportGet(reportLink.token);
  assert.equal(report.code, 200);
  assert.equal(report.body.report.evidence.length, 2);
  const reportPhoto = await publicClientReportGet(reportLink.token, { photo: "1", evidenceId: third.body.evidenceId });
  assert.equal(reportPhoto.code, 200);
  assert.deepEqual(reportPhoto.body, syntheticChecklistPng(3));
  // Thumbnails follow the same authorization; a non-JPEG photo is served as is.
  const reportThumb = await publicClientReportGet(reportLink.token, { photo: "1", evidenceId: third.body.evidenceId, thumb: "1" });
  assert.equal(reportThumb.code, 200);
  assert.deepEqual(reportThumb.body, syntheticChecklistPng(3));
  assert.equal((await publicClientReportGet("x".repeat(43), { photo: "1", evidenceId: third.body.evidenceId, thumb: "1" })).code, 404);
  const managerThumb = await getChecklistEvidence.run(request("manager", { jobId: "job", evidenceId: third.body.evidenceId, variant: "thumbnail" }));
  assert.deepEqual(Buffer.from(managerThumb.base64, "base64"), syntheticChecklistPng(3));
  await assert.rejects(getChecklistEvidence.run(request("cleaner", { jobId: "job", evidenceId: third.body.evidenceId, variant: "thumbnail" })), { code: "permission-denied" });
  const evidenceState = (await admin.doc(`${root}/jobs/job/checklistRuns/initial/evidenceState/current`).get()).data();
  assert.equal(evidenceState.pending.length, 0);
  for (const photo of evidenceState.photos) await assertFails(account("manager").storage().ref(photo.storagePath).getDownloadURL());
});

test("V2 concurrent reservation quota, required-photo gate and metadata denial use actual emulators", async () => {
  await seedEligibleChecklistJob({ multiPhoto: true });
  const runRef = admin.doc(`${root}/jobs/job/checklistRuns/initial`);
  // Trusted emulator fixture makes the quota race small and deterministic.
  await runRef.update({ "evidencePolicy.maxPhotos": 1 });
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const malformed = await publicChecklistUpload(issued.token, "additional", Buffer.from([255,216,255,217]), "image/jpeg");
  assert.equal(malformed.code, 400);
  const privateMetadata = syntheticChecklistPng(4, [["eXIf", Buffer.from("synthetic GPS metadata")]]);
  assert.equal((await publicChecklistUpload(issued.token, "additional", privateMetadata, "image/png")).code, 400);
  const disguisedMetadata = syntheticChecklistPng(4, [["gAMA", Buffer.from("synthetic GPS=12.34,56.78;filename=private-example.png")]]);
  assert.equal((await publicChecklistUpload(issued.token, "additional", disguisedMetadata, "image/png")).code, 400);
  const uploads = await Promise.all([publicChecklistUpload(issued.token, "additional", syntheticChecklistPng(4), "image/png"), publicChecklistUpload(issued.token, "additional", syntheticChecklistPng(5), "image/png")]);
  assert.deepEqual(uploads.map(item => item.code).sort(), [200, 413]);
  const saved = uploads.find(item => item.code === 200);
  assert.equal((await publicChecklistSave({ token: issued.token, mutationId: "quota-draft-0001", baseRevision: 0, changes: await completeChecklistAnswers() })).code, 200);
  assert.equal((await publicChecklistSave({ token: issued.token, action: "READY_FOR_REVIEW", submissionId: "quota-submit-0001", baseRevision: 1 })).code, 422);
  await publicChecklistSave({ token: issued.token, action: "REMOVE_EVIDENCE", evidenceId: saved.body.evidenceId, mutationId: "quota-remove" });
  assert.equal((await publicChecklistUpload(issued.token, "living-belongings", syntheticChecklistPng(7), "image/png")).code, 200);
  const state = await runRef.collection("evidenceState").doc("current").get();
  await state.ref.update({ pending: [{ status: "RESERVED", attemptId: "synthetic-pending", sizeBytes: 100, leaseExpiresAt: Date.now() + 60000 }] });
  const pendingSubmission = await publicChecklistSave({ token: issued.token, action: "READY_FOR_REVIEW", submissionId: "quota-submit-0001", baseRevision: 1 });
  assert.equal(pendingSubmission.code, 422);
  assert.equal(pendingSubmission.body.error, "checklist_requirements_missing");
  assert.equal(pendingSubmission.body.requirements.pendingPhotoCount, 1);
  assert.equal(pendingSubmission.body.requirements.missingPhotoCount, 0);
  assert.equal((await runRef.get()).data().status, "DRAFT");
  await revokeChecklistCapability.run(request("manager", { jobId: "job" }));
  assert.equal((await publicChecklistUpload(issued.token, "additional", syntheticChecklistPng(8), "image/png")).code, 410);
});

test("V2 revoked-during-upload cleans the exact stored generation using actual Storage", async () => {
  await seedEligibleChecklistJob({ multiPhoto: true });
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const { uploadPublicChecklistEvidence } = await import("../functions/src/checklistEvidenceService.js");
  const actualStorage = createRequire(new URL("../functions/src/index.js", import.meta.url))("firebase-admin/storage").getStorage();
  let writtenPath;
  const revokingStorage = { bucket: () => ({ file: (path, options) => {
    const file = actualStorage.bucket().file(path, options);
    return {
      getMetadata: () => file.getMetadata(),
      delete: options => file.delete(options),
      save: async (bytes, options) => {
        await file.save(bytes, options);
        writtenPath = path;
        await admin.doc(`${root}/jobs/job/checklistRuns/initial/checklistCapabilities/active`).update({ status: "REVOKED" });
      },
    };
  } }) };
  await assert.rejects(uploadPublicChecklistEvidence(functionDatabase, {
    organizationId: org, tokenHash: createHash("sha256").update(issued.token).digest("hex"), requirementId: "living-belongings",
    contentType: "image/png", bytes: syntheticChecklistPng(12), storage: revokingStorage, attemptStorage: revokingStorage,
  }), { code: "failed-precondition" });
  assert.ok(writtenPath);
  assert.equal((await actualStorage.bucket().file(writtenPath).exists())[0], false);
  const state = (await admin.doc(`${root}/jobs/job/checklistRuns/initial/evidenceState/current`).get()).data();
  assert.equal(state.photos.length, 0);
  assert.equal(state.pending.length, 0);
});

test("V2 expired unknown writer stays charged while a saved retry can submit and the late writer cannot finalize", async () => {
  await seedEligibleChecklistJob({ multiPhoto: true });
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const { uploadPublicChecklistEvidence } = await import("../functions/src/checklistEvidenceService.js");
  const { getChecklistAttemptStorage } = await import("../functions/src/checklistAttemptStorage.js");
  const actualStorage = createRequire(new URL("../functions/src/index.js", import.meta.url))("firebase-admin/storage").getStorage();
  const singleAttempt = getChecklistAttemptStorage(actualStorage);
  let releaseWrite;
  let signalStarted;
  const started = new Promise(resolve => { signalStarted = resolve; });
  const hold = new Promise(resolve => { releaseWrite = resolve; });
  const heldStorage = { bucket: () => ({ file: (path, options) => {
    const file = singleAttempt.bucket().file(path, options);
    return { getMetadata: () => file.getMetadata(), save: async (bytes, options) => { signalStarted(); await hold; await file.save(bytes, options); } };
  } }) };
  const oldResult = uploadPublicChecklistEvidence(functionDatabase, {
    organizationId: org, tokenHash: createHash("sha256").update(issued.token).digest("hex"), requirementId: "living-belongings",
    contentType: "image/png", bytes: syntheticChecklistPng(15), storage: actualStorage, attemptStorage: heldStorage,
  }).then(value => ({ value }), error => ({ error }));
  await started;
  const stateRef = admin.doc(`${root}/jobs/job/checklistRuns/initial/evidenceState/current`);
  try {
    const state = (await stateRef.get()).data();
    await stateRef.update({ pending: state.pending.map(photo => ({ ...photo, leaseExpiresAt: Date.now() - 1 })) });
    const retry = await publicChecklistUpload(issued.token, "living-belongings", syntheticChecklistPng(15), "image/png");
    assert.equal(retry.code, 200);
    assert.equal((await stateRef.get()).data().pending.length, 1);
    assert.equal((await publicChecklistSave({ token: issued.token, mutationId: "orphan-draft-0001", baseRevision: 0, changes: await completeChecklistAnswers() })).code, 200);
    const submission = { token: issued.token, action: "READY_FOR_REVIEW", submissionId: "orphan-submit-001", baseRevision: 1 };
    assert.equal((await publicChecklistSave(submission)).code, 200);
    assert.equal((await publicChecklistSave(submission)).body.duplicate, true);
    assert.equal((await stateRef.get()).data().pending.length, 1);
  } finally { releaseWrite(); await oldResult; }
  assert.equal((await oldResult).error?.code, "failed-precondition");
  const finalState = (await stateRef.get()).data();
  assert.equal(finalState.photos.length, 1);
  assert.equal(finalState.revision, 1);
  assert.equal(finalState.pending.length, 0); // Positive completion now permits exact-generation cleanup.
  assert.equal((await admin.doc(`${root}/jobs/job/checklistRuns/initial`).get()).data().status, "READY_FOR_REVIEW");
});

test("public checklist diagnostics acknowledge compatible client requests", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const before = (await admin.doc(`${root}/jobs/job`).get()).data();
  const event = {
    sessionId: "a".repeat(36), requestId: "b".repeat(36), result: "error", durationMs: 23,
    fileType: "heic", sizeBucket: "1_to_3mb", stage: "preflight", errorCode: "unsupported_type", deviceClass: "mobile",
  };
  for (const token of [undefined, "b".repeat(43), issued.token]) {
    const result = await publicChecklistDiagnostic(event, token);
    assert.equal(result.code, 204);
    assert.equal(result.headers["Cache-Control"], "no-store, private");
  }
  assert.equal((await publicChecklistDiagnostic({ ...event, extra: "example" }, issued.token)).code, 204);
  assert.deepEqual((await admin.doc(`${root}/jobs/job`).get()).data(), before);
  assert.equal((await admin.collection(`${root}/managerPageLoadEvents`).get()).size, 0);
});

test("checklist evidence rejects wrong requirement, bad image data, stale capability, and non-DRAFT writes", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  assert.equal((await publicChecklistUpload(issued.token, "injected-item", jpeg)).code, 400);
  assert.equal((await publicChecklistUpload(issued.token, "living-belongings", Buffer.from("not-an-image"), "image/jpeg")).code, 400);
  assert.equal((await publicChecklistUpload(issued.token, "living-belongings", jpeg, "image/heic")).code, 400);
  await admin.doc(`${root}/jobs/job`).update({ checklistContextRevision: 2 });
  assert.equal((await publicChecklistUpload(issued.token, "living-belongings", jpeg)).code, 410);

  const replacement = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await revokeChecklistCapability.run(request("manager", { jobId: "job" }));
  assert.equal((await publicChecklistUpload(replacement.token, "living-belongings", jpeg)).code, 410);
  const expiring = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await admin.doc(`${root}/jobs/job/checklistRuns/initial/checklistCapabilities/active`)
    .update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
  assert.equal((await publicChecklistUpload(expiring.token, "living-belongings", jpeg)).code, 410);
  const active = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await admin.doc(`${root}/jobs/job/checklistRuns/initial`).update({ status: "READY_FOR_REVIEW" });
  assert.equal((await publicChecklistUpload(active.token, "living-belongings", jpeg)).code, 410);
});

test("capability-authorized cleaner can hand off one saved DRAFT for manager review without changing Job work", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await saveRequiredChecklistPhoto(issued.token);
  const completeAnswers = await completeChecklistAnswers();
  const save = await publicChecklistSave({
    token: issued.token, mutationId: "draft-mutation-ready-1", baseRevision: 0,
    changes: {
      ...completeAnswers,
      inventoryAnswers: { ...completeAnswers.inventoryAnswers, "hand-soap": "EMPTY" },
      inventoryQuantities: { "hand-soap": 0 },
      generalNotes: "All saved",
    },
  });
  assert.equal(save.code, 200);
  const beforeJob = (await admin.doc(`${root}/jobs/job`).get()).data();
  const beforeAssignment = (await admin.doc(`${root}/${assignmentPath}`).get()).data();
  const handoff = {
    token: issued.token,
    action: "READY_FOR_REVIEW",
    submissionId: "review-submission-0001",
    baseRevision: 1,
  };
  const first = await publicChecklistSave(handoff);
  assert.equal(first.code, 200);
  assert.equal(first.body.duplicate, false);
  assert.equal(first.body.checklist.status, "READY_FOR_REVIEW");
  assert.equal(first.body.draft.generalNotes, "All saved");
  assert.equal(first.body.draft.inventoryQuantities["hand-soap"], 0);
  const runPath = `${root}/jobs/job/checklistRuns/initial`;
  const persisted = (await admin.doc(runPath).get()).data();
  assert.equal(persisted.status, "READY_FOR_REVIEW");
  assert.equal(persisted.readyForReviewCleanerId, "cleaner-a");
  assert.equal(persisted.readyForReviewDraftRevision, 1);
  assert.ok(persisted.readyForReviewAt?.toDate);

  const retry = await publicChecklistSave(handoff);
  assert.equal(retry.code, 200);
  assert.equal(retry.body.duplicate, true);
  assert.equal((await publicChecklistSave({ ...handoff, baseRevision: 0 })).code, 409);
  assert.equal((await publicChecklistSave({
    token: issued.token, mutationId: "draft-mutation-after-review", baseRevision: 1,
    changes: { generalNotes: "Must not overwrite" },
  })).code, 410);
  const loaded = await publicChecklistGet(issued.token);
  assert.equal(loaded.code, 200);
  assert.equal(loaded.body.checklist.status, "READY_FOR_REVIEW");
  assert.equal(loaded.body.draft.checklistAnswers["bed-remake"], "DONE");
  assert.equal(loaded.body.checklist.readyForReviewCleanerId, undefined);
  const managerRun = await getChecklistRun.run(request("manager", { jobId: "job" }));
  assert.equal(managerRun.run.status, "READY_FOR_REVIEW");
  assert.equal(managerRun.run.draft.progress.checklist.done, managerRun.run.checklistItemCount);
  assert.equal(managerRun.run.draft.progress.inventory.answered, managerRun.run.inventoryItemCount);
  assert.deepEqual((await admin.doc(`${root}/jobs/job`).get()).data(), beforeJob);
  assert.deepEqual((await admin.doc(`${root}/${assignmentPath}`).get()).data(), beforeAssignment);
  assert.equal((await admin.collection(`${runPath}/managerNotificationDeliveries`).get()).size, 1);
  await assertFails(account("manager").firestore().doc(runPath).update({ status: "DRAFT" }));
});

test("review handoff rejects unanswered frozen items and missing evidence without losing the saved draft", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const incomplete = await publicChecklistSave({
    token: issued.token,
    mutationId: "review-incomplete-draft-1",
    baseRevision: 0,
    changes: {
      checklistAnswers: { "bed-remake": "DONE", "outdoor-pool": "NOT_APPLICABLE" },
      inventoryAnswers: { "hand-soap": "LOW" },
      generalNotes: "Saved before validation.",
    },
  });
  assert.equal(incomplete.code, 200);
  const handoff = await publicChecklistSave({
    token: issued.token,
    action: "READY_FOR_REVIEW",
    submissionId: "review-submission-missing-photo",
    baseRevision: 1,
  });
  assert.equal(handoff.code, 422);
  assert.equal(handoff.body.error, "checklist_requirements_missing");
  assert.deepEqual(handoff.body.requirements, {
    missingChecklistCount: 26,
    missingInventoryCount: 14,
    missingPhotoCount: 1,
  });
  const run = (await admin.doc(`${root}/jobs/job/checklistRuns/initial`).get()).data();
  const draft = (await admin.doc(`${root}/jobs/job/checklistRuns/initial/drafts/current`).get()).data();
  assert.equal(run.status, "DRAFT");
  assert.equal(run.readyForReviewAt, undefined);
  assert.equal(draft.revision, 1);
  assert.equal(draft.checklistAnswers["bed-remake"], "DONE");
  assert.equal(draft.checklistAnswers["outdoor-pool"], "NOT_APPLICABLE");
  assert.equal(draft.generalNotes, "Saved before validation.");
  assert.equal((await admin.collection(`${root}/jobs/job/checklistRuns/initial/managerNotificationDeliveries`).get()).size, 0);
});

test("a saved complete checklist without its frozen photo stays editable; adding evidence permits the same handoff", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const changes = await completeChecklistAnswers();
  const saved = await publicChecklistSave({
    token: issued.token,
    mutationId: "review-complete-draft-1",
    baseRevision: 0,
    changes,
  });
  assert.equal(saved.code, 200);
  const handoff = {
    token: issued.token,
    action: "READY_FOR_REVIEW",
    submissionId: "review-submission-photo-required",
    baseRevision: 1,
  };
  const missingPhoto = await publicChecklistSave(handoff);
  assert.equal(missingPhoto.code, 422);
  assert.deepEqual(missingPhoto.body.requirements, {
    missingChecklistCount: 0,
    missingInventoryCount: 0,
    missingPhotoCount: 1,
  });
  assert.equal((await admin.doc(`${root}/jobs/job/checklistRuns/initial`).get()).data().status, "DRAFT");
  assert.equal((await admin.doc(`${root}/jobs/job/checklistRuns/initial/drafts/current`).get()).data().revision, 1);

  await saveRequiredChecklistPhoto(issued.token);
  const submitted = await publicChecklistSave(handoff);
  assert.equal(submitted.code, 200);
  assert.equal(submitted.body.checklist.status, "READY_FOR_REVIEW");
  const persisted = (await admin.doc(`${root}/jobs/job/checklistRuns/initial`).get()).data();
  assert.equal(persisted.status, "READY_FOR_REVIEW");
  const reloaded = await publicChecklistGet(issued.token);
  assert.equal(reloaded.code, 200);
  assert.equal(reloaded.body.checklist.status, "READY_FOR_REVIEW");
  assert.equal(reloaded.body.draft.progress.checklist.unanswered, 0);
  assert.equal(reloaded.body.draft.progress.inventory.answered, 15);
  const manager = await getChecklistRun.run(request("manager", { jobId: "job" }));
  assert.equal(manager.run.status, "READY_FOR_REVIEW");
  assert.equal(manager.run.draft.progress.checklist.unanswered, 0);
});

test("review handoff rejects stale draft revisions and changed checklist context", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const base = { token: issued.token, action: "READY_FOR_REVIEW", submissionId: "review-submission-0002", baseRevision: 0 };
  assert.equal((await publicChecklistSave({ ...base, baseRevision: 1 })).code, 409);
  await admin.doc(`${root}/jobs/job`).update({ checklistContextRevision: 2 });
  assert.equal((await publicChecklistSave(base)).code, 410);
});

test("review handoff rejects an expired or revoked capability", async () => {
  await seedEligibleChecklistJob();
  const expired = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await admin.doc(`${root}/jobs/job/checklistRuns/initial/checklistCapabilities/active`).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
  assert.equal((await publicChecklistSave({ token: expired.token, action: "READY_FOR_REVIEW", submissionId: "review-submission-0002", baseRevision: 0 })).code, 410);
});

test("review handoff rejects a revoked capability", async () => {
  await seedEligibleChecklistJob();
  const revoked = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await revokeChecklistCapability.run(request("manager", { jobId: "job" }));
  assert.equal((await publicChecklistSave({ token: revoked.token, action: "READY_FOR_REVIEW", submissionId: "review-submission-0002", baseRevision: 0 })).code, 410);
});

test("one concurrent review handoff wins and its identical peer observes the same Run", async () => {
  await seedEligibleChecklistJob();
  const concurrent = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await saveRequiredChecklistPhoto(concurrent.token);
  const saved = await publicChecklistSave({
    token: concurrent.token,
    mutationId: "review-concurrent-draft-1",
    baseRevision: 0,
    changes: await completeChecklistAnswers(),
  });
  assert.equal(saved.code, 200);
  const requestBody = { token: concurrent.token, action: "READY_FOR_REVIEW", submissionId: "review-submission-0003", baseRevision: 1 };
  const [one, two] = await Promise.all([publicChecklistSave(requestBody), publicChecklistSave(requestBody)]);
  assert.equal([one, two].filter((result) => result.code === 200).length, 2);
  assert.equal([one.body.duplicate, two.body.duplicate].filter(Boolean).length, 1);
  assert.equal((await admin.doc(`${root}/jobs/job/checklistRuns/initial`).get()).data().status, "READY_FOR_REVIEW");
  assert.equal((await admin.collection(`${root}/jobs/job/checklistRuns/initial/managerNotificationDeliveries`).get()).size, 1);
});

test("revoked or stale capability cannot replay a saved draft receipt", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const body = {
    token: issued.token, mutationId: "draft-mutation-0010", baseRevision: 0,
    changes: { generalNotes: "Saved" },
  };
  assert.equal((await publicChecklistSave(body)).code, 200);
  await revokeChecklistCapability.run(request("manager", { jobId: "job" }));
  assert.equal((await publicChecklistSave(body)).code, 410);
  const replacement = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  // A new active link is a new resolved capability identity, not permission to replay an old receipt.
  assert.equal((await publicChecklistSave({ ...body, token: replacement.token })).code, 409);
  await admin.doc(`${root}/jobs/job`).update({ checklistContextRevision: 2 });
  assert.equal((await publicChecklistSave({ ...body, token: replacement.token })).code, 410);
  const job = (await admin.doc(`${root}/jobs/job`).get()).data();
  const draft = (await admin.doc(`${root}/jobs/job/checklistRuns/initial/drafts/current`).get()).data();
  assert.equal(job.operationalStatus, "ASSIGNED");
  assert.equal(draft.revision, 1);
});

test("archived or non-DRAFT context rejects public draft saves without changing the draft", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  const body = {
    token: issued.token, mutationId: "draft-mutation-0020", baseRevision: 0,
    changes: { generalNotes: "Must not save" },
  };
  await admin.doc(`${root}/jobs/job`).update({ archivedAt: Timestamp.now(), checklistContextRevision: 2 });
  assert.equal((await publicChecklistSave(body)).code, 410);
  assert.equal((await admin.doc(`${root}/jobs/job/checklistRuns/initial/drafts/current`).get()).exists, false);

  // Restoring the Job advances context again, so the old capability cannot resurrect.
  await admin.doc(`${root}/jobs/job`).update({ archivedAt: FieldValue.delete(), checklistContextRevision: 3 });
  assert.equal((await publicChecklistSave(body)).code, 410);
  const refreshed = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await admin.doc(`${root}/jobs/job/checklistRuns/initial`).update({ status: "SUBMITTED" });
  assert.equal((await publicChecklistSave({ ...body, token: refreshed.token })).code, 410);
  assert.equal((await admin.doc(`${root}/jobs/job/checklistRuns/initial/drafts/current`).get()).exists, false);
});

test("Checklist capability rejects malformed, expired, stale, archived, unauthorized, and concurrent contexts", async () => {
  await seedEligibleChecklistJob();
  for (const [uid, anonymous, code] of [[null, false, "unauthenticated"], ["outsider", false, "permission-denied"], ["cleaner", false, "permission-denied"]]) {
    await assert.rejects(issueChecklistCapability.run(request(uid, { jobId: "job", cleanerId: "cleaner-a" }, anonymous)), { code });
  }
  await assert.rejects(
    issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-b" })),
    { code: "failed-precondition" },
  );
  assert.equal((await publicChecklistGet("invalid")).code, 404);
  const [first, second] = await Promise.all([
    issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" })),
    issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" })),
  ]);
  const statuses = await Promise.all([publicChecklistGet(first.token), publicChecklistGet(second.token)]);
  assert.equal(statuses.filter((result) => result.code === 200).length, 1);
  const activeToken = statuses.find((result) => result.code === 200) === statuses[0] ? first.token : second.token;
  await admin.doc(`${root}/jobs/job/checklistRuns/initial/checklistCapabilities/active`).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
  assert.equal((await publicChecklistGet(activeToken)).code, 410);
  assert.equal((await publicChecklistSave({
    token: activeToken, mutationId: "draft-mutation-0030", baseRevision: 0, changes: { generalNotes: "Expired" },
  })).code, 410);
  const refreshed = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await admin.doc(`${root}/jobs/job`).update({ checklistContextRevision: 2 });
  assert.equal((await publicChecklistGet(refreshed.token)).code, 410);
  await admin.doc(`${root}/jobs/job`).update({ checklistContextRevision: 1, archivedAt: Timestamp.now() });
  assert.equal((await publicChecklistGet(refreshed.token)).code, 410);
  await admin.doc(`${root}/members/manager`).delete();
  await assert.rejects(getChecklistCapability.run(request("manager", { jobId: "job" })), { code: "permission-denied" });
});

test("client report links expose only saved Run content and support replace, photo read, and revocation", async () => {
  const { runRef } = await prepareReadyClientReportRun();
  for (const [uid, anonymous, code] of [
    [null, false, "unauthenticated"],
    ["outsider", false, "permission-denied"],
    ["other-manager", false, "permission-denied"],
    ["cleaner", false, "permission-denied"],
    ["anonymous-member", true, "unauthenticated"],
  ]) {
    await assert.rejects(createClientReport.run(request(uid, { jobId: "job" }, anonymous)), { code });
  }

  const [firstIssue, secondIssue] = await Promise.all([
    createClientReport.run(request("manager", { jobId: "job" })),
    createClientReport.run(request("manager", { jobId: "job" })),
  ]);
  assert.deepEqual([firstIssue.created, secondIssue.created].sort(), [false, true]);
  const issued = firstIssue.created ? firstIssue : secondIssue;
  assert.equal(issued.created, true);
  assert.match(issued.token, /^[A-Za-z0-9_-]{43}$/);
  const tokenHash = createHash("sha256").update(issued.token).digest("hex");
  const capabilityRef = runRef.collection("clientReportCapabilities").doc("active");
  const lookupRef = admin.doc("clientReportTokenLookups/" + tokenHash);
  const capability = (await capabilityRef.get()).data();
  const lookup = (await lookupRef.get()).data();
  assert.equal(capability.tokenHash, tokenHash);
  assert.equal(capability.status, "ACTIVE");
  assert.equal(JSON.stringify(capability).includes(issued.token), false);
  assert.equal(JSON.stringify(lookup).includes(issued.token), false);
  assert.equal(lookup.organizationId, org);
  assert.equal(lookup.jobId, "job");

  const jobRef = admin.doc(root + "/jobs/job");
  const [jobBefore, runBefore, draftBefore, evidenceBefore, capabilityBefore, lookupBefore] = await Promise.all([
    jobRef.get(),
    runRef.get(),
    runRef.collection("drafts").doc("current").get(),
    runRef.collection("evidence").doc("living-belongings").get(),
    capabilityRef.get(),
    lookupRef.get(),
  ]);
  const writeAttempt = { code: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; } };
  await publicClientReport({ method: "POST", query: { token: issued.token }, body: { issueNotes: "attempted edit" } }, writeAttempt);
  assert.equal(writeAttempt.code, 405);

  const loaded = await publicClientReportGet(issued.token, {
    organizationId: "injected-org", jobId: "injected-job", runId: "injected-run",
  });
  assert.equal(loaded.code, 200);
  assert.equal(loaded.headers["Cache-Control"], "no-store, private");
  assert.equal(loaded.headers["Referrer-Policy"], "no-referrer");
  assert.equal(loaded.body.report.propertyName, "Fixture Property");
  assert.equal(loaded.body.report.serviceDate, null);
  assert.equal(loaded.body.report.sections.flatMap((section) => section.items)
    .find((item) => item.label === "Check windows").answer, "DONE");
  assert.equal(loaded.body.report.inventoryItems.find((item) => item.label === "Tea").answer, "LOW");
  assert.equal(loaded.body.report.issueNotes, "A lamp bulb needs replacement.");
  assert.equal(loaded.body.report.hasPhoto, true);
  const publicBody = JSON.stringify(loaded.body.report);
  for (const forbidden of [
    "private-property-id", "private access instructions", "private code", "manager-only",
    "internal manager note", "clientPrice", "500", "private guest", "cleaner-a", "jobId",
    "runId", "organizationId", "storagePath", "contentHash", tokenHash,
  ]) assert.equal(publicBody.includes(forbidden), false);

  const photo = await publicClientReportGet(issued.token, { photo: "1" });
  assert.equal(photo.code, 200);
  assert.equal(photo.headers["Content-Type"], "image/jpeg");

  assert.deepEqual(photo.body, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  assert.deepEqual((await publicClientReportGet(issued.token)).body, loaded.body);
  const [jobAfter, runAfter, draftAfter, evidenceAfter, capabilityAfter, lookupAfter] = await Promise.all([
    jobRef.get(),
    runRef.get(),
    runRef.collection("drafts").doc("current").get(),
    runRef.collection("evidence").doc("living-belongings").get(),
    capabilityRef.get(),
    lookupRef.get(),
  ]);
  assert.deepEqual(jobAfter.data(), jobBefore.data());
  assert.deepEqual(runAfter.data(), runBefore.data());
  assert.deepEqual(draftAfter.data(), draftBefore.data());
  assert.deepEqual(evidenceAfter.data(), evidenceBefore.data());
  assert.deepEqual(capabilityAfter.data(), capabilityBefore.data());
  assert.deepEqual(lookupAfter.data(), lookupBefore.data());

  const replacement = await createClientReport.run(request("manager", { jobId: "job", replaceExisting: true }));
  assert.equal(replacement.created, true);
  assert.notEqual(replacement.token, issued.token);
  assert.equal((await lookupRef.get()).data().status, "REPLACED");
  assert.equal((await publicClientReportGet(issued.token)).code, 410);
  assert.equal((await publicClientReportGet(replacement.token)).code, 200);
  const revoked = await revokeClientReport.run(request("manager", { jobId: "job" }));
  assert.equal(revoked.capability.state, "REVOKED");
  assert.equal((await publicClientReportGet(replacement.token)).code, 410);
});

test("client report creation requires a READY_FOR_REVIEW Run", async () => {
  await seedEligibleChecklistJob();
  await assert.rejects(createClientReport.run(request("manager", { jobId: "job" })), { code: "failed-precondition" });
});

test("client report denies expired, unknown, malformed, and unauthorized manager access", async () => {
  assert.equal((await publicClientReportGet("malformed")).code, 404);
  assert.equal((await publicClientReportGet(Buffer.alloc(32, 5).toString("base64url"))).code, 404);

  const { runRef } = await prepareReadyClientReportRun();
  const issued = await createClientReport.run(request("manager", { jobId: "job" }));
  const tokenHash = createHash("sha256").update(issued.token).digest("hex");
  await runRef.collection("clientReportCapabilities").doc("active")
    .update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
  await admin.doc("clientReportTokenLookups/" + tokenHash)
    .update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
  assert.equal((await publicClientReportGet(issued.token)).code, 410);
  await admin.doc(root + "/members/manager").delete();
  await assert.rejects(getClientReportCapability.run(request("manager", { jobId: "job" })), { code: "permission-denied" });
  await assert.rejects(revokeClientReport.run(request("manager", { jobId: "job" })), { code: "permission-denied" });
});

async function publicClientPortalGet(token, extraQuery = {}, method = "GET") {
  const response = { code: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; }, send(data) { this.body = data; return this; } };
  await publicClientPortal({ method, query: { token, ...extraQuery } }, response);
  return response;
}

test("a new Run exposes corrected inventory quantity without exposing the original to clients", async () => {
  const { runRef } = await prepareReadyClientReportRun({ legacyInventory: false });
  const change = { jobId: "job", kind: "inventory", itemId: "hand-soap", answer: { level: "LOW", quantity: 2 } };
  const draftRef = runRef.collection("drafts").doc("current");
  const before = (await draftRef.get()).data();
  await correctChecklistAnswer.run(request("manager", change));

  const getSoap = async () => (await getChecklistRun.run(request("manager", { jobId: "job" })))
    .run.inventoryItems.find((item) => item.id === "hand-soap");
  const corrected = await getSoap();
  assert.deepEqual([corrected.answer, corrected.quantity, corrected.cleanerAnswer, corrected.originalQuantity], ["LOW", 2, "EMPTY", 0]);
  assert.deepEqual((await draftRef.get()).data(), before);

  const link = await createClientReport.run(request("manager", { jobId: "job" }));
  const report = await publicClientReportGet(link.token);
  assert.equal(report.code, 200);
  assert.deepEqual(report.body.report.inventoryItems.find((item) => item.labelKey === "checklistPreview.handSoap"), {
    labelKey: "checklistPreview.handSoap", answer: "LOW", quantity: 2,
  });

  await correctChecklistAnswer.run(request("manager", { ...change, answer: null }));
  const restored = await getSoap();
  assert.deepEqual([restored.answer, restored.quantity, restored.originalQuantity], ["EMPTY", 0, undefined]);
});

test("a manager corrects a cleaner's answer without rewriting it, and the client report follows", async () => {
  const { runRef } = await prepareReadyClientReportRun();
  const correction = { jobId: "job", kind: "inventory", itemId: "hand-soap", answer: "HIGH" };
  for (const [uid, anonymous, code] of [
    [null, false, "unauthenticated"], ["outsider", false, "permission-denied"], ["other-manager", false, "permission-denied"],
    ["cleaner", false, "permission-denied"], ["anonymous-member", true, "unauthenticated"],
  ]) {
    await assert.rejects(correctChecklistAnswer.run(request(uid, correction, anonymous)), { code });
  }
  for (const invalid of [
    { ...correction, kind: "notes" }, { ...correction, answer: "UNANSWERED" }, { ...correction, answer: "DONE" },
    { ...correction, itemId: "a/b" }, { ...correction, itemId: "__proto__.x" },
    { jobId: "job", kind: "checklist", itemId: "bed-remake", answer: "HIGH" },
  ]) {
    await assert.rejects(correctChecklistAnswer.run(request("manager", invalid)), { code: "invalid-argument" });
  }
  await assert.rejects(correctChecklistAnswer.run(request("manager", { ...correction, itemId: "no-such-item" })), { code: "not-found" });

  const draftBefore = (await runRef.collection("drafts").get()).docs.map((doc) => JSON.stringify(doc.data()));
  assert.deepEqual(await correctChecklistAnswer.run(request("manager", correction)), { kind: "inventory", itemId: "hand-soap", corrected: true, answer: "HIGH" });
  const stored = (await runRef.get()).data().managerCorrections.inventory["hand-soap"];
  assert.equal(stored.answer, "HIGH");
  assert.equal(stored.byUid, "manager");
  // The cleaner's saved answers are untouched.
  assert.deepEqual((await runRef.collection("drafts").get()).docs.map((doc) => JSON.stringify(doc.data())), draftBefore);

  let view = (await getChecklistRun.run(request("manager", { jobId: "job" }))).run;
  let soap = view.inventoryItems.find((item) => item.id === "hand-soap");
  assert.deepEqual([soap.answer, soap.cleanerAnswer, soap.correctedByManager], ["HIGH", "NEEDS_RESTOCK", true]);
  assert.equal(view.inventoryItems.find((item) => item.id === "client-tea").correctedByManager, undefined);

  const link = await createClientReport.run(request("manager", { jobId: "job" }));
  let report = (await publicClientReportGet(link.token)).body.report;
  assert.equal(report.inventoryItems.find((item) => item.label === "Tea").answer, "LOW");
  assert.equal(report.inventoryItems.some((item) => item.answer === "NEEDS_RESTOCK"), false);
  assert.equal(JSON.stringify(report).includes("managerCorrections"), false);
  assert.equal(JSON.stringify(report).includes("cleanerAnswer"), false);

  // Undoing the correction brings the cleaner's answer back everywhere.
  assert.deepEqual(await correctChecklistAnswer.run(request("manager", { ...correction, answer: null })), { kind: "inventory", itemId: "hand-soap", corrected: false });
  soap = (await getChecklistRun.run(request("manager", { jobId: "job" }))).run.inventoryItems.find((item) => item.id === "hand-soap");
  assert.deepEqual([soap.answer, soap.correctedByManager], ["NEEDS_RESTOCK", undefined]);
  report = (await publicClientReportGet(link.token)).body.report;
  assert.equal(report.inventoryItems.some((item) => item.answer === "NEEDS_RESTOCK"), true);

  // A checklist the cleaner is still filling cannot be corrected.
  await runRef.update({ status: "DRAFT" });
  await assert.rejects(correctChecklistAnswer.run(request("manager", correction)), { code: "failed-precondition" });
  // Browsers never write corrections directly.
  await assertFails(account("manager").firestore().doc(`${root}/jobs/job/checklistRuns/initial`).update({ "managerCorrections.inventory.hand-soap": { answer: "LOW" } }));
});

test("client portal link shows one client only what the manager released and can be turned off", async () => {
  const { runRef } = await prepareReadyClientReportRun({ legacyInventory: false, serviceType: "POST_CONSTRUCTION" });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
  const later = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await admin.doc(`${root}/clients/client-a`).set({ organizationId: org, name: "Owner A", email: "owner-a@example.test", notes: "private client note" });
  await admin.doc(`${root}/clients/client-b`).set({ organizationId: org, name: "Owner B" });
  const accessPhoto = { id: "a".repeat(32), caption: "Private synthetic access photo" };
  await admin.doc(`${root}/properties/property`).update({
    clientId: "client-a", accessInstructions: "gate code 4821", cleanerAccessPhotos: [accessPhoto],
  });
  await admin.doc(`${root}/properties/property-b`).set({ organizationId: org, name: "Other Owner Property", clientId: "client-b" });
  await admin.doc(`${root}/jobs/job`).update({ clientId: "client-a", scheduledDate: today, scheduledStart: "09:00", assignedCleanerName: "Private Cleaner" });
  await assertSucceeds(account("manager").firestore().doc(`${root}/jobs/job`).update({ serviceType: "MOVE_IN_OUT" }));
  await admin.doc(`${root}/jobs/job-coming`).set({ organizationId: org, propertyId: "property", clientId: "client-a", scheduledDate: later, scheduledStart: "11:00", operationalStatus: "ASSIGNED", clientPrice: 777 });
  await admin.doc(`${root}/jobs/job-b`).set({ organizationId: org, propertyId: "property-b", clientId: "client-b", scheduledDate: later, operationalStatus: "ASSIGNED" });

  for (const [uid, anonymous, code] of [
    [null, false, "unauthenticated"], ["outsider", false, "permission-denied"], ["other-manager", false, "permission-denied"],
    ["cleaner", false, "permission-denied"], ["anonymous-member", true, "unauthenticated"],
  ]) {
    for (const action of ["get", "issue", "revoke"]) {
      await assert.rejects(clientPortalAccess.run(request(uid, { clientId: "client-a", action }, anonymous)), { code });
    }
  }
  await assert.rejects(clientPortalAccess.run(request("manager", { clientId: "client-a", action: "delete" })), { code: "invalid-argument" });
  await assert.rejects(clientPortalAccess.run(request("manager", { clientId: "missing-client", action: "issue" })), { code: "failed-precondition" });
  assert.deepEqual((await clientPortalAccess.run(request("manager", { clientId: "client-a", action: "get" }))).access, { state: "NONE" });

  const { access } = await clientPortalAccess.run(request("manager", { clientId: "client-a", action: "issue" }));
  assert.equal(access.state, "ACTIVE");
  assert.match(access.token, /^[A-Za-z0-9_-]{43}$/);
  const tokenHash = createHash("sha256").update(access.token).digest("hex");
  const stored = (await admin.doc(`${root}/clients/client-a/portalAccess/active`).get()).data();
  assert.equal(stored.tokenHash, tokenHash);
  assert.equal(JSON.stringify(stored).includes(access.token), false);
  assert.equal((await clientPortalAccess.run(request("manager", { clientId: "client-a", action: "get" }))).access.token, undefined);
  // Browsers, including the manager's, never read the link records directly.
  await assertFails(account("manager").firestore().doc(`${root}/clients/client-a/portalAccess/active`).get());
  await assertFails(account("manager").firestore().doc(`clientPortalTokenLookups/${tokenHash}`).get());

  // Before the manager releases a report the owner sees the schedule only.
  let portal = await publicClientPortalGet(access.token);
  assert.equal(portal.code, 200);
  assert.equal(portal.headers["Cache-Control"], "no-store, private");
  assert.equal(portal.body.portal.clientName, "Owner A");
  assert.deepEqual(portal.body.portal.properties, [{ id: "property", name: "Fixture Property" }]);
  assert.deepEqual(portal.body.portal.coming.map((visit) => visit.date), [today, later]);
  assert.deepEqual(portal.body.portal.coming.map((visit) => visit.serviceType), ["MOVE_IN_OUT", "STANDARD"]);
  assert.deepEqual(portal.body.portal.reports, []);
  assert.equal((await publicClientPortalGet(access.token, { job: "job" })).code, 404);
  assert.equal((await publicClientPortalGet(access.token, { job: "job", photo: "1" })).code, 404);

  await createClientReport.run(request("manager", { jobId: "job" }));
  // The report's own seven-day link expiring does not hide it from the portal.
  await runRef.collection("clientReportCapabilities").doc("active").update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
  portal = await publicClientPortalGet(access.token);
  assert.deepEqual(portal.body.portal.reports, [{ jobId: "job", propertyId: "property", propertyName: "Fixture Property", date: today, start: "09:00", serviceType: "POST_CONSTRUCTION" }]);
  const serialized = JSON.stringify(portal.body);
  for (const value of Object.values(accessPhoto)) assert.equal(serialized.includes(value), false);
  for (const secret of ["Private Cleaner", "4821", "777", "999", "manager-only", "owner-a@example.test", "private client note", "Other Owner Property", "job-b", "cleaner-a"]) {
    assert.equal(serialized.includes(secret), false, `portal leaked ${secret}`);
  }

  const report = await publicClientPortalGet(access.token, { job: "job" });
  assert.equal(report.code, 200);
  assert.equal(report.body.report.propertyName, "Fixture Property");
  assert.equal(report.body.report.serviceType, "POST_CONSTRUCTION");
  assert.equal(report.body.report.issueNotes, "A lamp bulb needs replacement.");
  for (const value of Object.values(accessPhoto)) assert.equal(JSON.stringify(report.body).includes(value), false);
  for (const secret of ["private access instructions", "private code", "internal manager note", "private guest", "Cleaner-facing instruction."]) {
    assert.equal(JSON.stringify(report.body).includes(secret), false, `report leaked ${secret}`);
  }
  const photo = await publicClientPortalGet(access.token, { job: "job", photo: "1" });
  assert.equal(photo.code, 200);
  assert.equal(photo.headers["Content-Type"], "image/jpeg");

  // A historical Job client snapshot cannot bypass the portal's current Property scope.
  const propertyRef = admin.doc(`${root}/properties/property`);
  for (const change of [{ clientId: "client-b" }, { clientId: "client-a", archivedAt: Timestamp.now() }]) {
    await propertyRef.update(change);
    assert.deepEqual((await publicClientPortalGet(access.token)).body.portal.reports, []);
    for (const parameters of [{ job: "job" }, { job: "job", photo: "1" }, { job: "job", photo: "1", thumb: "1" }]) {
      assert.equal((await publicClientPortalGet(access.token, parameters)).code, 404);
    }
  }
  await propertyRef.update({ clientId: "client-a", archivedAt: null });
  assert.equal((await publicClientPortalGet(access.token, { job: "job" })).code, 200);
  // A remembered direct URL cannot exceed the history window advertised by the portal.
  await admin.doc(`${root}/jobs/job`).update({ scheduledDate: "2020-01-01" });
  assert.equal((await publicClientPortalGet(access.token, { job: "job" })).code, 404);
  await admin.doc(`${root}/jobs/job`).update({ scheduledDate: today });

  // Another client's Job, an unknown Job and writes look like nothing is there.
  assert.equal((await publicClientPortalGet(access.token, { job: "job-b" })).code, 404);
  assert.equal((await publicClientPortalGet(access.token, { job: "job-b", photo: "1" })).code, 404);
  assert.equal((await publicClientPortalGet(access.token, { job: "missing" })).code, 404);
  assert.equal((await publicClientPortalGet(access.token, { job: "a/b" })).code, 404);
  assert.equal((await publicClientPortalGet(access.token, {}, "POST")).code, 405);
  assert.equal((await publicClientPortalGet("malformed")).code, 404);
  assert.equal((await publicClientPortalGet(Buffer.alloc(32, 7).toString("base64url"))).code, 404);

  // The manager turning the report off removes it from the portal.
  await revokeClientReport.run(request("manager", { jobId: "job" }));
  assert.deepEqual((await publicClientPortalGet(access.token)).body.portal.reports, []);
  assert.equal((await publicClientPortalGet(access.token, { job: "job" })).code, 410);

  // A new link turns the earlier one off; turning the link off closes the portal.
  const replaced = (await clientPortalAccess.run(request("manager", { clientId: "client-a", action: "issue" }))).access;
  assert.notEqual(replaced.token, access.token);
  assert.equal((await publicClientPortalGet(access.token)).code, 410);
  assert.equal((await publicClientPortalGet(replaced.token)).code, 200);
  assert.equal((await clientPortalAccess.run(request("manager", { clientId: "client-a", action: "revoke" }))).access.state, "REVOKED");
  assert.equal((await publicClientPortalGet(replaced.token)).code, 410);

  // An expired link and an archived client are closed too.
  const third = (await clientPortalAccess.run(request("manager", { clientId: "client-a", action: "issue" }))).access;
  await admin.doc(`${root}/clients/client-a`).update({ archivedAt: Timestamp.now() });
  assert.equal((await publicClientPortalGet(third.token)).code, 410);
  await admin.doc(`${root}/clients/client-a`).update({ archivedAt: null });
  assert.equal((await publicClientPortalGet(third.token)).code, 200);
  await admin.doc(`clientPortalTokenLookups/${createHash("sha256").update(third.token).digest("hex")}`).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
  assert.equal((await publicClientPortalGet(third.token)).code, 410);
});

test("public capability GET/response remains independent of auth and only updates its resolved offer", async () => {
  const token = Buffer.alloc(32, 7).toString("base64url");
  const job = admin.doc(`${root}/jobs/public-job`);
  await job.set({ schemaVersion: 2, operationalStatus: "OFFERED", assignedCleanerIds: [], propertyName: "Fixture Property", clientPrice: 200, cleanerPayout: 500 });
  await job.collection("offers").doc("cleaner").set({
    status: "PENDING", cleanerId: "cleaner", publicOfferTokenHash: createHash("sha256").update(token).digest("hex"),
    offeredCompensation: 125,
    publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 60_000),
  });
  async function http(method, query = {}, body = {}) {
    const response = { code: 200, set() { return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; } };
    await publicOffer({ method, query, body }, response);
    return response;
  }
  const beforeJob = (await job.get()).data();
  const loaded = await http("GET", { token });
  assert.equal(loaded.code, 200);
  assert.equal(loaded.body.offer.propertyName, "Fixture Property");
  assert.equal(loaded.body.offer.offeredCompensation, 125);
  assert.equal(loaded.body.offer.cleanerPayout, undefined);
  assert.equal(loaded.body.offer.clientPrice, undefined);
  assert.equal((await http("GET", { token: "invalid" })).code, 404);
  assert.equal((await http("POST", {}, { token, status: "INTERESTED" })).code, 200);
  assert.equal((await job.collection("offers").doc("cleaner").get()).data().status, "INTERESTED");
  const declineToken = Buffer.alloc(32, 8).toString("base64url");
  await job.collection("offers").doc("cleaner-decline").set({
    status: "PENDING",
    cleanerId: "cleaner-decline",
    publicOfferTokenHash: createHash("sha256").update(declineToken).digest("hex"),
    publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 60_000),
  });
  const offeredPay = { mode: "HOURLY", rateCents: 3125 };
  await job.collection("offers").doc("cleaner-decline").update({ offeredPay });
  const hourly = await http("GET", { token: declineToken });
  assert.deepEqual(hourly.body.offer.offeredPay, offeredPay);
  assert.equal(hourly.body.offer.offeredCompensation, undefined);
  assert.equal((await http("GET", { token })).body.offer.offeredPay, undefined);
  await assertFails(account("outsider").firestore().doc(`${job.path}/offers/cleaner-decline`).update({ offeredPay }));
  assert.equal((await http("POST", {}, { token: declineToken, status: "DECLINED" })).code, 200);
  assert.equal((await job.collection("offers").doc("cleaner-decline").get()).data().status, "DECLINED");
  assert.deepEqual((await job.get()).data(), beforeJob);
  assert.equal((await job.collection("assignments").get()).size, 0);
  await assertFails(account("outsider").firestore().doc(`${root}/jobs/public-job/offers/cleaner`).get());
  await assertSucceeds(account("manager").firestore()
    .doc(`${root}/jobs/public-job/offers/cleaner`).update({ offeredCompensation: 125 }));
  await assertFails(account("outsider").firestore()
    .doc(`${root}/jobs/public-job/offers/cleaner`).update({ offeredCompensation: 1 }));
});

test("current public Offer link acknowledges only its active Assignment without changing lifecycle", async () => {
  const token = Buffer.alloc(32, 9).toString("base64url");
  const job = admin.doc(`${root}/jobs/acknowledgment-job`);
  const offer = job.collection("offers").doc("offer-a");
  const assignment = job.collection("assignments").doc("assignment-a");
  await job.set({
    schemaVersion: 2,
    operationalStatus: "ASSIGNED",
    assignedCleanerIds: ["cleaner-a"],
    propertyName: "Fixture Property",
    clientPrice: 400,
    cleanerPayout: 250,
    notes: "Private manager note",
  });
  await offer.set({
    status: "INTERESTED",
    cleanerId: "cleaner-a",
    offeredCompensation: 125,
    publicOfferTokenHash: createHash("sha256").update(token).digest("hex"),
    publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 60_000),
  });
  await assignment.set({
    organizationId: org,
    jobId: job.id,
    cleanerId: "cleaner-a",
    sourceOfferId: offer.id,
    isActive: true,
    executionStatus: "ASSIGNED",
  });
  async function http(method, query = {}, body = {}) {
    const response = { code: 200, set() { return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; } };
    await publicOffer({ method, query, body }, response);
    return response;
  }

  const originalJob = (await job.get()).data();
  const originalOffer = (await offer.get()).data();
  const publicPage = await http("GET", { token });
  assert.equal(publicPage.code, 200);
  assert.deepEqual(publicPage.body.offer, {
    propertyName: "Fixture Property",
    scheduledDate: null,
    scheduledStart: null,
    status: "INTERESTED",
    preferredLanguage: "en",
    offeredCompensation: 125,
    assignmentAcknowledgment: "AWAITING_CONFIRMATION",
  });

  const acknowledged = await http("POST", {}, { token, action: "ACKNOWLEDGE_ASSIGNMENT" });
  assert.equal(acknowledged.code, 200);
  assert.deepEqual(acknowledged.body, { assignmentAcknowledgment: "CONFIRMED" });
  const confirmedAssignment = (await assignment.get()).data();
  assert.ok(confirmedAssignment.cleanerAcknowledgedAt instanceof Timestamp);
  assert.equal(confirmedAssignment.cleanerAcknowledgedOfferId, offer.id);
  assert.equal(confirmedAssignment.executionStatus, "ASSIGNED");
  assert.deepEqual((await job.get()).data(), originalJob);
  assert.deepEqual((await offer.get()).data(), originalOffer);

  const repeated = await http("POST", {}, { token, action: "ACKNOWLEDGE_ASSIGNMENT" });
  assert.equal(repeated.code, 200);
  assert.equal((await assignment.get()).data().cleanerAcknowledgedAt.toMillis(), confirmedAssignment.cleanerAcknowledgedAt.toMillis());
  const reloaded = await http("GET", { token });
  assert.equal(reloaded.body.offer.assignmentAcknowledgment, "CONFIRMED");
  await assertFails(account("manager").firestore().doc(assignment.path)
    .update({ cleanerAcknowledgedOfferId: "forged" }));
});

test("archived legacy and v2 Jobs deny public Offer reads, responses and acknowledgment without mutation", async () => {
  const fixtures = [
    { schemaVersion: 1, operationalStatus: "OFFERED", status: "PENDING" },
    { schemaVersion: 2, operationalStatus: "OFFERED", status: "PENDING" },
    { schemaVersion: 2, operationalStatus: "ASSIGNED", status: "INTERESTED" },
  ];
  for (const [index, fixture] of fixtures.entries()) {
    const token = Buffer.alloc(32, 20 + index).toString("base64url");
    const job = admin.doc(`${root}/jobs/archived-public-offer-${index}`);
    const offer = job.collection("offers").doc("offer-a");
    const assignment = job.collection("assignments").doc("assignment-a");
    await job.set({
      schemaVersion: fixture.schemaVersion,
      operationalStatus: fixture.operationalStatus,
      assignedCleanerIds: ["cleaner-a"],
      archivedAt: Timestamp.fromMillis(1),
    });
    await offer.set({
      status: fixture.status,
      cleanerId: "cleaner-a",
      publicOfferTokenHash: createHash("sha256").update(token).digest("hex"),
      publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 60_000),
    });
    await assignment.set({
      organizationId: org,
      jobId: job.id,
      cleanerId: "cleaner-a",
      sourceOfferId: offer.id,
      isActive: true,
      executionStatus: "ASSIGNED",
    });
    const before = await Promise.all([job.get(), offer.get(), assignment.get()]);

    for (const request of [
      { method: "GET", query: { token } },
      { method: "POST", body: { token, status: "INTERESTED" } },
      { method: "POST", body: { token, status: "DECLINED" } },
      { method: "POST", body: { token, action: "ACKNOWLEDGE_ASSIGNMENT" } },
    ]) {
      const response = { code: 200, set() { return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; } };
      await publicOffer(request, response);
      assert.equal(response.code, 410);
      assert.deepEqual(response.body, { error: "offer_unavailable" });
    }

    const after = await Promise.all([job.get(), offer.get(), assignment.get()]);
    for (let index = 0; index < before.length; index += 1) {
      assert.deepEqual(after[index].data(), before[index].data());
    }
  }
});

test("public Offer expiry and removed/replaced token lookup remain denied without mutation", async () => {
  const token = Buffer.alloc(32, 24).toString("base64url");
  const job = admin.doc(`${root}/jobs/expired-public-offer`);
  const offer = job.collection("offers").doc("offer-a");
  await job.set({ schemaVersion: 2, operationalStatus: "OFFERED" });
  await offer.set({
    status: "PENDING",
    publicOfferTokenHash: createHash("sha256").update(token).digest("hex"),
    publicOfferExpiresAt: Timestamp.fromMillis(1),
  });
  async function get() {
    const response = { code: 200, set() { return this; }, status(code) { this.code = code; return this; }, json(data) { this.body = data; return this; } };
    await publicOffer({ method: "GET", query: { token } }, response);
    return response;
  }
  const originalJob = (await job.get()).data();
  const originalOffer = (await offer.get()).data();
  const expired = await get();
  assert.equal(expired.code, 410);
  assert.deepEqual(expired.body, { error: "offer_expired" });
  assert.deepEqual((await offer.get()).data(), originalOffer);

  for (const tokenHash of [null, createHash("sha256").update("replacement").digest("hex")]) {
    await offer.update({ publicOfferTokenHash: tokenHash, publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 60_000) });
    const before = (await offer.get()).data();
    const unavailable = await get();
    assert.equal(unavailable.code, 404);
    assert.deepEqual(unavailable.body, { error: "offer_not_found" });
    assert.deepEqual((await offer.get()).data(), before);
  }
  assert.deepEqual((await job.get()).data(), originalJob);
});

async function syntheticOperationalOffer({ jobId, tokenByte, organizationId = org, assigned = false }) {
  const token = Buffer.alloc(32, tokenByte).toString("base64url");
  const job = admin.doc(`organizations/${organizationId}/jobs/${jobId}`);
  const offer = job.collection("offers").doc("offer-a");
  const assignment = job.collection("assignments").doc("assignment-a");
  await job.set({
    organizationId, schemaVersion: 2,
    operationalStatus: assigned ? "ASSIGNED" : "OFFERED",
    assignedCleanerIds: assigned ? ["cleaner-a"] : [],
    propertyName: "Synthetic Property", scheduledDate: "2026-10-01",
    clientPrice: 500, cleanerPayout: 250, notes: "Synthetic private manager content",
  });
  await offer.set({
    organizationId, cleanerId: "cleaner-a", cleanerName: "Synthetic Cleaner",
    status: assigned ? "INTERESTED" : "PENDING",
    publicOfferTokenHash: createHash("sha256").update(token).digest("hex"),
    publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 60_000),
  });
  if (assigned) await assignment.set({
    organizationId, jobId, cleanerId: "cleaner-a", cleanerNameSnapshot: "Synthetic Cleaner",
    sourceOfferId: offer.id, isActive: true, executionStatus: "ASSIGNED",
  });
  return { token, job, offer, assignment };
}

async function operationalOfferHttp(body) {
  const response = {
    code: 200, set() { return this; },
    status(code) { this.code = code; return this; },
    json(data) { this.body = data; return this; },
  };
  await publicOffer({ method: "POST", body }, response);
  return response;
}

test("operational notifications: first/repeated/concurrent public interest creates one durable event across five races", async () => {
  for (let repetition = 0; repetition < 5; repetition += 1) {
    const fixture = await syntheticOperationalOffer({ jobId: `interest-race-${repetition}`, tokenByte: 30 + repetition });
    const beforeJob = (await fixture.job.get()).data();
    const body = { token: fixture.token, status: "INTERESTED" };
    const concurrent = await Promise.all([operationalOfferHttp(body), operationalOfferHttp(body)]);
    assert.deepEqual(concurrent.map((result) => result.code), [200, 200]);
    assert.deepEqual(concurrent.map((result) => result.body.status), ["INTERESTED", "INTERESTED"]);
    const respondedAt = (await fixture.offer.get()).data().respondedAt.toMillis();
    assert.equal((await operationalOfferHttp(body)).code, 200);
    assert.equal((await fixture.offer.get()).data().respondedAt.toMillis(), respondedAt);
    const events = await fixture.job.collection("managerNotificationDeliveries").get();
    assert.equal(events.size, 1);
    assert.equal(events.docs[0].data().eventType, managerOperationalNotificationTypes.interest);
    const inboxItem = (await admin.doc(`${root}/managerNotificationInbox/${events.docs[0].id}`).get()).data();
    assert.equal(inboxItem.type, "CLEANER_INTERESTED");
    assert.equal(inboxItem.jobId, fixture.job.id);
    assert.equal(Object.hasOwn(inboxItem, "cleanerId"), false);
    assert.equal((await fixture.job.collection("assignments").get()).size, 0);
    assert.deepEqual((await fixture.job.get()).data(), beforeJob);
  }
});

test("operational notifications: reinviting the same Offer uses its fresh generation while legacy resets remain usable", async () => {
  const fixture = await syntheticOperationalOffer({ jobId: "reinvited-offer", tokenByte: 80 });
  await fixture.offer.update({ createdAt: Timestamp.fromMillis(1000) });
  assert.equal((await operationalOfferHttp({ token: fixture.token, status: "INTERESTED" })).code, 200);
  const firstEvents = await fixture.job.collection("managerNotificationDeliveries").get();
  assert.equal(firstEvents.size, 1);

  const replacement = Buffer.alloc(32, 81).toString("base64url");
  await fixture.offer.update({
    status: "PENDING", createdAt: Timestamp.fromMillis(2000), respondedAt: FieldValue.delete(),
    publicOfferTokenHash: createHash("sha256").update(replacement).digest("hex"),
  });
  const response = { token: replacement, status: "INTERESTED" };
  assert.equal((await operationalOfferHttp(response)).code, 200);
  assert.equal((await operationalOfferHttp(response)).code, 200);
  assert.equal((await fixture.offer.get()).data().status, "INTERESTED");
  const reinvitedEvents = await fixture.job.collection("managerNotificationDeliveries").get();
  assert.equal(reinvitedEvents.size, 2);
  assert.equal(new Set(reinvitedEvents.docs.map((event) => event.data().offerGeneration)).size, 2);
  assert.ok(reinvitedEvents.docs.some((event) => event.id === firstEvents.docs[0].id));

  const legacy = await readyOperationalEvent({ jobId: "reinvited-legacy-offer", tokenByte: 82 });
  const legacyReplacement = Buffer.alloc(32, 83).toString("base64url");
  await legacy.offer.update({
    status: "PENDING", respondedAt: FieldValue.delete(), createdAt: FieldValue.delete(),
    publicOfferTokenHash: createHash("sha256").update(legacyReplacement).digest("hex"),
  });
  const legacyResponse = { token: legacyReplacement, status: "INTERESTED" };
  assert.equal((await operationalOfferHttp(legacyResponse)).code, 200);
  assert.equal((await operationalOfferHttp(legacyResponse)).code, 200);
  assert.equal((await legacy.offer.get()).data().status, "INTERESTED");
  const legacyEvents = await legacy.job.collection("managerNotificationDeliveries").get();
  assert.equal(legacyEvents.size, 1);
  assert.equal(legacyEvents.docs[0].id, legacy.event.id);
});

test("operational notifications: declined, malformed, archived and other-organization public offers create no event", async () => {
  const declined = await syntheticOperationalOffer({ jobId: "declined-event", tokenByte: 40 });
  const declinedBody = { token: declined.token, status: "DECLINED" };
  assert.equal((await operationalOfferHttp(declinedBody)).code, 200);
  assert.equal((await operationalOfferHttp(declinedBody)).code, 200);
  assert.equal((await declined.offer.get()).data().status, "DECLINED");
  assert.equal((await declined.job.collection("managerNotificationDeliveries").get()).size, 0);

  assert.equal((await operationalOfferHttp({ token: "malformed", status: "INTERESTED" })).code, 400);
  const archived = await syntheticOperationalOffer({ jobId: "archived-event", tokenByte: 41 });
  await archived.job.update({ archivedAt: Timestamp.now() });
  assert.equal((await operationalOfferHttp({ token: archived.token, status: "INTERESTED" })).code, 410);
  assert.equal((await archived.offer.get()).data().status, "PENDING");
  assert.equal((await archived.job.collection("managerNotificationDeliveries").get()).size, 0);

  const crossOrg = await syntheticOperationalOffer({ jobId: "cross-org-event", tokenByte: 42, organizationId: "other" });
  const denied = await operationalOfferHttp({
    token: crossOrg.token, status: "INTERESTED", organizationId: "other", jobId: "cross-org-event",
  });
  assert.ok([404, 410].includes(denied.code));
  assert.equal((await crossOrg.offer.get()).data().status, "PENDING");
  assert.equal((await crossOrg.job.collection("managerNotificationDeliveries").get()).size, 0);
});

test("operational notifications: exact Assignment confirmation creates one event across five concurrent/repeated races", async () => {
  for (let repetition = 0; repetition < 5; repetition += 1) {
    const fixture = await syntheticOperationalOffer({
      jobId: `assignment-race-${repetition}`, tokenByte: 50 + repetition, assigned: true,
    });
    const beforeJob = (await fixture.job.get()).data();
    const beforeOffer = (await fixture.offer.get()).data();
    const body = { token: fixture.token, action: "ACKNOWLEDGE_ASSIGNMENT" };
    const concurrent = await Promise.all([operationalOfferHttp(body), operationalOfferHttp(body)]);
    assert.deepEqual(concurrent.map((result) => result.code), [200, 200]);
    assert.deepEqual(concurrent.map((result) => result.body.assignmentAcknowledgment), ["CONFIRMED", "CONFIRMED"]);
    const acknowledgedAt = (await fixture.assignment.get()).data().cleanerAcknowledgedAt.toMillis();
    assert.equal((await operationalOfferHttp(body)).code, 200);
    assert.equal((await fixture.assignment.get()).data().cleanerAcknowledgedAt.toMillis(), acknowledgedAt);
    const events = await fixture.job.collection("managerNotificationDeliveries").get();
    assert.equal(events.size, 1);
    assert.equal(events.docs[0].data().eventType, managerOperationalNotificationTypes.acknowledgment);
    assert.deepEqual((await fixture.job.get()).data(), beforeJob);
    assert.deepEqual((await fixture.offer.get()).data(), beforeOffer);
  }
});

async function seedOperationalDevice(id, overrides = {}) {
  const reference = admin.doc(`managerPushDevices/${id}`);
  await reference.set({
    organizationId: org, userId: "manager", active: true, language: "en",
    token: `synthetic-${id}-token-${"x".repeat(40)}`, ...overrides,
  });
  return reference;
}

async function readyOperationalEvent({ jobId, tokenByte, assigned = false }) {
  const fixture = await syntheticOperationalOffer({ jobId, tokenByte, assigned });
  const response = await operationalOfferHttp(assigned
    ? { token: fixture.token, action: "ACKNOWLEDGE_ASSIGNMENT" }
    : { token: fixture.token, status: "INTERESTED" });
  assert.equal(response.code, 200);
  const events = await functionDatabase.collection(`${fixture.job.path}/managerNotificationDeliveries`).get();
  assert.equal(events.size, 1);
  return { ...fixture, event: events.docs[0] };
}

function dispatchOperationalFixture(fixture, sendFcm) {
  return processManagerOperationalNotification({
    database: functionDatabase, deliveryReference: fixture.event.ref,
    organizationId: org, jobId: fixture.job.id, eventId: fixture.event.id, sendFcm,
  });
}

test("operational notifications: recipient selection excludes removed/inactive membership, other tenant and malformed tokens", async () => {
  await admin.doc(`${root}/members/removed-manager`).set({ role: "MANAGER", active: true });
  await seedOperationalDevice("eligible");
  await seedOperationalDevice("removed", { userId: "removed-manager" });
  await admin.doc(`${root}/members/removed-manager`).delete();
  await seedOperationalDevice("inactive-member", { userId: "inactive" });
  await seedOperationalDevice("cleaner-role", { userId: "cleaner" });
  await seedOperationalDevice("other-tenant", { organizationId: "other", userId: "other-manager" });
  await seedOperationalDevice("inactive-device", { active: false });
  await seedOperationalDevice("missing-token", { token: null });
  await seedOperationalDevice("short-token", { token: "short" });
  await seedOperationalDevice("oversized-token", { token: "x".repeat(4097) });
  await seedOperationalDevice("whitespace-token", { token: " ".repeat(32) });
  await seedOperationalDevice("control-token", { token: `${"x".repeat(40)}\u0000` });
  await seedOperationalDevice("malformed-user", { userId: "manager/forged" });
  const eligible = await loadEligibleManagerPushDevices(functionDatabase, org);
  assert.deepEqual(eligible.map((snapshot) => snapshot.id), ["eligible"]);
  await admin.doc(`${root}/members/manager`).delete();
  assert.equal((await loadEligibleManagerPushDevices(functionDatabase, org)).length, 0);
});

test("operational notifications: mixed healthy/stale manager devices preserve acceptance and invalidate only conclusive stale token", async () => {
  const fixture = await readyOperationalEvent({ jobId: "mixed-operational-event", tokenByte: 60 });
  const healthy = await seedOperationalDevice("a-healthy");
  const stale = await seedOperationalDevice("b-stale");
  const uncertain = await seedOperationalDevice("c-uncertain");
  let messages;
  const outcome = await dispatchOperationalFixture(fixture, async (batch) => {
    messages = batch;
    return { successCount: 1, failureCount: 2, responses: [
      { success: true, messageId: "synthetic-accepted-message" },
      { success: false, error: { code: "messaging/registration-token-not-registered" } },
      { success: false, error: { code: "messaging/server-unavailable" } },
    ] };
  });
  assert.equal(messages.length, 3);
  assert.deepEqual(Object.keys(messages[0].data).sort(), ["body", "eventId", "eventType", "link", "title"]);
  assert.equal(messages[0].data.eventType, managerOperationalNotificationTypes.interest);
  assert.equal(messages[0].data.link, "/");
  assert.equal(JSON.stringify(messages).includes("Synthetic private manager content"), false);
  assert.equal(outcome.deliveryStatus, "PARTIAL");
  assert.equal(outcome.acceptedByFcmDevices, 1);
  assert.equal(outcome.failedDevices, 2);
  assert.equal(outcome.unknownDevices, 1);
  assert.equal(outcome.invalidated, 1);
  assert.equal((await healthy.get()).data().active, true);
  assert.equal((await stale.get()).data().active, false);
  assert.equal((await uncertain.get()).data().active, true);
  const persisted = (await fixture.event.ref.get()).data();
  assert.equal(persisted.deliveryStatus, "PARTIAL");
  assert.equal(persisted.acceptedByFcmDevices, 1);
  assert.equal(persisted.token, undefined);
  assert.equal(persisted.title, undefined);
  assert.equal((await fixture.offer.get()).data().status, "INTERESTED");
});

test("operational notifications: token refreshed while send is in flight remains active after old-token rejection", async () => {
  const fixture = await readyOperationalEvent({ jobId: "refreshed-token-event", tokenByte: 61 });
  const registration = await seedOperationalDevice("refresh-during-send");
  const refreshedToken = `synthetic-new-token-${"n".repeat(40)}`;
  const outcome = await dispatchOperationalFixture(fixture, async (messages) => {
    assert.equal(messages.length, 1);
    assert.notEqual(messages[0].token, refreshedToken);
    await registration.update({ token: refreshedToken, active: true });
    return { successCount: 0, failureCount: 1, responses: [
      { success: false, error: { code: "messaging/invalid-registration-token" } },
    ] };
  });
  assert.equal(outcome.deliveryStatus, "FAILED");
  assert.equal(outcome.invalidated, 0);
  assert.equal((await registration.get()).data().active, true);
  assert.equal((await registration.get()).data().token, refreshedToken);
  assert.equal((await fixture.offer.get()).data().status, "INTERESTED");
});

test("operational notifications: five concurrent/redelivered trigger races each claim and send once", async () => {
  await seedOperationalDevice("race-eligible");
  let sends = 0;
  for (let repetition = 0; repetition < 5; repetition += 1) {
    const fixture = await readyOperationalEvent({ jobId: `dispatch-race-${repetition}`, tokenByte: 65 + repetition });
    const send = async (messages) => {
      sends += 1;
      assert.equal(messages.length, 1);
      return { successCount: 1, failureCount: 0, responses: [
        { success: true, messageId: `synthetic-accepted-${repetition}` },
      ] };
    };
    const concurrent = await Promise.all([
      dispatchOperationalFixture(fixture, send), dispatchOperationalFixture(fixture, send),
    ]);
    assert.equal(concurrent.filter((result) => result.deliveryStatus === "FCM_ACCEPTED").length, 1);
    assert.equal(concurrent.filter((result) => result.skipped).length, 1);
    assert.ok((await dispatchOperationalFixture(fixture, send)).skipped);
    assert.equal(sends, repetition + 1);
    assert.equal((await fixture.event.ref.get()).data().deliveryStatus, "FCM_ACCEPTED");
  }
});

test("operational notifications: provider uncertainty cannot roll back interest or Assignment acknowledgment and is never retried", async () => {
  await seedOperationalDevice("provider-failure-device");
  let sends = 0;
  for (const assigned of [false, true]) {
    const fixture = await readyOperationalEvent({
      jobId: assigned ? "ack-failure-event" : "interest-failure-event", tokenByte: assigned ? 71 : 70, assigned,
    });
    const beforeJob = (await fixture.job.get()).data();
    const beforeOffer = (await fixture.offer.get()).data();
    const beforeAssignment = assigned ? (await fixture.assignment.get()).data() : null;
    const send = async () => {
      sends += 1;
      throw Object.assign(new Error("Synthetic ambiguous provider failure"), { code: "messaging/network-error" });
    };
    const outcome = await dispatchOperationalFixture(fixture, send);
    assert.equal(outcome.deliveryStatus, "UNKNOWN");
    assert.equal(outcome.failureCode, "messaging/network-error");
    assert.ok((await dispatchOperationalFixture(fixture, send)).skipped);
    assert.deepEqual((await fixture.job.get()).data(), beforeJob);
    assert.deepEqual((await fixture.offer.get()).data(), beforeOffer);
    if (assigned) assert.deepEqual((await fixture.assignment.get()).data(), beforeAssignment);
    assert.equal((await fixture.event.ref.get()).data().deliveryStatus, "UNKNOWN");
  }
  assert.equal(sends, 2);
});

test("operational notifications: no eligible manager device produces a durable no-target outcome without affecting interest", async () => {
  const fixture = await readyOperationalEvent({ jobId: "no-target-event", tokenByte: 72 });
  let sends = 0;
  const outcome = await dispatchOperationalFixture(fixture, async () => { sends += 1; });
  assert.equal(outcome.deliveryStatus, "NO_ACTIVE_DEVICES");
  assert.equal(outcome.targetDeviceCount, 0);
  assert.equal((await fixture.event.ref.get()).data().deliveryStatus, "NO_ACTIVE_DEVICES");
  assert.equal((await fixture.offer.get()).data().status, "INTERESTED");
  assert.equal(sends, 0);
});

test("operational notifications: committed checklist READY survives mixed provider failure and redelivery sends once", async () => {
  await seedEligibleChecklistJob();
  const issued = await issueChecklistCapability.run(request("manager", { jobId: "job", cleanerId: "cleaner-a" }));
  await saveRequiredChecklistPhoto(issued.token);
  assert.equal((await publicChecklistSave({
    token: issued.token, mutationId: "notification-checklist-draft", baseRevision: 0,
    changes: await completeChecklistAnswers(),
  })).code, 200);
  const handoff = {
    token: issued.token, action: "READY_FOR_REVIEW", submissionId: "notification-review-submit", baseRevision: 1,
  };
  assert.equal((await publicChecklistSave(handoff)).code, 200);
  assert.equal((await publicChecklistSave(handoff)).code, 200);
  const eventCollection = functionDatabase.collection(`${root}/jobs/job/checklistRuns/initial/managerNotificationDeliveries`);
  const events = await eventCollection.get();
  assert.equal(events.size, 1);
  const event = events.docs[0];
  const healthy = await seedOperationalDevice("a-checklist-healthy");
  const stale = await seedOperationalDevice("b-checklist-stale");
  let sends = 0;
  const dispatch = () => processChecklistReviewNotification({
    database: functionDatabase, deliveryReference: event.ref, deliveryData: event.data(),
    organizationId: org, jobId: "job", runId: "initial", eventId: event.id,
    loadManagerDevices: (organizationId) => loadEligibleManagerPushDevices(functionDatabase, organizationId),
    sendFcm: async () => {
      sends += 1;
      return { successCount: 1, failureCount: 1, responses: [
        { success: true, messageId: "synthetic-checklist-accepted" },
        { success: false, error: { code: "messaging/registration-token-not-registered" } },
      ] };
    },
  });
  const results = await Promise.all([dispatch(), dispatch()]);
  assert.equal(results.filter((result) => result.deliveryStatus === "PARTIAL").length, 1);
  assert.equal(results.filter((result) => result.skipped).length, 1);
  assert.ok((await dispatch()).skipped);
  assert.equal(sends, 1);
  assert.equal((await healthy.get()).data().active, true);
  assert.equal((await stale.get()).data().active, false);
  const run = (await admin.doc(`${root}/jobs/job/checklistRuns/initial`).get()).data();
  assert.equal(run.status, "READY_FOR_REVIEW");
  assert.equal((await event.ref.get()).data().deliveryStatus, "PARTIAL");
  const inbox = await admin.collection(`${root}/managerNotificationInbox`).get();
  assert.equal(inbox.size, 1);
  const inboxItem = inbox.docs[0].data();
  assert.deepEqual([inboxItem.eventId, inboxItem.type, inboxItem.jobId, inboxItem.runId], [
    event.id, "CHECKLIST_READY_FOR_REVIEW", "job", "initial",
  ]);
  assert.equal((await publicChecklistGet(issued.token)).body.checklist.status, "READY_FOR_REVIEW");
});


async function seedSpotJob(id, { legacy = false, count = 1, cleanerIds = ["alpha", "beta"] } = {}) {
  const job = admin.doc(`${root}/jobs/${id}`);
  const batch = admin.batch();
  batch.set(job, {
    schemaVersion: 2, organizationId: org, operationalStatus: "OFFERED", assignedCleanerIds: [],
    offerDistributionMode: "FIRST_ACCEPT_WINS", requiredCleanerCount: count, checklistContextRevision: 0,
    ...(!legacy && { automaticOfferBatch: { version: 2, capacity: count, openingContextRevision: 0, currentContextRevision: 0 } }),
  });
  for (const cleanerId of cleanerIds) {
    batch.set(admin.doc(`${root}/cleaners/${cleanerId}`), { organizationId: org, name: "Demo", active: true });
    batch.set(admin.doc(`${root}/members/user-${cleanerId}`), {
      role: "CLEANER", active: true, organizationId: org, cleanerId, sessionId: "demo-session",
    });
    batch.set(job.collection("offers").doc(cleanerId), {
      organizationId: org, jobId: id, cleanerId, cleanerName: "Demo", offerDistributionMode: "FIRST_ACCEPT_WINS",
      offeredChecklistContextRevision: 0, status: "PENDING", ...(!legacy && { automaticOfferBatchVersion: 2 }),
      publicOfferExpiresAt: Timestamp.fromMillis(Date.now() + 3600000),
    });
  }
  await batch.commit();
  return job;
}

function acceptSpot(jobId, cleanerId) {
  const auth = request(`user-${cleanerId}`, { jobId, status: "ACCEPTED", scheduleRevision: 0 });
  auth.auth.token.cleanerHub = { organizationId: org, cleanerId, sessionId: "demo-session" };
  return respondToMyOffer.run(auth);
}

const setSpots = (job, count) => setJobCleanerSpots.run(request("manager", { jobId: job.id, count }));

test("spot count authorizes manager in the transaction and keeps automatic capacity server-owned", async () => {
  const job = await seedSpotJob("spot-scope");
  for (const uid of ["inactive", "cleaner", "other-manager"]) {
    await assert.rejects(setJobCleanerSpots.run(request(uid, { jobId: job.id, count: 2 })), { code: "permission-denied" });
  }
  await assert.rejects(setJobCleanerSpots.run(request(null, { jobId: job.id, count: 2 })), { code: "unauthenticated" });
  await assert.rejects(setJobCleanerSpots.run(request("anonymous-member", { jobId: job.id, count: 2 }, true)), { code: "unauthenticated" });
  await assert.rejects(setJobCleanerSpots.run(request("manager", { jobId: job.id, count: 2, organizationId: "other" })), { code: "invalid-argument" });
  const browser = account("manager").firestore().doc(job.path);
  await assertFails(browser.update({ requiredCleanerCount: 2, "automaticOfferBatch.capacity": 2 }));
  await setSpots(job, 2);
  const after = await job.get();
  assert.equal(after.get("requiredCleanerCount"), 2);
  assert.equal(after.get("automaticOfferBatch.capacity"), 2);
  await assertSucceeds(account("manager").firestore().doc(`${job.path}/offers/alpha`).update({
    publicOfferTokenHash: "b".repeat(64),
  }));
  await setSpots(job, 2);
  assert.equal((await job.get()).updateTime.toMillis(), after.updateTime.toMillis());
  for (const patch of [{ archivedAt: new Date() }, { operationalStatus: "IN_PROGRESS" }, { operationalStatus: "COMPLETED" },
    { payoutIdsByCleaner: { alpha: "frozen" } }, { organizationId: "other" }]) {
    await job.set({ ...after.data(), ...patch });
    await assert.rejects(setSpots(job, 3), { code: "failed-precondition" });
  }
});

for (const legacy of [false, true]) {
  test(`spot count reopens a filled ${legacy ? "legacy" : "versioned"} batch, preserves winner replay and fills again`, async () => {
    const job = await seedSpotJob("spot-refill", { legacy, cleanerIds: ["alpha", "beta", "gamma"] });
    assert.equal((await acceptSpot(job.id, "alpha")).state, "assigned");
    assert.equal((await acceptSpot(job.id, "beta")).state, "already-taken");
    await setSpots(job, 2);
    assert.equal((await acceptSpot(job.id, "alpha")).state, "assigned");
    const results = await Promise.all([acceptSpot(job.id, "beta"), acceptSpot(job.id, "gamma")]);
    assert.deepEqual(results.map(r => r.state).sort(), ["already-taken", "assigned"]);
    const full = (await job.get()).data();
    assert.equal(full.assignedCleanerIds[0], "alpha");
    assert.equal(full.assignedCleanerIds.length, 2);
    assert.equal(full.automaticOfferBatch.capacity, 2);
    assert.equal(full.automaticOfferBatch.currentContextRevision, 2);
    assert.ok(full.offerDistributionClosedAt);
    await assert.rejects(setSpots(job, 1), { code: "failed-precondition" });
    // The first one-spot fill reports only its confirmation; the two-spot fill reports "all spots filled".
    if (!legacy) assert.equal((await job.collection("managerNotificationDeliveries")
      .where("eventType", "==", "AUTO_OFFER_BATCH_FILLED").get()).size, 1);
  });
}

test("spot count shrinking to a confirmed roster closes all other pending invitations without changing their responses", async () => {
  const job = await seedSpotJob("spot-shrink", { count: 3 });
  assert.equal((await acceptSpot(job.id, "alpha")).state, "assigned");
  await setSpots(job, 1);
  const after = (await job.get()).data();
  assert.equal(after.automaticOfferBatch.capacity, 1);
  assert.ok(after.offerDistributionClosedAt);
  assert.equal((await job.collection("offers").doc("beta").get()).get("status"), "PENDING");
  assert.equal((await acceptSpot(job.id, "beta")).state, "already-taken");
  await setSpots(job, 2);
  assert.equal((await acceptSpot(job.id, "beta")).state, "assigned");
});

test("spot count reopens with the manager's reserved assignment intact", async () => {
  const job = await seedSpotJob("spot-reserve", { count: 3, cleanerIds: ["alpha", "beta"] });
  await job.collection("assignments").doc("reserved").set({
    organizationId: org, jobId: job.id, cleanerId: "alpha", isActive: true, source: "MANAGER_DIRECT",
  });
  await job.update({ operationalStatus: "ASSIGNED", assignedCleanerIds: ["alpha"], checklistContextRevision: 1,
    offerDistributionClosedAt: Timestamp.now() });
  await setSpots(job, 1);
  assert.equal((await acceptSpot(job.id, "beta")).state, "already-taken");
  await setSpots(job, 2);
  assert.equal((await acceptSpot(job.id, "beta")).state, "assigned");
  assert.deepEqual((await job.get()).get("assignedCleanerIds"), ["alpha", "beta"]);
  assert.equal((await job.collection("assignments").doc("reserved").get()).get("isActive"), true);

  await setSpots(job, 3);
  await admin.doc(`${root}/cleaners/extra`).set({ organizationId: org, name: "Demo", active: true });
  const { createAutomaticJobOffersForManager } = await import("../functions/src/managerAutomaticOffers.js");
  const result = await createAutomaticJobOffersForManager(functionDatabase, {
    organizationId: org, jobId: job.id, actorUid: "manager", cleanerIds: ["extra"],
  });
  assert.equal(result.count, 1);
  assert.equal((await job.collection("offers").doc("extra").get()).get("offeredChecklistContextRevision"), 0);
});
