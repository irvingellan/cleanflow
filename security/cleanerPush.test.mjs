import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { serverTimestamp } from "firebase/firestore";
import { cleanerPushDisplay } from "../src/features/notifications/cleanerPushBinding.js";

for (const [name, expected] of Object.entries({
  GCLOUD_PROJECT: "demo-cleanflow",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:18180",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:19180",
})) assert.equal(process.env[name], expected, `Cleaner push security tests require local ${name}`);
process.env.AUTOMATIC_OFFERS_MODE = "enabled";
process.env.CLEANER_PUSH_MODE = "enabled";

const { initializeApp } = await import("firebase-admin/app");
initializeApp({ projectId: "demo-cleanflow" });
const {
  assignCleanerDirectly, confirmMyVisit, createAutomaticJobOffers, deactivateCleanerPushDevice, getCleanerPushDeviceStatus,
  issueCleanerAccessCode, listNotificationInbox, openNotificationInboxItem, redeemCleanerAccessCode,
  registerCleanerPushDevice, rescheduleJob, respondToMyOffer, revokeCleanerHubAccess,
} = await import("../functions/src/index.js");
// index.js only declares Functions; the Functions Admin app starts with the runtime module.
await import("../functions/src/runtime/firebase.js");
const { processCleanerNotification } = await import("../functions/src/cleanerPushDelivery.js");
const { cleanerPushPilotApprovalReference } = await import("../functions/src/cleanerPushPilot.js");
const { deactivateCleanerDevice, registerCleanerDevice } = await import("../functions/src/cleanerPushDevices.js");
const { cleanerAccountUid } = await import("../functions/src/cleanerHubAccess.js");
const { recordCleanerJobInboxEvents, recordCleanerOfferInboxEvent } = await import("../functions/src/cleanerNotificationEvents.js");
const { getFirestore, Timestamp } = createRequire(new URL("../functions/src/index.js", import.meta.url))("firebase-admin/firestore");
const functionDatabase = getFirestore();

const organizationId = "cleanflow-demo";
const root = `organizations/${organizationId}`;
const cleanerA = "synthetic-cleaner-a";
const cleanerB = "synthetic-cleaner-b";
const installationA = {
  deviceId: "synthetic-cleaner-installation-android",
  token: "synthetic-never-sent-registration-token-android",
  platform: "android", permission: "granted", language: "pt",
};
const installationB = {
  deviceId: "synthetic-cleaner-installation-ios-pwa",
  token: "synthetic-never-sent-registration-token-ios-pwa",
  platform: "ios-pwa", permission: "granted", language: "en",
};
let environment;

const manager = (data) => ({ auth: { uid: "synthetic-manager", token: { firebase: { sign_in_provider: "password" } } }, data });
const cleaner = (auth, data) => ({ auth, data });
const ownPath = (auth) => `${root}/cleanerPushAccounts/${auth.uid}/devices/${auth.token.cleanerHub.sessionId}`;
const claimPath = (collection, value) => `${collection}/${createHash("sha256").update(value).digest("hex")}`;

async function link(cleanerId, additionalDevice = false) {
  const { code } = await issueCleanerAccessCode.run(manager({ cleanerId, additionalDevice }));
  const { token } = await redeemCleanerAccessCode.run({ data: { code } });
  const jwt = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
  return { uid: jwt.uid, token: { firebase: { sign_in_provider: "custom" }, cleanerHub: jwt.claims.cleanerHub } };
}

const register = (auth, data) => registerCleanerPushDevice.run(cleaner(auth, data));
const status = (auth, { deviceId }) => getCleanerPushDeviceStatus.run(cleaner(auth, { deviceId }));
const deactivate = (auth, { deviceId, token }, { registrationRevision }, reason = "SIGNED_OUT") =>
  deactivateCleanerPushDevice.run(cleaner(auth, { deviceId, token, registrationRevision, reason }));

const jobReference = (jobId) => functionDatabase.doc(`${root}/jobs/${jobId}`);
const inboxReference = (cleanerId) => functionDatabase.collection(`${root}/cleanerNotificationInboxes/${cleanerId}/items`);
const receiptReference = (eventId) => functionDatabase.doc(`${root}/cleanerNotificationDeliveries/${eventId}`);
const open = (auth, id) => openNotificationInboxItem.run(cleaner(auth, { role: "CLEANER", id }));
const list = (auth) => listNotificationInbox.run(cleaner(auth, { role: "CLEANER" }));
const dispatch = (cleanerId, eventId, sendFcm, org = organizationId, mode = "enabled") => processCleanerNotification({
  database: functionDatabase, organizationId: org, cleanerId, eventId, sendFcm, mode,
});

async function createJob(jobId) {
  const job = jobReference(jobId);
  await job.set({
    organizationId, schemaVersion: 2, propertyName: "Synthetic property marker",
    operationalStatus: "UNASSIGNED", assignedCleanerIds: [], checklistContextRevision: 0,
    scheduledDate: "2026-11-18", scheduledStart: "10:30",
  });
  return job;
}

