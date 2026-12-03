// Creates, or resets, the public demonstration company with fictional data.
//
//   node scripts/demo/seedDemoCompany.mjs --project demo-cleanflow            # preview
//   node scripts/demo/seedDemoCompany.mjs --project demo-cleanflow --apply    # write
//
// Safety:
// - It only ever writes under organizations/<demo org>. The default organization is
//   refused, and so is any organization whose document is not marked `demo: true`.
// - With the emulators it requires the disposable `demo-` project on loopback hosts.
// - A real project additionally requires CLEANFLOW_DEMO_SEED_PROJECT=<that project>,
//   which is set only after the owner's explicit go-ahead.
// - Passwords are never printed for a real project and never stored in the repository.
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { defaultOrganizationId, isOrganizationId } from "../../src/services/organization/currentOrganization.js";
import { checkTarget, provisionOrganization } from "../provisionOrganization.mjs";
import { buildDemoCompany, demoCompanyName, demoManagerEmail, demoOrganizationId } from "./demoCompanyData.mjs";

export class DemoSeedError extends Error {}
const fail = (message) => { throw new DemoSeedError(message); };

export function parseDemoCommand(args, env = process.env) {
  const { values } = parseArgs({
    args,
    options: {
      project: { type: "string" }, org: { type: "string" }, today: { type: "string" },
      apply: { type: "boolean", default: false },
    },
  });
  const project = values.project ?? "";
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) fail("Supply an explicit Firebase project ID with --project.");
  const org = values.org ?? demoOrganizationId;
  if (!isOrganizationId(org) || org === defaultOrganizationId) fail("The demo needs its own organization ID, never the default one.");
  const emulated = Boolean(env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST);
  if (!emulated && env.CLEANFLOW_DEMO_SEED_PROJECT !== project) {
    fail("A real project needs the owner's go-ahead: set CLEANFLOW_DEMO_SEED_PROJECT to the same project ID.");
  }
  if (emulated && !project.startsWith("demo-")) fail("The emulators only run the disposable demo- project.");
  checkTarget(project, env);
  const today = values.today ?? new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  return { project, org, today, apply: values.apply, emulated };
}

const asTimestamp = (milliseconds) => Timestamp.fromMillis(milliseconds);
const timestampFields = ["createdAt", "updatedAt", "completedAt", "startedAt", "offeredAt", "paidAt", "resolvedAt"];
function stored(data) {
  const copy = { ...data };
  for (const field of timestampFields) if (typeof copy[field] === "number") copy[field] = asTimestamp(copy[field]);
  return copy;
}

/** Every document path the demo writes, as [path, data] pairs, in a stable order. */
export function demoDocuments(company) {
  const root = `organizations/${company.organization.id}`;
  const documents = [];
  const add = (path, data) => documents.push([`${root}/${path}`, stored(data)]);
  for (const { id, data } of company.clients) add(`clients/${id}`, data);
  for (const { id, data } of company.properties) add(`properties/${id}`, data);
  for (const { id, data } of company.cleaners) add(`cleaners/${id}`, data);
  for (const job of company.jobs) {
    add(`jobs/${job.id}`, job.data);
    if (job.assignment) {
      add(`jobs/${job.id}/assignments/assignment-${job.assignment.id}`, {
        schemaVersion: 1, organizationId: company.organization.id, jobId: job.id, cleanerId: job.assignment.id,
        cleanerNameSnapshot: job.assignment.data.name, source: "MANAGER_DIRECT", isActive: true, executionStatus: "ASSIGNED",
        propertyId: job.data.propertyId, propertyName: job.data.propertyName, scheduledDate: job.data.scheduledDate,
        ...(job.data.scheduledStart ? { scheduledStart: job.data.scheduledStart } : {}),
        assignedByUid: "demo-seed", createdAt: job.data.createdAt, assignedAt: job.data.createdAt,
      });
    }
    for (const { cleaner, status } of job.offers) {
      add(`jobs/${job.id}/offers/${cleaner.id}`, {
        organizationId: company.organization.id, jobId: job.id, cleanerId: cleaner.id, cleanerName: cleaner.data.name,
        status, createdAt: job.data.offeredAt, ...(status !== "PENDING" ? { respondedAt: asTimestamp(job.data.offeredAt + 3_600_000) } : {}),
      });
    }
  }
  for (const { id, data } of company.payouts) add(`payouts/${id}`, data);
  for (const { jobId, id, data } of company.issues) add(`jobs/${jobId}/issues/${id}`, data);
  return documents;
}

