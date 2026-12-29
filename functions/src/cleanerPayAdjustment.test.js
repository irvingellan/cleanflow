import { describe, expect, it } from "vitest";
import { adjustCleanerPayForManager } from "./cleanerPayAdjustment.js";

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
    doc: (id = "history") => ({ path: `${path}/${id}`, collection: name => collection(`${path}/${id}/${name}`) }),
    where: () => ({ path, limit: () => ({ path }) }),
  });
  const docs = [["a1", { cleanerId: "first", isActive: true, source: "MANAGER_DIRECT", ...assignment }],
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
  const db = { doc: path => ({ collection: name => collection(`${path}/${name}`), path }), runTransaction: run => run(transaction) };
  return { writes, call: (changes = {}) => adjustCleanerPayForManager(db,
    { auth: { uid: "manager" }, data: { ...request, ...changes } }, organizationId) };
}

describe("cleaner pay adjustment", () => {
  it("changes only that assignment and records who, why, before and after", async () => {
    const { call, writes } = setup();
    await expect(call({ reason: "  Extra cleaning this week  " })).resolves.toEqual({ unchanged: false });
    expect(writes.map(write => write.path)).toEqual([`${jobPath}/assignments/a1`, jobPath, `${jobPath}/corrections/history`]);
    expect(Object.keys(writes[0].changes)).toEqual(["payAdjustment"]);
    // The only Job field is the marker that makes the Rules refuse a payout from an older app build.
    expect(writes[1].changes).toEqual({ hasPayAdjustments: true });
    expect(writes[0].changes.payAdjustment).toMatchObject({ amountCents: 9000, byUid: "manager", at: expect.anything() });
    expect(writes[0].changes.payAdjustment).not.toHaveProperty("reason");
    expect(writes[0].changes.payAdjustment).not.toHaveProperty("acceptedByCleaner");
    expect(writes[2].changes).toMatchObject({
      kind: "PAY_ADJUSTMENT", reason: "Extra cleaning this week", byUid: "manager", afterPayout: false, at: expect.anything(),
      before: { assignmentId: "a1", cleanerId: "first", payoutCents: 5000 },
      after: { assignmentId: "a1", cleanerId: "first", payoutCents: 9000 },
    });
  });

  it("keeps the accepted offer and returns to its amount when the adjustment is removed", async () => {
    const offers = { "offer-1": { cleanerId: "first", status: "ACCEPTED", offeredCompensation: 61.25 } };
    const fromOffer = { source: "OFFER", sourceOfferId: "offer-1" };
    const first = setup({ assignment: fromOffer, offers });
    await first.call();
    expect(first.writes.some(write => write.path.includes("/offers/"))).toBe(false);
    expect(first.writes[2].changes.before.payoutCents).toBe(6125);

    const adjusted = { ...fromOffer, payAdjustment: { amountCents: 9000 } };
    const undo = setup({ job: { hasPayAdjustments: true }, assignment: adjusted, offers });
    await undo.call({ amountCents: null });
    expect(undo.writes[0].changes.payAdjustment.constructor.name).toMatch(/Delete/);
    expect(undo.writes[1].path).toBe(jobPath);
    expect(undo.writes[1].changes.hasPayAdjustments.constructor.name).toMatch(/Delete/);
    expect(undo.writes[2].changes).toMatchObject({ before: { payoutCents: 9000 }, after: { payoutCents: 6125 } });

    // A teammate is still adjusted, so the marker stays.
    const partial = setup({ job: { hasPayAdjustments: true }, assignment: adjusted, offers, teammate: { payAdjustment: { amountCents: 7000 } } });
    await partial.call({ amountCents: null });
    expect(partial.writes.map(write => write.path)).toEqual([`${jobPath}/assignments/a1`, `${jobPath}/corrections/history`]);
  });

  it("does nothing when the amount is already the same", async () => {
    for (const [options, amountCents] of [
      [{}, 5000], [{}, null], [{ assignment: { payAdjustment: { amountCents: 9000 } } }, 9000],
    ]) {
      const { call, writes } = setup(options);
      await expect(call({ amountCents })).resolves.toEqual({ unchanged: true });
      expect(writes).toEqual([]);
    }
  });

  it.each([
    ["a share linked on the Job", { job: { payoutIdsByCleaner: { first: "receipt" } } }],
    ["a payout record without a link", { receipts: [{ cleanerId: "first" }] }],
    ["a legacy whole-Job payout", { job: { payoutId: "legacy" } }],
  ])("never changes a paid cleaner: %s", async (_name, options) => {
    const { call, writes } = setup(options);
    await expect(call()).rejects.toMatchObject({ code: "failed-precondition", details: { reason: "cleaner-already-paid" } });
    await expect(call({ amountCents: null })).rejects.toMatchObject({ code: "failed-precondition" });
    expect(writes).toEqual([]);
  });

  it("still adjusts an unpaid teammate and marks the record as made after a payout", async () => {
    const { call, writes } = setup({ job: { payoutIdsByCleaner: { second: "receipt" } }, receipts: [{ cleanerId: "second" }] });
    await call();
    expect(writes[2].changes.afterPayout).toBe(true);
  });

  it("requires approved hours before adjusting hourly pay", async () => {
    const hourly = { pay: { mode: "HOURLY", rateCents: 2500 } };
    const waiting = setup({ job: hourly, assignment: { reportedWork: { minutes: 120 } } });
    await expect(waiting.call()).rejects.toMatchObject({ details: { reason: "hours-not-approved" } });
    expect(waiting.writes).toEqual([]);
    const approved = setup({ job: hourly, assignment: { approvedWork: { minutes: 120 }, payoutCents: 5000 } });
    await approved.call();
    expect(approved.writes[2].changes.before.payoutCents).toBe(5000);
  });

  it.each([
    ["an archived service", { job: { archivedAt: 1 } }, "job-not-adjustable"],
    ["a service without a cleaner yet", { job: { operationalStatus: "OFFERED" } }, "job-not-adjustable"],
    ["a cleaner outside the team", { job: { assignedCleanerIds: ["second"] } }, "assignment-unavailable"],
    ["two active assignments for one cleaner", { others: [["a3", { cleanerId: "first", isActive: true }]] }, "assignment-unavailable"],
    ["an assignment from another service", { assignment: { jobId: "another-job" } }, "assignment-unavailable"],
    ["an accepted offer that belongs to someone else", { assignment: { source: "OFFER", sourceOfferId: "offer-1" },
      offers: { "offer-1": { cleanerId: "second", status: "ACCEPTED", offeredCompensation: 50 } } }, "agreement-needs-review"],
    ["a direct assignment that also names an offer", { assignment: { sourceOfferId: "offer-1" },
      offers: { "offer-1": { cleanerId: "first", status: "ACCEPTED", offeredCompensation: 50 } } }, "agreement-needs-review"],
    ["an assignment without a known source", { assignment: { source: undefined } }, "agreement-needs-review"],
  ])("refuses %s", async (_name, options, reason) => {
    const { call, writes } = setup(options);
    await expect(call()).rejects.toMatchObject({ code: "failed-precondition", details: { reason } });
    expect(writes).toEqual([]);
  });

  it("refuses invalid input and anyone who is not an active manager", async () => {
    for (const changes of [{ amountCents: 0 }, { amountCents: -1 }, { amountCents: 10.5 }, { amountCents: "9000" }, { amountCents: undefined },
      { amountCents: 10_000_001 }, { reason: "ab" }, { reason: "x".repeat(201) }, { reason: undefined }, { jobId: "a/b" }, { assignmentId: "" }]) {
      const { call, writes } = setup();
      await expect(call(changes)).rejects.toMatchObject({ code: "invalid-argument" });
      expect(writes).toEqual([]);
    }
    for (const member of [undefined, { role: "CLEANER", active: true }, { role: "MANAGER", active: false }]) {
      const { call, writes } = setup({ member: member ?? null });
      await expect(call()).rejects.toMatchObject({ code: "permission-denied" });
      expect(writes).toEqual([]);
    }
    await expect(setup({ job: { organizationId: "other-org" } }).call()).rejects.toMatchObject({ code: "not-found" });
  });
});
