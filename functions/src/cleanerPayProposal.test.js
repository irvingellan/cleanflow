import { expect, it, vi } from "vitest";
import { askCleanerPayChangeForManager, answerPayProposalForCleaner } from "./cleanerPayProposal.js";
import { adjustCleanerPayForManager } from "./cleanerPayAdjustment.js";

vi.mock("./cleanerHubAccess.js", () => ({ assertSessionForMutation: vi.fn() }));
vi.mock("./mission2WriteControl.js", () => ({ requireMission2Writes: vi.fn() }));

const organizationId = "test-org";
const jobId = "test-job";
const root = `organizations/${organizationId}`;
const jobPath = `${root}/jobs/${jobId}`;
const request = { jobId, assignmentId: "a1", amountCents: 9000, reason: "Extra cleaning this week" };

function setup({ job = {}, assignment = {}, teammate = {}, others = [], receipts = [], offers = {}, member = { role: "MANAGER", active: true } } = {}) {
  const writes = [];
  const storedJob = { organizationId, schemaVersion: 2, operationalStatus: "COMPLETED", clientPrice: 200,
    cleanerPayout: 100, assignedCleanerIds: ["first", "second"], ...job };
  const data = value => ({ data: () => value });
  const collection = path => ({
    doc: (id = "history") => ({ id, path: `${path}/${id}`, collection: name => collection(`${path}/${id}/${name}`) }),
    where: () => ({ path, limit: () => ({ path }) }),
  });
  const docs = [["a1", { cleanerId: "first", cleanerNameSnapshot: "Alex", isActive: true, source: "MANAGER_DIRECT", ...assignment }],
    ["a2", { cleanerId: "second", isActive: true, source: "MANAGER_DIRECT", ...teammate }], ...others]
    .map(([id, value]) => ({ ...data(value), id, ref: { path: `${jobPath}/assignments/${id}` } }));
  const transaction = {
    get: async ref => {
      expect(writes).toHaveLength(0);
      const path = ref.path ?? ref;
      if (path === `${root}/members/manager`) return data(member);
      if (path === jobPath) return data(storedJob);
      if (path === `${root}/payouts`) return { docs: receipts.map(data), empty: receipts.length === 0 };
      if (path === `${jobPath}/assignments`) return { docs, size: docs.length };
      if (path.startsWith(`${jobPath}/offers/`)) return data(offers[path.split("/").at(-1)]);
      throw new Error(`Unexpected read ${path}`);
    },
    update: (ref, changes) => writes.push({ path: ref.path, changes }),
    create: (ref, changes) => writes.push({ path: ref.path, changes }),
  };
  const db = {
    doc: path => ({ id: organizationId, collection: name => collection(`${path}/${name}`), path }),
    runTransaction: run => run(transaction),
  };
  return { db, writes, call: (changes = {}) => adjustCleanerPayForManager(db,
    { auth: { uid: "manager" }, data: { ...request, ...changes } }, organizationId) };
}

const pending = { state: "PENDING", proposalId: "previous", amountCents: 9000, fromCents: 5000, byUid: "manager" };
const ask = (db, amountCents = 9000) => askCleanerPayChangeForManager(db,
  { auth: { uid: "manager" }, data: { jobId, assignmentId: "a1", amountCents } }, organizationId);
const answer = (db, decision = "ACCEPTED", cleanerId = "first") => answerPayProposalForCleaner(db,
  { organizationId, cleanerId, uid: "account", sessionId: "session", jobId, proposalId: "previous", decision });

it("asks only the first cleaner and keeps money out of the notice", async () => {
  const { db, writes } = setup();
  const result = await ask(db);
  expect(writes[0].path).toBe(`${jobPath}/assignments/a1`);
  expect(writes[0].changes.payProposal).toMatchObject({ ...pending, ...result });
  expect(writes[1].changes).toMatchObject({ type: "PAY_QUESTION", cleanerId: "first", proposalId: result.proposalId });
  expect(writes[1].changes).not.toHaveProperty("amountCents");
  expect(writes[1].changes).not.toHaveProperty("fromCents");
  expect(writes).toHaveLength(2);
});

it("reuses, replaces or withdraws the pending question", async () => {
  const { db, writes } = setup({ assignment: { payProposal: pending } });
  expect(await ask(db)).toEqual({ state: "PENDING", proposalId: "previous" });
  expect(writes).toHaveLength(0);
  expect((await ask(db, 8000)).proposalId).not.toBe("previous");
  // The team changed and so did her share: the old question cannot be answered any more.
  const outdated = setup({ assignment: { payProposal: { ...pending, fromCents: 4000 } } });
  expect((await ask(outdated.db)).proposalId).not.toBe("previous");
  expect(outdated.writes[0].changes.payProposal).toMatchObject({ amountCents: 9000, fromCents: 5000, state: "PENDING" });
  for (const payProposal of [pending, null]) {
    const item = setup({ assignment: { payProposal } });
    expect(await ask(item.db, null)).toEqual({ state: "WITHDRAWN" });
    expect(item.writes).toHaveLength(payProposal ? 1 : 0);
  }
});

