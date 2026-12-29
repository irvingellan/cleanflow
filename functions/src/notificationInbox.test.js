import { describe, expect, it, vi } from "vitest";
import { listNotificationInboxForRequest } from "./notificationInbox.js";

const organizationId = "sample-org", cleanerId = "recipient", sessionId = "current";
const auth = { uid: "account", token: { cleanerHub: { organizationId, cleanerId, sessionId } } };
const first = { jobId: "active-job", scheduleRevision: 2 };

function databaseFixture(records, feed = null) {
  function reference(path) {
    const ref = { path, id: path.split("/").at(-1), doc: id => reference(path + "/" + id), collection: id => reference(path + "/" + id) };
    if (feed && ref.path === feed.path) ref.where = ref.orderBy = ref.limit = () => ref;
    return ref;
  }
  const read = ref => ({ ref, data: () => records[ref.path] });
  const getAll = vi.fn(async (...refs) => refs.map(read));
  const database = {
    doc: reference, collection: reference,
    runTransaction: vi.fn(async body => body({ get: ref => ref.path === feed?.path ? feed : read(ref), getAll })),
  };
  return { database, getAll };
}

function query(database, data, caller = auth) {
  return listNotificationInboxForRequest(database, { organizationId, request: { auth: caller, data: { role: "CLEANER", ...data } } });
}

describe("bounded lookup for older materialized schedules", () => {
  it("reads unique source documents, returns only the current recipient's revisions, and never opens a write transaction", async () => {
    const root = "organizations/" + organizationId;
    const jobPath = root + "/jobs/active-job";
    const source = {
      organizationId, schemaVersion: 2, operationalStatus: "ASSIGNED", assignedCleanerIds: [cleanerId],
      scheduledDate: "2026-11-23", scheduleRevision: 2,
      scheduleConfirmation: { revision: 2, byCleaner: { [cleanerId]: { state: "PENDING", assignmentId: "assignment" } } },
    };
    const { database, getAll } = databaseFixture({
      [root + "/members/account"]: { organizationId, cleanerId, sessionId, role: "CLEANER", active: true },
      [root + "/cleaners/recipient"]: { active: true },
      [jobPath]: source,
      [root + "/jobs/other-job"]: { ...source, assignedCleanerIds: ["different"] },
      [jobPath + "/assignments/assignment"]: { organizationId, cleanerId, jobId: first.jobId, isActive: true },
      [jobPath + "/scheduleHistory/2"]: {
        scheduleRevision: 2, previousScheduledDate: "2026-11-21", newScheduledDate: source.scheduledDate,
      },
    });
    const result = await query(database, { agendaRevisions: [first, { ...first, scheduleRevision: 1 },
      { ...first, jobId: "other-job" }, { ...first, jobId: "unknown-job" }] });
    expect(result).toEqual({ confirmations: [{ ...first, reschedule: {
      state: "PENDING", scheduleRevision: 2, scheduledDate: "2026-11-23", scheduledStart: null, previousScheduledDate: "2026-11-21",
    } }] });
    expect(database.runTransaction.mock.calls[0][1]).toEqual({ readOnly: true });
    expect(getAll.mock.calls.map(refs => refs.map(ref => ref.path))).toEqual([
      [jobPath, root + "/jobs/other-job", root + "/jobs/unknown-job"], [jobPath + "/assignments/assignment", jobPath + "/scheduleHistory/2"],
    ]);
  });

  it("rejects a manager, revoked session and mismatched organization without reading jobs", async () => {
    const { database, getAll } = databaseFixture({});
    await expect(query(database, { role: "MANAGER", agendaRevisions: [first] })).rejects.toMatchObject({ code: "permission-denied" });
    await expect(query(database, { agendaRevisions: [first] })).rejects.toMatchObject({ code: "permission-denied" });
    const foreign = { ...auth, token: { cleanerHub: { ...auth.token.cleanerHub, organizationId: "other" } } };
    await expect(query(database, { agendaRevisions: [first] }, foreign)).rejects.toMatchObject({ code: "permission-denied" });
    expect(getAll).not.toHaveBeenCalled();
  });

  it("rejects empty, oversized, duplicate and malformed pair lists and mixed modes before fetching documents", async () => {
    const { database } = databaseFixture({});
    const oversized = Array.from({ length: 26 }, (_, i) => ({ ...first, jobId: String(i) }));
    for (const data of [
      { agendaRevisions: [] }, { agendaRevisions: oversized }, { agendaRevisions: [first, first] },
      { agendaRevisions: [null] }, { agendaRevisions: [{ ...first, jobId: "../job" }] },
      { agendaRevisions: [{ ...first, jobId: " " }] }, { agendaRevisions: [{ ...first, scheduleRevision: 0 }] },
      { agendaRevisions: [{ ...first, cleanerId: "other" }] }, { agendaRevisions: [first], pageSize: 1 },
    ]) {
      await expect(query(database, data)).rejects.toMatchObject({ code: "invalid-argument" });
    }
    expect(database.runTransaction).not.toHaveBeenCalled();
  });
});