/** Whether the demo company already exists. Anything there without the demo marker is refused. */
async function assertDemoOrganization(db, org) {
  const snapshot = await db.doc(`organizations/${org}`).get();
  if (snapshot.exists && snapshot.get("demo") !== true) fail(`organizations/${org} exists and is not a demo company. Nothing was changed.`);
  if (!snapshot.exists) {
    const children = await db.doc(`organizations/${org}`).listCollections();
    if (children.length > 0) fail(`organizations/${org} has data but no demo marker. Nothing was changed.`);
  }
  return snapshot.exists;
}

async function demoManagerAccount(auth, password) {
  try {
    const user = await auth.getUserByEmail(demoManagerEmail);
    if (password) await auth.updateUser(user.uid, { password });
    return user.uid;
  } catch (error) {
    if (error?.code !== "auth/user-not-found") throw error;
    const user = await auth.createUser({ email: demoManagerEmail, password, displayName: "Demo Manager", emailVerified: true });
    return user.uid;
  }
}

/** Each visit's throwaway manager account: its membership and its sign-in account. */
export async function removeDemoVisitors({ db, auth }, org) {
  const visitors = await db.collection(`organizations/${org}/members`).where("demoVisitor", "==", true).get();
  const uids = visitors.docs.map((member) => member.id);
  for (let index = 0; index < uids.length; index += 1000) await auth.deleteUsers(uids.slice(index, index + 1000));
  for (let index = 0; index < visitors.docs.length; index += 400) {
    const batch = db.batch();
    for (const member of visitors.docs.slice(index, index + 400)) batch.delete(member.ref);
    await batch.commit();
  }
  return uids.length;
}

/** Removes the previous demo company (only a company marked as demo) and writes a fresh one. */
export async function seedDemoCompany({ db, auth }, command, { password } = {}) {
  const { org, today, project } = command;
  const exists = await assertDemoOrganization(db, org);
  const company = buildDemoCompany({ organizationId: org, today });
  const documents = demoDocuments(company);
  if (!command.apply) return { company, documents, written: 0 };

  // A reset keeps the company document and its managers, and removes everything else.
  // The company is never deleted as a whole: with Functions running, schedule triggers
  // may write into it again while it is being removed.
  for (const child of await db.doc(`organizations/${org}`).listCollections()) {
    if (child.id !== "members") await db.recursiveDelete(child);
  }
  await removeDemoVisitors({ db, auth }, org);
  const uid = await demoManagerAccount(auth, password);
  await provisionOrganization({ db, auth }, exists
    ? { project, action: "add-manager", org, uid, apply: true }
    : { project, action: "create", org, uid, name: demoCompanyName, apply: true });
  // The demo phone beside the manager screen shows this cleaner and this client's owner portal.
  await db.doc(`organizations/${org}`).set({
    demo: true, demoPhoneCleanerId: company.cleaners[0].id, demoOwnerClientId: company.clients[0].id,
  }, { merge: true });

  let written = 0;
  for (let index = 0; index < documents.length; index += 400) {
    const batch = db.batch();
    for (const [path, data] of documents.slice(index, index + 400)) batch.set(db.doc(path), data);
    await batch.commit();
    written += Math.min(400, documents.length - index);
  }
  return { company, documents, written, managerUid: uid };
}

async function main() {
  const command = parseDemoCommand(process.argv.slice(2));
  const password = process.env.CLEANFLOW_DEMO_MANAGER_PASSWORD
    || (command.emulated ? `demo-${randomBytes(9).toString("base64url")}` : "");
  if (command.apply && !command.emulated && password.length < 12) {
    fail("Set CLEANFLOW_DEMO_MANAGER_PASSWORD (12+ characters) for a real project.");
  }
  console.log(`Project ${command.project}. ${command.apply ? "Apply" : "Preview"}: demo company ${command.org} for ${command.today}.`);
  const app = initializeApp({ projectId: command.project }, "demo-seed");
  try {
    const result = await seedDemoCompany({ db: getFirestore(app), auth: getAuth(app) }, command, { password });
    const counts = Object.fromEntries(["clients", "properties", "cleaners", "jobs", "payouts", "issues"]
      .map((name) => [name, result.company[name].length]));
    console.log(`Documents: ${result.documents.length} (${JSON.stringify(counts)}).`);
    if (!command.apply) {
      console.log("Preview only. Nothing was written. Repeat with --apply.");
      return;
    }
    console.log(`Written: ${result.written}. Manager login: ${demoManagerEmail}`);
    if (command.emulated && !process.env.CLEANFLOW_DEMO_MANAGER_PASSWORD) console.log(`Emulator password: ${password}`);
  } finally {
    await deleteApp(app);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof DemoSeedError || error?.constructor?.name === "ProvisioningError"
      ? error.message : `Demo seed did not complete: ${error?.code ?? "unknown error"}`);
    process.exitCode = 1;
  });
}