it.each([[{}, "same-amount", 5000], [{ job: { pay: { mode: "HOURLY" } } }, "hourly-not-supported"],
  [{ job: { archivedAt: {} } }, "job-not-adjustable"], [{ job: { payoutId: "paid" } }, "cleaner-already-paid"],
  [{ job: { assignedCleanerIds: ["second"] } }, "assignment-unavailable"]])("rejects %j", async (options, reason, amount) => {
  await expect(ask(setup(options).db, amount)).rejects.toMatchObject({ details: { reason } });
});

it.each(["ACCEPTED", "DECLINED"])("records %s once", async decision => {
  const item = setup({ assignment: { payProposal: pending } });
  expect(await answer(item.db, decision)).toEqual({ state: decision, proposalId: "previous" });
  expect(item.writes[0].changes.payProposal.state).toBe(decision);
  const accepted = decision === "ACCEPTED";
  const eventType = accepted ? "PAY_ACCEPTED" : "PAY_DECLINED";
  expect(item.writes.at(-2).changes).toMatchObject({ eventType, proposalId: "previous", cleanerId: "first" });
  expect(item.writes.at(-1).changes).toMatchObject({ type: eventType, automaticOffer: { cleanerLabel: "Alex" } });
  if (accepted) {
    expect(item.writes[0].changes.payAdjustment).toMatchObject({ amountCents: 9000, byUid: "manager", acceptedByCleaner: true });
    expect(item.writes[1].changes).toEqual({ hasPayAdjustments: true });
    expect(item.writes[2].changes).toMatchObject({
      kind: "PAY_ADJUSTMENT", byUid: "manager", reason: "Accepted by the cleaner", acceptedByCleaner: true,
      before: { payoutCents: 5000 }, after: { payoutCents: 9000 },
    });
  } else {
    expect(Object.keys(item.writes[0].changes)).toEqual(["payProposal"]);
    expect(item.writes).toHaveLength(3);
  }
  expect(item.writes.some(w => w.changes.acceptedByCleaner)).toBe(decision === "ACCEPTED");
  const retry = setup({ assignment: { payProposal: { ...pending, state: decision } } });
  await answer(retry.db, decision);
  expect(retry.writes).toHaveLength(0);
});

it("rejects stale or paid answers", async () => {
  for (const job of [{ archivedAt: {} }, { assignedCleanerIds: ["second"] }, { payoutId: "paid" }, { operationalStatus: "OPEN" }]) {
    await expect(answer(setup({ job, assignment: { payProposal: pending } }).db)).rejects.toMatchObject({
      details: { reason: job.payoutId ? "cleaner-already-paid" : "stale-proposal" },
    });
  }
  await expect(answer(setup().db)).rejects.toMatchObject({ details: { reason: "stale-proposal" } });
});

it("closes a pending question on manual adjustment", async () => {
  const item = setup({ assignment: { payProposal: pending } });
  await item.call();
  expect(item.writes[0].changes.payProposal.constructor.name).toMatch(/Delete/);
  const reset = setup({ assignment: { payProposal: pending } });
  await reset.call({ amountCents: null });
  expect(reset.writes[0].changes.payProposal.constructor.name).toMatch(/Delete/);
});

it("requires manager access and a valid amount", async () => {
  await expect(ask(setup({ member: { role: "CLEANER", active: true } }).db)).rejects.toMatchObject({ code: "permission-denied" });
  await expect(ask(setup().db, 0)).rejects.toMatchObject({ code: "invalid-argument" });
});

it.each([
  [{ assignment: { source: undefined } }, "agreement-needs-review"],
  [{ assignment: { paySnapshot: { offeredPay: { mode: "HOURLY", rateCents: 3000 } } } }, "hourly-not-supported"],
  [{ others: [["extra", { cleanerId: "first", isActive: true }]] }, "assignment-unavailable"],
])("checks the personal agreement %j", async (options, reason) => {
  await expect(ask(setup(options).db)).rejects.toMatchObject({ details: { reason } });
});

it("rejects a teammate, a replaced question and a changed decision", async () => {
  const options = { assignment: { payProposal: pending } };
  for (const promise of [
    answer(setup(options).db, "DECLINED", "second"),
    answer(setup({ assignment: { payProposal: { ...pending, proposalId: "later" } } }).db),
    answer(setup({ assignment: { payProposal: { ...pending, state: "DECLINED" } } }).db),
  ]) {
    await expect(promise).rejects.toMatchObject({ details: { reason: "stale-proposal" } });
  }
});