async function assignAndRecord(jobId, cleanerId) {
  const job = await createJob(jobId);
  const before = await job.get();
  await assignCleanerDirectly.run(manager({ jobId, cleanerId }));
  const after = await job.get();
  const payload = { organizationId, jobId, before, after, eventId: `synthetic-assign-${jobId}` };
  assert.equal(await recordCleanerJobInboxEvents(functionDatabase, payload), 1);
  assert.equal(await recordCleanerJobInboxEvents(functionDatabase, payload), 0);
  const snapshot = await functionDatabase.collection(`${root}/cleanerNotificationInboxes/${cleanerId}/items`).where("jobId", "==", jobId).get();
  assert.equal(snapshot.size, 1);
  return snapshot.docs[0];
}

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-cleanflow",
    firestore: { host: "127.0.0.1", port: 18180, rules: await readFile("firestore.rules", "utf8") },
  });
});
after(async () => { await environment?.cleanup(); });
beforeEach(async () => {
  await environment.clearFirestore();
  await fetch("http://127.0.0.1:19180/emulator/v1/projects/demo-cleanflow/accounts", { method: "DELETE" });
  await Promise.all([
    functionDatabase.doc(`${root}/members/synthetic-manager`).set({ active: true, role: "MANAGER" }),
    functionDatabase.doc(`${root}/cleaners/${cleanerA}`).set({ active: true, name: "Synthetic A", organizationId }),
    functionDatabase.doc(`${root}/cleaners/${cleanerB}`).set({ active: true, name: "Synthetic B", organizationId }),
  ]);
});

test("additional-device Hub sessions coexist, enrollment paths are private, and stale cleanup is exact", async () => {
  const firstAuth = await link(cleanerA);
  const secondAuth = await link(cleanerA, true);
  assert.equal(firstAuth.uid, secondAuth.uid);
  assert.notEqual(firstAuth.token.cleanerHub.sessionId, secondAuth.token.cleanerHub.sessionId);
  await assert.rejects(registerCleanerPushDevice.run(manager(installationA)), { code: "permission-denied" });
  await assert.rejects(register({ ...firstAuth, token: {
    ...firstAuth.token, cleanerHub: { ...firstAuth.token.cleanerHub, organizationId: "other-synthetic-org" },
  } }, installationA), { code: "permission-denied" });
  const first = await register(firstAuth, installationA);
  const second = await register(secondAuth, installationB);
  assert.notEqual(first.bindingId, second.bindingId);
  assert.deepEqual(await register(firstAuth, installationA), first);
  const client = environment.authenticatedContext(firstAuth.uid, firstAuth.token).firestore();
  const managerClient = environment.authenticatedContext("synthetic-manager", manager({}).auth.token).firestore();
  for (const db of [client, managerClient]) {
    for (const path of [
      ownPath(firstAuth), ownPath(secondAuth), claimPath("cleanerPushTokenClaims", installationA.token),
      claimPath("cleanerPushInstallationClaims", installationA.deviceId),
    ]) {
      await assertFails(db.doc(path).get());
      await assertFails(db.doc(path).update({ active: false }));
    }
  }

  const rotated = { ...installationA, token: `${installationA.token}-rotated` };
  const next = await register(firstAuth, rotated);
  assert.equal(next.registrationRevision, first.registrationRevision + 1);
  assert.deepEqual(await deactivate(firstAuth, installationA, first), { deactivated: false });
  assert.deepEqual(await status(firstAuth, installationA), { state: "active", registrationRevision: next.registrationRevision });
  assert.deepEqual(await deactivateCleanerPushDevice.run(cleaner(firstAuth, {
    deviceId: rotated.deviceId, registrationRevision: next.registrationRevision, reason: "PERMISSION_REVOKED",
  })), { deactivated: true });
  assert.deepEqual(await status(firstAuth, installationA), { state: "permission-revoked", registrationRevision: next.registrationRevision });
  assert.deepEqual(await status(secondAuth, installationB), { state: "active", registrationRevision: second.registrationRevision });

  const otherAuth = await link(cleanerB);
  const switched = { ...installationB, token: `${installationB.token}-new-account` };
  const switchedRegistration = await register(otherAuth, switched);
  assert.deepEqual(await status(secondAuth, installationB), { state: "superseded", registrationRevision: second.registrationRevision });
  await deactivate(secondAuth, installationB, second);
  assert.deepEqual(await status(otherAuth, switched), { state: "active", registrationRevision: 1 });

  const oldOwnerEvent = await assignAndRecord("synthetic-switch-old-owner", cleanerA);
  const newOwnerEvent = await assignAndRecord("synthetic-switch-new-owner", cleanerB);
  const batches = [];
  const provider = async (messages) => {
    batches.push(messages);
    return { responses: [{ success: true, messageId: "synthetic-switch-accepted" }], successCount: 1, failureCount: 0 };
  };
  assert.deepEqual(await dispatch(cleanerA, oldOwnerEvent.id, provider), { skipped: "NO_ACTIVE_DEVICES" });
  assert.deepEqual(await dispatch(cleanerB, newOwnerEvent.id, provider), {
    deliveryStatus: "FCM_ACCEPTED", targetDeviceCount: 1, acceptedByFcmDevices: 1,
    rejectedDevices: 0, unknownDevices: 0, invalidated: 0,
    invalidDeviceCleanupFailed: false, auditRecorded: true,
  });
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].map(({ token, data }) => [token, data.cleanerBindingId]),
    [[switched.token, switchedRegistration.bindingId]]);
  assert.deepEqual(await open(otherAuth, oldOwnerEvent.id), { state: "unavailable", destination: null });
  assert.equal(cleanerPushDisplay({ data: batches[0][0].data }, { bindingId: second.bindingId }), null);

  await revokeCleanerHubAccess.run(manager({ cleanerId: cleanerA }));
  for (const auth of [firstAuth, secondAuth]) {
    await assert.rejects(status(auth, installationA), { code: "permission-denied" });
    await assert.rejects(register(auth, installationA), { code: "permission-denied" });
  }
});