it("includes a Job locator only beside a currently authorized schedule response", async () => {
  const root = "organizations/" + organizationId;
  const feed = { path: root + "/cleanerNotificationInboxes/recipient/items" };
  const events = [
    ["RESCHEDULED", "owned", 3], ["RESCHEDULED", "owned", 2], ["RESCHEDULED", "removed", 3],
    ["RESCHEDULED", "missing", 3], ["UNASSIGNED", "removed", 3], ["ASSIGNED", "owned", 3],
  ];
  feed.docs = events.map(([type, jobId, scheduleRevision], i) => {
    const id = String(i).padStart(64, "0");
    return { id, data: () => ({
      organizationId, cleanerId, jobId, scheduleRevision, type, eventId: id,
      eventVersion: 1, processingState: "STORED", createdAt: { toMillis: () => 1 },
    }) };
  });
  feed.size = feed.docs.length;
  const source = {
    organizationId, assignedCleanerId: cleanerId, operationalStatus: "ASSIGNED", scheduleRevision: 3,
    scheduledDate: "2026-11-23", scheduleConfirmation: { revision: 3, byCleaner: { [cleanerId]: { state: "PENDING", assignmentId: null } } },
  };
  const { database } = databaseFixture({
    [root + "/members/account"]: { organizationId, cleanerId, sessionId, role: "CLEANER", active: true },
    [root + "/cleaners/recipient"]: { active: true },
    [root + "/jobs/owned"]: source,
    [root + "/jobs/removed"]: { ...source, assignedCleanerId: "replacement" },
  }, feed);
  const { items } = await query(database, {});
  expect(items[0]).toMatchObject({ openable: true, jobId: "owned", reschedule: { state: "PENDING" } });
  for (const item of items.slice(1)) {
    expect(item).not.toHaveProperty("jobId");
    expect(item).not.toHaveProperty("reschedule");
  }
});

it("tells the manager which services still wait for their approval, whether or not the notice was read", async () => {
  const root = "organizations/" + organizationId;
  const feed = { path: root + "/managerNotificationInbox" };
  const events = [
    ["CHECKLIST_READY_FOR_REVIEW", "waiting"], ["CHECKLIST_READY_FOR_REVIEW", "approved"],
    ["CHECKLIST_READY_FOR_REVIEW", "cancelled"], ["CHECKLIST_READY_FOR_REVIEW", "deleted"], ["CLEANER_INTERESTED", "waiting"],
  ];
  const ids = events.map((_, i) => String(i).padStart(64, "0"));
  feed.docs = events.map(([type, jobId], i) => ({ id: ids[i], data: () => ({
    organizationId, jobId, type, eventId: ids[i], eventVersion: 1, processingState: "STORED", createdAt: { toMillis: () => 1 },
  }) }));
  feed.size = feed.docs.length;
  const job = { organizationId, propertyName: "Cedar Cottage", operationalStatus: "IN_PROGRESS" };
  const { database } = databaseFixture({
    [root + "/members/manager"]: { organizationId, role: "MANAGER", active: true },
    [root + "/jobs/waiting"]: job,
    [root + "/jobs/approved"]: { ...job, operationalStatus: "COMPLETED" },
    [root + "/jobs/cancelled"]: { ...job, archivedAt: { toMillis: () => 2 } },
    [root + "/notificationInboxReadStates/manager/items/" + ids[0]]: { readAt: { toMillis: () => 3 } },
  }, feed);
  const { items } = await query(database, { role: "MANAGER" }, { uid: "manager", token: {} });
  expect(items.map(({ read, reviewPending }) => [read, reviewPending])).toEqual([
    [true, true], [false, false], [false, false], [false, undefined], [false, undefined],
  ]);
});

it("says how many services one notice speaks for, and only a number it can trust", async () => {
  const root = "organizations/" + organizationId;
  const feed = { path: root + "/cleanerNotificationInboxes/recipient/items" };
  const events = [["ASSIGNED", 7], ["CANCELLED", 3], ["ASSIGNED", undefined], ["ASSIGNED", "7"], ["ASSIGNED", 1]];
  feed.docs = events.map(([type, serviceCount], i) => {
    const id = String(i).padStart(64, "0");
    return { id, data: () => ({
      organizationId, cleanerId, jobId: "owned", type, eventId: id, serviceCount,
      eventVersion: 1, processingState: "STORED", createdAt: { toMillis: () => 1 },
    }) };
  });
  feed.size = feed.docs.length;
  const { database } = databaseFixture({
    [root + "/members/account"]: { organizationId, cleanerId, sessionId, role: "CLEANER", active: true },
    [root + "/cleaners/recipient"]: { active: true },
    [root + "/jobs/owned"]: { organizationId, assignedCleanerId: cleanerId, operationalStatus: "ASSIGNED" },
  }, feed);
  const { items } = await query(database, {});
  expect(items.map((item) => item.serviceCount)).toEqual([7, 3, undefined, undefined, undefined]);
});

it("allows a completed job push only for the pending question", async () => {
  const { cleanerNotificationTarget } = await import("./notificationInbox.js");
  const { inboxEventRecord, inboxEventId } = await import("./notificationInboxEvents.js");
  const event = inboxEventRecord({ eventId: inboxEventId("q"), organizationId, cleanerId, jobId: "job", type: "PAY_QUESTION", proposalId: "q" });
  const org = databaseFixture({}).database.doc("organizations/" + organizationId);
  const collection = org.collection;
  org.collection = name => {
    const jobs = collection(name);
    const doc = jobs.doc;
    jobs.doc = id => ({ ...doc(id), collection: () => ({ where: () => ({}) }) });
    return jobs;
  };
  for (const state of ["PENDING", "DECLINED"]) {
    const transaction = { get: async ref => ref.path?.endsWith("/job")
      ? { data: () => ({ organizationId, schemaVersion: 2, assignedCleanerIds: [cleanerId], operationalStatus: "COMPLETED" }) }
      : { docs: [{ data: () => ({ cleanerId, isActive: true, payProposal: { proposalId: "q", state } }) }] } };
    expect(Boolean(await cleanerNotificationTarget(transaction, org, event, { organizationId, cleanerId }))).toBe(state === "PENDING");
  }
});
