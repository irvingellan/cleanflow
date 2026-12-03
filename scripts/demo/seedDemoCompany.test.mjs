import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { deleteApp as deleteAdminApp, initializeApp as initializeAdminApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, inMemoryPersistence, initializeAuth, signInWithEmailAndPassword } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, getFirestore as getClientFirestore,
  setDoc, terminate } from "firebase/firestore";
import { defaultOrganizationId, organizationIdFromClaims } from "../../src/services/organization/currentOrganization.js";
import { buildDemoCompany, demoManagerEmail, demoOrganizationId } from "./demoCompanyData.mjs";
import { demoDocuments, parseDemoCommand, seedDemoCompany } from "./seedDemoCompany.mjs";

// Emulator only: two companies in one project, each seen through its own manager's
// signed-in browser session, under the real Firestore Rules.
const project = "demo-cleanflow";
assert.equal(process.env.GCLOUD_PROJECT, project);
for (const name of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) {
  assert.match(process.env[name] || "", /^127\.0\.0\.1:\d{2,5}$/, "The demo seed test needs local emulators.");
}
const admin = initializeAdminApp({ projectId: project }, "demo-seed-test");
const db = getFirestore(admin);
const auth = getAuth(admin);
const password = `demo-${randomUUID()}`;
const today = "2026-12-02";
const command = { project, org: demoOrganizationId, today, apply: true, emulated: true };
const directories = ["clients", "properties", "cleaners", "jobs", "payouts"];
const existing = { email: `existing-${randomUUID()}@example.invalid`, password: `pw-${randomUUID()}` };
let existingUid;

/** A small stand-in for the existing company: synthetic records only. */
async function seedExistingCompany() {
  ({ uid: existingUid } = await auth.createUser(existing));
  const root = db.doc(`organizations/${defaultOrganizationId}`);
  const batch = db.batch();
  batch.set(root.collection("members").doc(existingUid), { role: "MANAGER", active: true });
  batch.set(root.collection("clients").doc("existing-client"), { organizationId: defaultOrganizationId, name: "Existing Client", active: true });
  batch.set(root.collection("properties").doc("existing-house"), { organizationId: defaultOrganizationId, name: "Existing House",
    clientId: "existing-client", active: true });
  batch.set(root.collection("cleaners").doc("existing-cleaner"), { organizationId: defaultOrganizationId, name: "Existing Cleaner", active: true });
  batch.set(root.collection("jobs").doc("existing-job"), { organizationId: defaultOrganizationId, propertyId: "existing-house",
    scheduledDate: today, operationalStatus: "ASSIGNED", schemaVersion: 2, assignedCleanerIds: ["existing-cleaner"] });
  batch.set(root.collection("payouts").doc("existing-payout"), { organizationId: defaultOrganizationId, cleanerId: "existing-cleaner",
    status: "PAID", amount: 1 });
  await batch.commit();
}

/** Every document of one organization, with its data, for before/after comparisons. */
async function organizationSnapshot(org) {
  const found = [];
  async function walk(reference) {
    for (const child of await reference.listCollections()) {
      for (const document of (await child.get()).docs) {
        found.push([document.ref.path, document.data()]);
        await walk(document.ref);
      }
    }
  }
  await walk(db.doc(`organizations/${org}`));
  return found.sort(([a], [b]) => a.localeCompare(b));
}