test("a real Inbox event fans out only to authorized current sessions through an injected transport, once", async () => {
  const firstAuth = await link(cleanerA);
  const secondAuth = await link(cleanerA, true);
  const otherAuth = await link(cleanerB);
  const first = await register(firstAuth, installationA);
  const second = await register(secondAuth, installationB);
  await register(otherAuth, { ...installationB, deviceId: "synthetic-other-cleaner-install", token: `${installationB.token}-other` });
  const event = await assignAndRecord("synthetic-job-with-inbox", cleanerA);
  const calls = [];
  const sendFcm = async (messages) => {
    calls.push(messages);
    return {
      responses: [
        { success: false, error: { code: "messaging/registration-token-not-registered" } },
        { success: true, messageId: "synthetic-accepted" },
      ],
      successCount: 1, failureCount: 1,
    };
  };
  const dispatch = () => processCleanerNotification({
    database: functionDatabase, organizationId, cleanerId: cleanerA, eventId: event.id, sendFcm, mode: "enabled",
  });
  await Promise.all([dispatch(), dispatch()]);
  await dispatch();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].map((message) => [message.token, message.data.cleanerBindingId]), [
    [installationA.token, first.bindingId], [installationB.token, second.bindingId],
  ]);
  for (const { data, notification } of calls[0]) {
    assert.equal(notification, undefined);
    assert.equal(data.link, "/agenda");
    assert.equal(data.eventId, event.id);
    assert.doesNotMatch(JSON.stringify(data), /synthetic-job-with-inbox|Synthetic property marker|synthetic-cleaner/);
  }
  assert.deepEqual(await status(firstAuth, installationA), { state: "invalidated", registrationRevision: first.registrationRevision });
  assert.deepEqual(await status(secondAuth, installationB), { state: "active", registrationRevision: second.registrationRevision });
  await assert.rejects(register(firstAuth, installationA), {
    code: "failed-precondition", details: { reason: "fcm-token-invalidated" },
  });
  const renewed = { ...installationA, token: `${installationA.token}-renewed` };
  const replacement = await register(firstAuth, renewed);
  assert.equal(replacement.registrationRevision, first.registrationRevision + 1);
  assert.notEqual(replacement.bindingId, first.bindingId);
  assert.deepEqual(await status(firstAuth, renewed), { state: "active", registrationRevision: replacement.registrationRevision });
  assert.deepEqual(await status(secondAuth, installationB), { state: "active", registrationRevision: second.registrationRevision });
  const receipt = functionDatabase.doc(`${root}/cleanerNotificationDeliveries/${event.id}`);
  const result = (await receipt.get()).data();
  assert.deepEqual([result.deliveryStatus, result.targetDeviceCount, result.acceptedByFcmDevices, result.rejectedDevices, result.unknownDevices],
    ["PARTIAL", 2, 1, 1, 0]);
  assert.doesNotMatch(JSON.stringify(result), /never-sent-registration-token|synthetic-accepted/);
  assert.equal((await event.ref.get()).data().processingState, "STORED");
  const client = environment.authenticatedContext(firstAuth.uid, firstAuth.token).firestore();
  await assertFails(client.doc(receipt.path).get());

  await revokeCleanerHubAccess.run(manager({ cleanerId: cleanerA }));
  const afterRevoke = await assignAndRecord("synthetic-job-after-access-ended", cleanerA);
  assert.deepEqual(await processCleanerNotification({
    database: functionDatabase, organizationId, cleanerId: cleanerA, eventId: afterRevoke.id, sendFcm, mode: "enabled",
  }), { skipped: "RECIPIENT_INELIGIBLE" });
  assert.equal(calls.length, 1);
  assert.equal((await afterRevoke.ref.get()).data().processingState, "STORED");
});


test("an extended automatic invitation keeps frozen personal and house terms out of push and lockscreen content", async () => {
  const account = await link(cleanerB);
  const registration = await register(account, installationB);
  const job = await createJob("synthetic-fixed-extension");
  await job.update({ requiredCleanerCount: 2, cleanerPayout: 243.57 });
  await createAutomaticJobOffers.run(manager({ jobId: job.id, cleanerIds: [cleanerA] }));
  await createAutomaticJobOffers.run(manager({ jobId: job.id, cleanerIds: [cleanerB] }));
  const after = await job.collection("offers").doc(cleanerB).get();
  assert.deepEqual([after.get("offeredCompensation"), after.get("offeredFirstSlotExtraCents"), after.get("fixedHousePay")],
    [121.78, 1, { totalCents: 24357, teamSize: 2 }]);
  const args = { organizationId, jobId: job.id, offerId: cleanerB, after };
  assert.equal(await recordCleanerOfferInboxEvent(functionDatabase, args), 1);
  assert.equal(await recordCleanerOfferInboxEvent(functionDatabase, args), 0);
  const [event] = (await inboxReference(cleanerB).where("type", "==", "NEW_OFFER").get()).docs;
  const sent = [];
  const result = await dispatch(cleanerB, event.id, async messages => {
    sent.push(...messages);
    return { responses: messages.map(() => ({ success: true, messageId: "synthetic-extension-accepted" })),
      successCount: messages.length, failureCount: 0 };
  });
  assert.equal(result.deliveryStatus, "FCM_ACCEPTED");
  assert.equal(sent.length, 1);
  const display = cleanerPushDisplay(sent[0], { bindingId: registration.bindingId, language: "en" });
  assert.ok(display);
  assert.doesNotMatch(JSON.stringify([event.data(), sent[0].data, display, (await receiptReference(event.id).get()).data()]),
    /offeredCompensation|offeredFirstSlotExtraCents|fixedHousePay|offeredPayEstimated|teamSize|totalCents|syncExtendedBatchAgenda|243[.,]57|121[.,]7[89]/);
});

