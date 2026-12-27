// Services that repeat, against the real Rules and server code: the browser writes a whole repetition in one
// transaction, and a cleaner hears once about all of it.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire, register } from "node:module";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";

for (const [name, value] of Object.entries({
  GCLOUD_PROJECT: "demo-cleanflow", FIRESTORE_EMULATOR_HOST: "127.0.0.1:18180", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:19180",
})) {
  assert.equal(process.env[name], value, `Repeating services tests require local ${name}`);
}

// The app's own service writes here. Only its Firebase connection is replaced: `signIn` says who is at the browser.
const module = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const connection = module(`export let db;
  globalThis.repeatingServicesSignIn = (database) => { db = database; };
  export const functions = {}, emulatorPorts = {}, firebaseApp = {}, useFirebaseEmulators = true;`);
register(module(`export const resolve = (specifier, context, next) => (specifier.endsWith("/client.js") && context.parentURL?.includes("/src/")
  ? { url: ${JSON.stringify(connection)}, shortCircuit: true } : next(specifier, context));`));
const { archiveRepeatedJobs, createRepeatedJobs, endRepeat } = await import("../src/features/repeating-services/repeatService.js");
const { maxRepeatServices, repeatDates } = await import("../src/features/repeating-services/repeatDates.js");

const { getFirestore, Timestamp } = createRequire(new URL("../functions/src/index.js", import.meta.url))("firebase-admin/firestore");
const { assignCleanerToRepeat, listNotificationInbox, syncCleanerAgendaOnJobWrite } = await import("../functions/src/index.js");
// index.js only declares Functions; the Functions Admin app starts with the runtime module.
await import("../functions/src/runtime/firebase.js");

const admin = getFirestore();
const organizationId = "cleanflow-demo";
const org = admin.collection("organizations").doc(organizationId);
const jobs = org.collection("jobs");
const rule = { frequency: "WEEKLY", weekdays: [2, 5] };
const input = {
  propertyId: "house", propertyName: "Synthetic House", clientId: "client", clientName: "Synthetic Client", scheduledStart: "11:00",
  clientPrice: 180, cleanerPayout: 90, notes: "", serviceType: "STANDARD", guestName: "PRIVATE_GUEST",
};
let environment;

const signIn = (uid) => globalThis.repeatingServicesSignIn(
  environment.authenticatedContext(uid, { firebase: { sign_in_provider: "password" } }).firestore(),
);
const asManager = (data) => ({ auth: { uid: "manager", token: { firebase: { sign_in_provider: "password" } } }, data });
const inbox = (cleanerId) => listNotificationInbox.run({
  auth: { uid: `uid-${cleanerId}`, token: { firebase: { sign_in_provider: "custom" }, cleanerHub: { organizationId, cleanerId, sessionId: "session-1" } } },
  data: { role: "CLEANER" },
});
const read = async () => (await jobs.orderBy("scheduledDate").get()).docs;
/** What Production does after a write: one trigger for each service. One by one, because the emulator aborts 60 at once. */
async function runTriggers(before, after, eventId) {
  const previous = new Map(before.map((snapshot) => [snapshot.id, snapshot]));
  for (const snapshot of after) {
    await syncCleanerAgendaOnJobWrite.run({
      id: `${eventId}-${snapshot.id}`, params: { orgId: organizationId, jobId: snapshot.id }, data: { before: previous.get(snapshot.id), after: snapshot },
    });
  }
}
/** As many services as one action may write. */
const { dates: longest } = repeatDates(rule, { start: "2027-01-05", until: "2027-12-31" });
assert.equal(longest.length, maxRepeatServices);

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-cleanflow", firestore: { host: "127.0.0.1", port: 18180, rules: await readFile("firestore.rules", "utf8") },
  });
});
after(async () => { await environment?.cleanup(); });

beforeEach(async () => {
  await environment.clearFirestore();
  const batch = admin.batch();
  batch.set(org.collection("members").doc("manager"), { role: "MANAGER", active: true });
  for (const cleanerId of ["ana", "bia"]) {
    batch.set(org.collection("members").doc(`uid-${cleanerId}`), { role: "CLEANER", active: true, organizationId, cleanerId, sessionId: "session-1" });
    batch.set(org.collection("cleaners").doc(cleanerId), { organizationId, name: cleanerId, active: true });
  }
  batch.set(org.collection("properties").doc("house"), { organizationId, name: "Synthetic House", defaultCleanerPrice: 90 });
  batch.set(admin.doc("organizations/foreign/members/outsider"), { role: "MANAGER", active: true });
  await batch.commit();
});