const clients = [];
async function signIn({ email, password: secret }) {
  const app = initializeApp({ projectId: project, apiKey: "emulator-only" }, randomUUID());
  const clientAuth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(clientAuth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  const firestore = getClientFirestore(app);
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(":");
  connectFirestoreEmulator(firestore, host, Number(port));
  clients.push({ app, firestore });
  const { user } = await signInWithEmailAndPassword(clientAuth, email, secret);
  const { claims } = await user.getIdTokenResult(true);
  return { firestore, uid: user.uid, org: organizationIdFromClaims(claims) };
}

before(async () => {
  await seedExistingCompany();
});

after(async () => {
  for (const { app, firestore } of clients) {
    await terminate(firestore);
    await deleteApp(app);
  }
  await db.recursiveDelete(db.doc(`organizations/${demoOrganizationId}`));
  await db.recursiveDelete(db.doc(`organizations/${defaultOrganizationId}`));
  for (const { uid } of (await auth.listUsers()).users) await auth.deleteUser(uid);
  await deleteAdminApp(admin);
});

test("refuses the existing company, unmarked companies and real projects without the owner's go-ahead", async () => {
  const emulators = { FIRESTORE_EMULATOR_HOST: "127.0.0.1:18180", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:19180", GCLOUD_PROJECT: project };
  assert.throws(() => parseDemoCommand(["--project", project, "--org", defaultOrganizationId], emulators), /never the default/);
  assert.throws(() => parseDemoCommand(["--org", demoOrganizationId], emulators), /explicit Firebase project/);
  assert.throws(() => parseDemoCommand(["--project", "clean-flow-example"], {}), /go-ahead/);
  assert.throws(() => parseDemoCommand(["--project", "clean-flow-example"], emulators), /demo- project/);
  assert.equal(parseDemoCommand(["--project", project], emulators).apply, false);
  assert.throws(() => buildDemoCompany({ organizationId: defaultOrganizationId, today }), /never the default/);

  // An organization that exists without the demo marker is never wiped.
  const other = `real-${randomUUID().slice(0, 8)}`;
  await db.doc(`organizations/${other}/properties/kept`).set({ name: "Kept" });
  await assert.rejects(seedDemoCompany({ db, auth }, { ...command, org: other }, { password }), /not a demo company|no demo marker/);
  assert.equal((await db.doc(`organizations/${other}/properties/kept`).get()).exists, true);
  await db.recursiveDelete(db.doc(`organizations/${other}`));
});

test("the preview writes nothing", async () => {
  const before = await organizationSnapshot(defaultOrganizationId);
  const result = await seedDemoCompany({ db, auth }, { ...command, apply: false }, { password });
  assert.equal(result.written, 0);
  assert.ok(result.documents.length > 1000);
  assert.deepEqual(await organizationSnapshot(demoOrganizationId), []);
  assert.deepEqual(await organizationSnapshot(defaultOrganizationId), before);
});

test("the demo company is written, and reset, without touching the existing company", async () => {
  const before = await organizationSnapshot(defaultOrganizationId);
  const first = await seedDemoCompany({ db, auth }, command, { password });
  assert.equal(first.written, first.documents.length);
  const written = await organizationSnapshot(demoOrganizationId);
  // Every seeded document is there, plus the manager's membership written by provisioning.
  assert.equal(written.length, first.documents.length + 1);

  // Something a visitor changed is gone after a reset, and the counts are identical.
  await db.doc(`organizations/${demoOrganizationId}/properties/visitor-house`).set({ name: "Visitor House" });
  // A visit's throwaway manager account and its membership are removed too.
  const visitorUid = `demo-visitor-${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  await auth.createUser({ uid: visitorUid });
  await db.doc(`organizations/${demoOrganizationId}/members/${visitorUid}`).set({ role: "MANAGER", active: true, organizationId: demoOrganizationId, demoVisitor: true });
  const second = await seedDemoCompany({ db, auth }, command, { password });
  assert.equal(second.written, first.written);
  assert.equal((await db.doc(`organizations/${demoOrganizationId}/properties/visitor-house`).get()).exists, false);
  assert.deepEqual(await organizationSnapshot(defaultOrganizationId), before);
  const organization = (await db.doc(`organizations/${demoOrganizationId}`).get()).data();
  assert.equal(organization.demo, true);
  assert.equal(organization.demoPhoneCleanerId, first.company.cleaners[0].id);
  assert.equal(organization.demoOwnerClientId, first.company.clients[0].id);
  assert.equal((await db.doc(`organizations/${demoOrganizationId}/members/${visitorUid}`).get()).exists, false);
  await assert.rejects(auth.getUser(visitorUid), { code: "auth/user-not-found" });
});

test("each company's manager sees only her own company, under the real Rules", async () => {
  const demo = await signIn({ email: demoManagerEmail, password });
  const current = await signIn(existing);
  assert.equal(demo.org, demoOrganizationId);
  assert.equal(current.org, defaultOrganizationId);

  for (const name of directories) {
    const own = await getDocsFromServer(collection(demo.firestore, "organizations", demoOrganizationId, name));
    assert.ok(own.size > 0, `demo ${name}`);
    assert.ok(own.docs.every((snapshot) => snapshot.data().organizationId === demoOrganizationId), `demo ${name} stay in the demo`);
    const theirs = await getDocsFromServer(collection(current.firestore, "organizations", defaultOrganizationId, name));
    assert.ok(theirs.docs.every((snapshot) => !snapshot.id.includes("demo") && snapshot.data().organizationId === defaultOrganizationId));

    // Neither manager can list, read or write the other company.
    await assert.rejects(getDocsFromServer(collection(demo.firestore, "organizations", defaultOrganizationId, name)), { code: "permission-denied" });
    await assert.rejects(getDocsFromServer(collection(current.firestore, "organizations", demoOrganizationId, name)), { code: "permission-denied" });
  }
  await assert.rejects(getDocFromServer(doc(demo.firestore, "organizations", defaultOrganizationId, "jobs", "existing-job")), { code: "permission-denied" });
  await assert.rejects(setDoc(doc(demo.firestore, "organizations", defaultOrganizationId, "properties", "planted"),
    { organizationId: defaultOrganizationId, name: "Planted", active: true }), { code: "permission-denied" });
  await assert.rejects(setDoc(doc(current.firestore, "organizations", demoOrganizationId, "properties", "planted"),
    { organizationId: demoOrganizationId, name: "Planted", active: true }), { code: "permission-denied" });

  // A demo manager (as every visitor is) cannot touch the visit counter, her own membership or
  // the company document that marks the demo and names its phone cleaner.
  const hour = "2026120212";
  await assert.rejects(getDocFromServer(doc(demo.firestore, "organizations", demoOrganizationId, "demoVisits", hour)), { code: "permission-denied" });
  await assert.rejects(setDoc(doc(demo.firestore, "organizations", demoOrganizationId, "demoVisits", hour), { count: 0 }), { code: "permission-denied" });
  await assert.rejects(setDoc(doc(demo.firestore, "organizations", demoOrganizationId, "members", demo.uid),
    { role: "MANAGER", active: true, organizationId: defaultOrganizationId }), { code: "permission-denied" });
  await assert.rejects(setDoc(doc(demo.firestore, "organizations", demoOrganizationId),
    { demo: true, demoPhoneCleanerId: "another-cleaner" }, { merge: true }), { code: "permission-denied" });
});

test("the demo data is fictional: reserved phone numbers, example e-mails and an invented city", () => {
  const company = buildDemoCompany({ today });
  const text = JSON.stringify(demoDocuments(company));
  for (const phone of text.match(/\+1 \(\d{3}\) \d{3}-\d{4}/g)) assert.match(phone, /555-01\d\d$/);
  for (const email of text.match(/[\w.+-]+@[\w.-]+/g)) assert.match(email, /@([\w-]+\.)*example\.com$/);
  for (const property of company.properties) assert.match(property.data.address, /, Example City, CA 90000$/);
  assert.ok(company.jobs.some((job) => job.data.scheduledDate > today), "an upcoming schedule");
  assert.ok(company.jobs.filter((job) => job.data.operationalStatus === "COMPLETED").length > 300, "months of history");
  assert.deepEqual(buildDemoCompany({ today }), company, "the same day always builds the same company");
});