test("two overlapping automatic offer batches survive partial provider outcomes and only the current recipient can open", async () => {
  const primary = await link(cleanerA);
  const secondary = await link(cleanerA, true);
  const other = await link(cleanerB);
  const first = await register(primary, installationA);
  const second = await register(secondary, installationB);

  const jobIds = ["synthetic-auto-offer-a", "synthetic-auto-offer-b"];
  const jobs = await Promise.all(jobIds.map(createJob));
  await jobs[0].update({ pay: { mode: "HOURLY", rateCents: 317923 } });
  await Promise.all(jobIds.map((jobId) => createAutomaticJobOffers.run(manager({ jobId, cleanerIds: [cleanerA, cleanerB] }))));
  const beforeAward = await Promise.all(jobs.map((job) => job.get()));
  for (const job of jobs) {
    for (const cleanerId of [cleanerA, cleanerB]) {
      const offer = await job.collection("offers").doc(cleanerId).get();
      const args = { organizationId, jobId: job.id, offerId: cleanerId, after: offer };
      assert.equal(await recordCleanerOfferInboxEvent(functionDatabase, args), 1);
      assert.equal(await recordCleanerOfferInboxEvent(functionDatabase, args), 0);
    }
  }
  const offers = (await inboxReference(cleanerA).where("type", "==", "NEW_OFFER").get()).docs;
  assert.equal(offers.length, 2);
  const event = offers.find((item) => item.data().jobId === jobs[0].id);
  assert.doesNotMatch(JSON.stringify(event.data()), /offeredPay|rateCents|317923/);
  const attempts = [];
  const partialProvider = async (messages) => {
    attempts.push(messages);
    return {
      responses: [
        { success: true, messageId: "synthetic-provider-accepted" },
        { success: false, error: { code: "messaging/network-error" } },
      ],
      successCount: 1, failureCount: 1,
    };
  };
  assert.deepEqual(await dispatch(cleanerA, event.id, partialProvider), {
    deliveryStatus: "PARTIAL", targetDeviceCount: 2, acceptedByFcmDevices: 1,
    rejectedDevices: 0, unknownDevices: 1, invalidated: 0,
    invalidDeviceCleanupFailed: false, auditRecorded: true,
  });
  await dispatch(cleanerA, event.id, partialProvider);
  await dispatch(cleanerB, event.id, partialProvider);
  await dispatch(cleanerA, event.id, partialProvider, "foreign-synthetic-org");
  assert.equal(attempts.length, 1);
  const [messageA, messageB] = attempts[0];
  assert.deepEqual([messageA.data.cleanerBindingId, messageB.data.cleanerBindingId], [first.bindingId, second.bindingId]);
  const delivery = (await receiptReference(event.id).get()).data();
  assert.deepEqual([delivery.acceptedByFcmDevices, delivery.rejectedDevices, delivery.unknownDevices], [1, 0, 1]);
  assert.ok(!delivery.stages.some((stage) => ["CLIENT_RECEIVED", "DISPLAYED", "OPENED"].includes(stage)));
  assert.equal(cleanerPushDisplay({ data: messageA.data }, null), null);
  assert.equal(cleanerPushDisplay({ data: messageA.data }, { bindingId: second.bindingId }), null);
  const simulatedDisplay = cleanerPushDisplay({ data: messageA.data }, { bindingId: first.bindingId, language: "pt" });
  assert.equal(simulatedDisplay.options.tag, `cleanflow-cleaner-${event.id}`);
  assert.doesNotMatch(JSON.stringify([messageA.data, messageB.data, simulatedDisplay]), /offeredPay|rateCents|317923|3179[.,]23/);
  assert.doesNotMatch(JSON.stringify(simulatedDisplay), /Synthetic property marker|synthetic-auto-offer|synthetic-cleaner/);
  assert.deepEqual(await open(other, event.id), { state: "unavailable", destination: null });
  assert.deepEqual(await open(primary, event.id), { state: "opened", destination: { kind: "OFFER", jobId: jobs[0].id } });
  assert.equal((await list(secondary)).items.find(({ id }) => id === event.id).read, true);

  const accept = (auth, jobId) => respondToMyOffer.run(cleaner(auth, { jobId, status: "ACCEPTED" }));
  assert.equal((await accept(primary, jobs[0].id)).state, "assigned");
  assert.equal((await accept(other, jobs[0].id)).state, "already-taken");
  const competing = await Promise.all([accept(secondary, jobs[1].id), accept(other, jobs[1].id)]);
  assert.deepEqual(competing.map(({ state }) => state).sort(), ["already-taken", "assigned"]);
  for (const [index, job] of jobs.entries()) {
    const args = {
      organizationId, jobId: job.id, eventId: `synthetic-award-${index}`,
      before: beforeAward[index], after: await job.get(),
    };
    assert.equal(await recordCleanerJobInboxEvents(functionDatabase, args), 1);
    assert.equal(await recordCleanerJobInboxEvents(functionDatabase, args), 0);
    assert.equal((await job.collection("assignments").get()).size, 1);
    const deliveries = (await job.collection("managerNotificationDeliveries").get()).docs;
    assert.deepEqual(deliveries.map((entry) => [entry.get("eventType"), entry.get("deliveryStatus")])
      .sort(([left], [right]) => left.localeCompare(right)), [
      // One-spot batches report only the confirmation, never a repeated "all spots filled".
      ["AUTO_ASSIGNMENT_CONFIRMED", "PENDING"],
    ]);
  }

  const assigned = (await inboxReference(cleanerA).where("type", "==", "AUTO_ASSIGNED").get()).docs
    .find((item) => item.data().jobId === jobs[0].id);
  const acceptedProvider = async (messages) => {
    attempts.push(messages);
    return { responses: messages.map(() => ({ success: true, messageId: "synthetic-award-accepted" })),
      successCount: messages.length, failureCount: 0 };
  };
  assert.deepEqual(await dispatch(cleanerA, assigned.id, acceptedProvider), {
    deliveryStatus: "FCM_ACCEPTED", targetDeviceCount: 2, acceptedByFcmDevices: 2,
    rejectedDevices: 0, unknownDevices: 0, invalidated: 0,
    invalidDeviceCleanupFailed: false, auditRecorded: true,
  });
  assert.deepEqual(await open(primary, assigned.id), { state: "opened", destination: { kind: "JOB", jobId: jobs[0].id } });
  assert.deepEqual(await open(other, assigned.id), { state: "unavailable", destination: null });
  assert.deepEqual(await open(primary, event.id), { state: "unavailable", destination: null });
  assert.equal(attempts.length, 2);
});