test("a manager creates, continues and deletes the longest repetition, each in one write", async () => {
  signIn("manager");
  const created = await createRepeatedJobs(input, { rule, dates: longest });
  let services = await read();
  assert.deepEqual(services.map((snapshot) => snapshot.data().scheduledDate), longest);
  assert.deepEqual(services.filter((snapshot) => snapshot.data().guestName).map(({ id }) => id), [created[0].id]);
  assert.deepEqual(services.filter((snapshot) => snapshot.data().repeat.endsOn).map(({ id }) => id), [created.at(-1).id]);
  assert.ok(services.every((snapshot) => snapshot.data().createdAt instanceof Timestamp && snapshot.data().repeat.seriesId === created[0].id));

  // The last service is already completed and paid when the manager creates the next dates.
  await jobs.doc(created.at(-1).id).update({
    operationalStatus: "COMPLETED", completedAt: Timestamp.now(), assignedCleanerIds: ["ana"], payoutIdsByCleaner: { ana: "payout" },
  });
  const [next] = await createRepeatedJobs(input, { rule, dates: ["2028-01-04"], end: { seriesId: created[0].id, ids: [created.at(-1).id] } });
  assert.equal((await jobs.doc(created.at(-1).id).get()).data().repeat.endsOn, undefined);
  assert.deepEqual((await jobs.doc(next.id).get()).data().repeat, { ...rule, seriesId: created[0].id, endsOn: "2028-01-04" });

  const open = [...created.slice(0, -1), next].map(({ id }) => id);
  await archiveRepeatedJobs(open, { seriesId: created[0].id, actorUid: "manager", archiveReason: { reason: "CLIENT_CANCELLED" } });
  services = await read();
  assert.deepEqual(services.filter((snapshot) => !snapshot.data().archivedAt).map(({ id }) => id), [created.at(-1).id]);
  assert.equal(services.filter((snapshot) => snapshot.data().archiveReason === "CLIENT_CANCELLED").length, maxRepeatServices);
  assert.ok(services.every((snapshot) => snapshot.data().repeat.endsOn === undefined));
});

test("a service that is already completed can be the first of a repetition, which can also just end", async () => {
  await jobs.doc("done").set({
    organizationId, schemaVersion: 2, operationalStatus: "COMPLETED", completedAt: Timestamp.now(), assignedCleanerIds: ["ana"],
    checklistContextRevision: 3, scheduledDate: "2027-01-05", scheduledStart: "11:00", propertyId: "house", propertyName: "Synthetic House", clientPrice: 180,
  });
  signIn("manager");
  const next = await createRepeatedJobs(input, { rule, dates: ["2027-01-08", "2027-01-12"], start: { id: "done" } });
  assert.deepEqual((await jobs.doc("done").get()).data().repeat, { ...rule, seriesId: "done" });
  await endRepeat({ seriesId: "done", endIds: [next.at(-1).id] });
  assert.ok((await read()).every((snapshot) => snapshot.data().repeat.seriesId === "done" && !snapshot.data().repeat.endsOn));
});

test("nobody but a manager of this company writes a repetition, and a refused one leaves nothing behind", async () => {
  for (const uid of ["outsider", "uid-ana"]) {
    signIn(uid);
    await assert.rejects(createRepeatedJobs(input, { rule, dates: longest.slice(0, 3) }), { code: "permission-denied" });
  }
  assert.equal((await read()).length, 0);
  // One service that the Rules refuse stops the other ones too.
  signIn("manager");
  await assert.rejects(createRepeatedJobs({ ...input, serviceType: "SYNTHETIC" }, { rule, dates: longest.slice(0, 3) }));
  assert.equal((await read()).length, 0);
});

test("the cleaner of a whole repetition gets one notice when she is added and one when it is cancelled", async () => {
  signIn("manager");
  const created = await createRepeatedJobs(input, { rule, dates: longest });
  const jobIds = created.map(({ id }) => id);
  const empty = await read();
  await assignCleanerToRepeat.run(asManager({ cleanerId: "ana", jobIds }));
  const assigned = await read();
  assert.ok(assigned.every((snapshot) => snapshot.data().assignedCleanerIds.join() === "ana"));
  await runTriggers(empty, assigned, "assigned");
  // Production may deliver the same event twice.
  await runTriggers(empty, assigned, "assigned");

  const { items, unreadCount } = await inbox("ana");
  assert.equal(unreadCount, 1);
  assert.deepEqual(items.map(({ type, serviceCount, serviceLabel, openable }) => [type, serviceCount, serviceLabel, openable]), [
    ["ASSIGNED", maxRepeatServices, "Synthetic House", true],
  ]);
  assert.equal((await org.collection("cleanerAgenda").get()).size, maxRepeatServices, "every service is on her schedule");

  // Bia joins only the first one, and keeps the usual notice.
  const [first] = assigned;
  await jobs.doc(first.id).update({ assignedCleanerIds: ["ana", "bia"] });
  await runTriggers([first], [await jobs.doc(first.id).get()], "bia");
  assert.deepEqual((await inbox("bia")).items.map(({ type, serviceCount }) => [type, serviceCount]), [["ASSIGNED", undefined]]);
  assert.equal((await inbox("ana")).items.length, 1);

  const current = await read();
  await archiveRepeatedJobs(jobIds, { seriesId: created[0].id, actorUid: "manager", archiveReason: { reason: "CLIENT_CANCELLED" } });
  await runTriggers(current, await read(), "cancelled");
  const cancelled = (await inbox("ana")).items.filter(({ type }) => type === "CANCELLED");
  assert.deepEqual(cancelled.map(({ serviceCount, removedService }) => [serviceCount, removedService.scheduledDate]), [[maxRepeatServices, longest[0]]]);
  assert.deepEqual((await inbox("bia")).items.filter(({ type }) => type === "CANCELLED").map(({ serviceCount }) => serviceCount), [undefined]);
  assert.equal((await org.collection("cleanerAgenda").get()).size, 0);
});