test("rotation in flight preserves the replacement; delayed cancelled and revoked assignments cannot target a device", async () => {
  const first = await link(cleanerA);
  const second = await link(cleanerA, true);
  const previous = await register(first, installationA);
  await register(second, installationB);
  const event = await assignAndRecord("synthetic-rotate-in-flight", cleanerA);
  let attempts = 0;
  const rotated = { ...installationA, token: `${installationA.token}-replacement` };
  const ambiguousProvider = async (messages) => {
    attempts += 1;
    assert.equal(messages[0].token, installationA.token);
    const replacement = await register(first, rotated);
    assert.equal(replacement.registrationRevision, previous.registrationRevision + 1);
    assert.equal(cleanerPushDisplay({ data: messages[0].data }, { bindingId: replacement.bindingId }), null);
    return {
      responses: [
        { success: false, error: { code: "messaging/registration-token-not-registered" } },
        { success: false, error: { code: "messaging/server-unavailable" } },
      ],
      successCount: 0, failureCount: 2,
    };
  };
  assert.deepEqual(await dispatch(cleanerA, event.id, ambiguousProvider), {
    deliveryStatus: "UNKNOWN", targetDeviceCount: 2, acceptedByFcmDevices: 0,
    rejectedDevices: 1, unknownDevices: 1, invalidated: 0,
    invalidDeviceCleanupFailed: false, auditRecorded: true,
  });
  assert.deepEqual(await status(first, rotated), { state: "active", registrationRevision: previous.registrationRevision + 1 });
  assert.deepEqual(await deactivate(first, installationA, previous), { deactivated: false });
  const result = (await receiptReference(event.id).get()).data();
  assert.deepEqual([result.rejectedDevices, result.unknownDevices, result.invalidated], [1, 1, 0]);
  await dispatch(cleanerA, event.id, ambiguousProvider);

  const cancelled = await assignAndRecord("synthetic-cancel-before-dispatch", cleanerA);
  await jobReference(cancelled.data().jobId).update({ archivedAt: new Date(), checklistContextRevision: 2 });
  assert.deepEqual(await dispatch(cleanerA, cancelled.id, ambiguousProvider), { skipped: "STALE_EVENT" });
  assert.deepEqual(await open(first, cancelled.id), { state: "unavailable", destination: null });
  const row = (await list(first)).items.find(({ id }) => id === cancelled.id);
  assert.deepEqual([row.serviceLabel, row.openable], [null, false]);

  const revoked = await assignAndRecord("synthetic-revoke-before-dispatch", cleanerA);
  await revokeCleanerHubAccess.run(manager({ cleanerId: cleanerA }));
  assert.deepEqual(await dispatch(cleanerA, revoked.id, ambiguousProvider), { skipped: "RECIPIENT_INELIGIBLE" });
  await assert.rejects(open(second, event.id), { code: "permission-denied" });
  await assert.rejects(list(first), { code: "permission-denied" });
  assert.equal(attempts, 1);
});

test("only the latest reschedule attempts delivery and cancellation can notify without restoring Job access", async () => {
  const auth = await link(cleanerA);
  const other = await link(cleanerB);
  const registration = await register(auth, installationA);
  await register(other, installationB);
  const jobId = "synthetic-reschedule-cancel";
  const assignment = await assignAndRecord(jobId, cleanerA);
  const job = jobReference(jobId);
  async function recordTransition(before, eventId) {
    const after = await job.get();
    const context = { organizationId, jobId, before, after, eventId };
    assert.equal(await recordCleanerJobInboxEvents(functionDatabase, context), 1);
    assert.equal(await recordCleanerJobInboxEvents(functionDatabase, context), 0);
    return after;
  }
  async function reschedule(before, scheduledStart, eventId) {
    const result = await rescheduleJob.run(manager({ jobId, scheduledDate: "2026-11-19", scheduledStart }));
    assert.equal(result.changed, true);
    return recordTransition(before, eventId);
  }
  const first = await reschedule(await job.get(), "12:30", "synthetic-first-reschedule");
  const latest = await reschedule(first, "14:15", "synthetic-latest-reschedule");
  const moves = (await inboxReference(cleanerA).where("type", "==", "RESCHEDULED").get()).docs;
  assert.equal(moves.length, 2);
  const staleEvent = moves.find((event) => event.data().scheduleRevision === first.data().scheduleRevision);
  const latestEvent = moves.find((event) => event.data().scheduleRevision === latest.data().scheduleRevision);
  const attempts = [];
  const provider = async (messages) => {
    attempts.push(messages);
    return { responses: [{ success: true, messageId: "synthetic-change-accepted" }], successCount: 1, failureCount: 0 };
  };

  assert.deepEqual(await dispatch(cleanerA, latestEvent.id, provider, organizationId, "disabled"), { skipped: "transport-disabled" });
  assert.equal(attempts.length, 0);
  assert.equal((await receiptReference(latestEvent.id).get()).exists, false);
  assert.ok((await list(auth)).items.some(({ id }) => id === latestEvent.id));

  assert.deepEqual(await dispatch(cleanerA, staleEvent.id, provider), { skipped: "STALE_EVENT" });
  assert.equal((await receiptReference(staleEvent.id).get()).data().targetDeviceCount, 0);
  assert.deepEqual(await dispatch(cleanerA, latestEvent.id, provider), {
    deliveryStatus: "FCM_ACCEPTED", targetDeviceCount: 1, acceptedByFcmDevices: 1,
    rejectedDevices: 0, unknownDevices: 0, invalidated: 0,
    invalidDeviceCleanupFailed: false, auditRecorded: true,
  });
  assert.deepEqual(await open(auth, latestEvent.id), { state: "opened", destination: { kind: "JOB", jobId } });

  const managerClient = environment.authenticatedContext("synthetic-manager", manager({}).auth.token).firestore();
  await managerClient.doc(job.path).update({
    archivedAt: serverTimestamp(), archivedBy: "synthetic-manager",
    checklistContextRevision: latest.data().checklistContextRevision + 1,
  });
  await recordTransition(latest, "synthetic-cancel-assignment");
  const cancelled = (await inboxReference(cleanerA).where("type", "==", "CANCELLED").get()).docs;
  assert.equal(cancelled.length, 1);
  assert.deepEqual(await dispatch(cleanerA, cancelled[0].id, provider), {
    deliveryStatus: "FCM_ACCEPTED", targetDeviceCount: 1, acceptedByFcmDevices: 1,
    rejectedDevices: 0, unknownDevices: 0, invalidated: 0,
    invalidDeviceCleanupFailed: false, auditRecorded: true,
  });
  await dispatch(cleanerA, cancelled[0].id, provider);
  assert.equal(attempts.length, 2);
  for (const [index, event] of [latestEvent, cancelled[0]].entries()) {
    const messages = attempts[index];
    assert.deepEqual(messages.map(({ token, data }) => [token, data.cleanerBindingId, data.eventId]),
      [[installationA.token, registration.bindingId, event.id]]);
    assert.equal(messages[0].data.link, "/agenda");
    assert.doesNotMatch(JSON.stringify(messages[0].data), /Synthetic property marker|synthetic-reschedule-cancel|private-|12:30/);
    const display = cleanerPushDisplay(messages[0], { bindingId: registration.bindingId, language: "pt" });
    assert.ok(display);
    if (index === 0) {
      assert.deepEqual([messages[0].data.rescheduleDate, messages[0].data.rescheduleStart], ["2026-11-19", "14:15"]);
      assert.doesNotMatch(messages[0].data.body, /2026-11-19|14:15|Você pode/);
      assert.equal(messages[0].data.noticeType, "RESCHEDULED");
      assert.equal(messages[0].data.body, "Um serviço mudou de horário. Abra Minha agenda para confirmar.");
      const updatedDisplay = cleanerPushDisplay(messages[0], {
        bindingId: registration.bindingId, language: "pt", noticeVersion: 2,
      });
      assert.equal(updatedDisplay.options.body, "Um serviço mudou de horário. Abra Minha agenda para confirmar.");

      const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: "UTC" })
        .format(new Date("2026-11-19T00:00:00Z"));
      assert.equal(display.options.body, `A data mudou para ${date} · 14:15. Você pode?`);
    } else {
      assert.equal(messages[0].data.rescheduleDate, undefined);
      assert.equal(messages[0].data.rescheduleStart, undefined);
      assert.equal(display.options.body, "Abra o CleanFlow para ver seus avisos.");
    }
  }
  const { items } = await list(auth);
  for (const event of [assignment, staleEvent, latestEvent, cancelled[0]]) {
    assert.deepEqual(await open(auth, event.id), { state: "unavailable", destination: null });
    const row = items.find(({ id }) => id === event.id);
    assert.deepEqual([row.serviceLabel, row.openable], [null, false]);
  }
  assert.equal((await inboxReference(cleanerB).get()).size, 0);
});

test("pilot approval gates enrollment and delivery to one exact installation and does not send old queued events", async () => {
  const approvedAuth = await link(cleanerA);
  const otherAuth = await link(cleanerA, true);
  // Model a pre-existing active registration from qualification. It must never
  // become eligible merely because another device for this cleaner is approved.
  await register(otherAuth, installationB);
  const queued = await assignAndRecord("synthetic-pre-approval", cleanerA);
  await queued.ref.update({ createdAt: Timestamp.fromMillis(Date.now() - 60_000) });
  const identity = {
    organizationId, cleanerId: cleanerA, uid: approvedAuth.uid,
    sessionId: approvedAuth.token.cleanerHub.sessionId, deviceId: installationA.deviceId,
  };
  const grant = cleanerPushPilotApprovalReference(functionDatabase, identity);
  const previousMode = process.env.CLEANER_PUSH_MODE;
  const previousRelease = process.env.CLEANER_PUSH_PILOT_RELEASE;
  const releaseSha = "b".repeat(40);
  const sends = [];
  const sendFcm = async (messages) => {
    sends.push(messages);
    return { responses: [{ success: true }], successCount: 1, failureCount: 0 };
  };
  try {
    delete process.env.CLEANER_PUSH_MODE;
    assert.deepEqual(await status(approvedAuth, installationA), { state: "unavailable" });
    await assert.rejects(register(approvedAuth, installationA), { code: "failed-precondition" });
    assert.deepEqual(await dispatch(cleanerA, queued.id, sendFcm, organizationId, "disabled"), { skipped: "transport-disabled" });
    assert.equal((await receiptReference(queued.id).get()).exists, false);

    process.env.CLEANER_PUSH_MODE = "pilot";
    process.env.CLEANER_PUSH_PILOT_RELEASE = releaseSha;
    const notEligible = { code: "permission-denied", details: { reason: "cleaner-push-pilot-ineligible" } };
    await assert.rejects(register(approvedAuth, installationA), notEligible);
    const approval = {
      ...identity, active: true, releaseSha, approvedAt: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() + 60_000),
    };
    await grant.set({ ...approval, organizationId: "other-organization" });
    await assert.rejects(register(approvedAuth, installationA), notEligible);
    await grant.set({ ...approval, releaseSha: "a".repeat(40) });
    await assert.rejects(register(approvedAuth, installationA), notEligible);
    await grant.set(approval);

    for (const [uid, token] of [[approvedAuth.uid, approvedAuth.token], ["synthetic-manager", manager({}).auth.token]]) {
      const client = environment.authenticatedContext(uid, token).firestore();
      await assertFails(client.doc(grant.path).get());
      await assertFails(client.doc(grant.path).set({ active: true }));
    }
    assert.deepEqual(await status(approvedAuth, installationA), { state: "missing" });
    await assert.rejects(register(approvedAuth, installationB), notEligible);
    await assert.rejects(register(otherAuth, installationB), notEligible);
    assert.deepEqual(await status(otherAuth, installationB), { state: "pilot-ineligible" });
    const enrollment = await register(approvedAuth, installationA);
    assert.deepEqual(await status(approvedAuth, installationA), { state: "active", registrationRevision: enrollment.registrationRevision });

    assert.deepEqual(await dispatch(cleanerA, queued.id, sendFcm, organizationId, "pilot"), { skipped: "NO_ACTIVE_DEVICES" });
    const current = await assignAndRecord("synthetic-after-approval", cleanerA);
    await dispatch(cleanerA, current.id, sendFcm, organizationId, "pilot");
    assert.equal(sends.length, 1);
    assert.deepEqual(sends[0].map(({ token }) => token), [installationA.token]);

    const afterExpiry = await assignAndRecord("synthetic-after-expiry", cleanerA);
    await grant.update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
    assert.deepEqual(await dispatch(cleanerA, afterExpiry.id, sendFcm, organizationId, "pilot"), { skipped: "NO_ACTIVE_DEVICES" });
    assert.deepEqual(await status(approvedAuth, installationA), { state: "pilot-ineligible" });
    await assert.rejects(register(approvedAuth, installationA), notEligible);
    assert.deepEqual(await deactivate(approvedAuth, installationA, enrollment), { deactivated: true });
    assert.equal(sends.length, 1);
    assert.ok((await list(approvedAuth)).items.some(({ id }) => id === afterExpiry.id));
  } finally {
    process.env.CLEANER_PUSH_MODE = previousMode;
    if (previousRelease === undefined) delete process.env.CLEANER_PUSH_PILOT_RELEASE;
    else process.env.CLEANER_PUSH_PILOT_RELEASE = previousRelease;
  }
});

test("an installation stays with its organization while its registration is live, and a stale claim can move", async () => {
  const otherOrganization = "synthetic-second-organization";
  const otherCleaner = "synthetic-other-organization-cleaner";
  const other = {
    organizationId: otherOrganization, cleanerId: otherCleaner,
    uid: cleanerAccountUid(otherOrganization, otherCleaner), sessionId: "synthetic-other-organization-session",
  };
  await Promise.all([
    functionDatabase.doc(`organizations/${otherOrganization}/members/${other.uid}`).set({
      role: "CLEANER", active: true, organizationId: otherOrganization, cleanerId: otherCleaner, sessionIds: [other.sessionId],
    }),
    functionDatabase.doc(`organizations/${otherOrganization}/cleaners/${otherCleaner}`).set({
      active: true, name: "Synthetic other", organizationId: otherOrganization,
    }),
  ]);
  const registerOther = (data) => registerCleanerDevice(functionDatabase, other, data, "enabled");
  const claimOwner = async (collection, value) => {
    const { organizationId: owner, cleanerId } = (await functionDatabase.doc(claimPath(collection, value)).get()).data();
    return [owner, cleanerId];
  };
  const heldElsewhere = { code: "failed-precondition", details: { reason: "cleaner-push-other-organization" } };

  const firstAuth = await link(cleanerA);
  const first = await register(firstAuth, installationA);
  // Neither the installation ID nor the FCM token can be claimed from another organization.
  await assert.rejects(registerOther({ ...installationA, token: `${installationA.token}-other-organization` }), heldElsewhere);
  await assert.rejects(registerOther({ ...installationA, deviceId: "synthetic-other-organization-install" }), heldElsewhere);
  assert.deepEqual(await claimOwner("cleanerPushInstallationClaims", installationA.deviceId), [organizationId, cleanerA]);
  assert.deepEqual(await claimOwner("cleanerPushTokenClaims", installationA.token), [organizationId, cleanerA]);
  assert.deepEqual(await status(firstAuth, installationA), { state: "active", registrationRevision: first.registrationRevision });
  assert.equal((await functionDatabase.collection(`organizations/${otherOrganization}/cleanerPushAccounts`).get()).size, 0);

  // Inside one organization, repeating a registration and switching account still work.
  assert.deepEqual(await register(firstAuth, installationA), first);
  const colleagueAuth = await link(cleanerB);
  await register(colleagueAuth, installationA);
  assert.deepEqual(await status(firstAuth, installationA), { state: "superseded", registrationRevision: first.registrationRevision });
  assert.deepEqual(await claimOwner("cleanerPushInstallationClaims", installationA.deviceId), [organizationId, cleanerB]);
  await assert.rejects(registerOther(installationA), heldElsewhere);

  // Once the owner loses access, the claim is stale and the installation can move.
  await revokeCleanerHubAccess.run(manager({ cleanerId: cleanerB }));
  const moved = await registerOther(installationA);
  assert.equal(moved.registered, true);
  assert.deepEqual(await claimOwner("cleanerPushInstallationClaims", installationA.deviceId), [otherOrganization, otherCleaner]);
  assert.deepEqual(await claimOwner("cleanerPushTokenClaims", installationA.token), [otherOrganization, otherCleaner]);
  await assert.rejects(register(firstAuth, installationA), heldElsewhere);

  // Signing out releases it again.
  assert.deepEqual(await deactivateCleanerDevice(functionDatabase, other, {
    deviceId: installationA.deviceId, token: installationA.token,
    registrationRevision: moved.registrationRevision, reason: "SIGNED_OUT",
  }), { deactivated: true });
  await register(firstAuth, installationA);
  assert.deepEqual(await claimOwner("cleanerPushInstallationClaims", installationA.deviceId), [organizationId, cleanerA]);
});

test("visit confirmation is idempotent and stale visits cannot send", async () => {
  const { localDateKey } = await import("../functions/src/managerReminders.js");
  const { inboxEventId, inboxEventRecord } = await import("../functions/src/notificationInboxEvents.js");
  const auth = await link(cleanerA);
  const job = await createJob("visit-test");
  const targetDate = localDateKey(new Date());
  await job.update({ operationalStatus: "ASSIGNED", assignedCleanerIds: [cleanerA], scheduledDate: targetDate });
  const confirm = () => confirmMyVisit.run(cleaner(auth, { jobId: job.id, scheduleRevision: 0 }));
  const result = await confirm();
  const first = await job.get();
  assert.deepEqual(await confirm(), result);
  assert.ok(first.updateTime.isEqual((await job.get()).updateTime));
  for (const patch of [{ scheduledDate: "2000-01-01" }, { operationalStatus: "CANCELLED" }, { assignedCleanerIds: [] }]) {
    await job.update({ operationalStatus: "ASSIGNED", assignedCleanerIds: [cleanerA], scheduledDate: targetDate, ...patch });
    const eventId = inboxEventId("visit", job.id, Object.keys(patch)[0]);
    await inboxReference(cleanerA).doc(eventId).create(inboxEventRecord({
      organizationId, cleanerId: cleanerA, eventId, type: "VISIT_TOMORROW", targetDate, jobIds: [job.id],
    }));
    assert.deepEqual(await dispatch(cleanerA, eventId, assert.fail), { skipped: "STALE_EVENT" });
    await assert.rejects(confirm(), error => error.details?.reason === "stale-schedule");
  }
});

test("the morning run reminds each cleaner once and tells the manager who was not reached", async () => {
  const { processCleanerVisitReminders } = await import("../functions/src/handlers/cleanerVisitReminders.js");
  const auth = await link(cleanerA);
  await register(auth, installationA);
  await jobReference("visit-tomorrow").set({
    organizationId, schemaVersion: 2, propertyName: "Synthetic property marker", operationalStatus: "ASSIGNED",
    assignedCleanerIds: [cleanerA, cleanerB], scheduledDate: "2026-12-29", scheduledStart: "10:30", scheduleRevision: 0,
  });
  const messages = [];
  const run = () => processCleanerVisitReminders({
    now: new Date("2026-12-28T16:00:00Z"),
    sendFcm: async (batch) => {
      messages.push(...batch);
      return { successCount: batch.length, failureCount: 0, responses: batch.map(() => ({ success: true, messageId: "synthetic-reminder" })) };
    },
  });
  await run();
  await run();

  assert.equal(messages.length, 1);
  assert.equal(messages[0].data.noticeType, "VISIT_TOMORROW");
  const [item] = (await list(auth)).items;
  assert.deepEqual([item.type, item.openable], ["VISIT_TOMORROW", true]);
  assert.deepEqual((await open(auth, item.id)).destination, { kind: "SCHEDULE" });
  const { cleanerReminders } = (await jobReference("visit-tomorrow").get()).data();
  assert.deepEqual(Object.keys(cleanerReminders), [cleanerA]);
  const { automatic, byUid, scheduleRevision } = cleanerReminders[cleanerA];
  assert.deepEqual([automatic, byUid, scheduleRevision], [true, null, 0]);

  const notices = await listNotificationInbox.run(manager({ role: "MANAGER" }));
  const reminded = notices.items.filter(({ type }) => type === "CLEANERS_REMINDED");
  assert.equal(reminded.length, 1);
  assert.deepEqual([reminded[0].reached, reminded[0].notReached, reminded[0].openable], [1, 1, true]);
  assert.equal(reminded[0].names.length, 1);
});
