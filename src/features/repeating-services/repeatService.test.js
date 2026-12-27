import { beforeEach, describe, expect, it, vi } from "vitest";

const firebase = vi.hoisted(() => ({
  collection: vi.fn((_db, ...path) => ({ path: path.join("/") })),
  doc: vi.fn(), runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => "now"), deleteField: vi.fn(() => "removed"),
  query: vi.fn((source, ...constraints) => ({ ...source, constraints })),
  where: vi.fn((...filter) => filter), orderBy: vi.fn((...order) => ["order", ...order]), limit: vi.fn((count) => ["limit", count]),
  startAfter: vi.fn(), getDocs: vi.fn(),
  addDoc: vi.fn(), getDoc: vi.fn(), getDocFromServer: vi.fn(), onSnapshot: vi.fn(), updateDoc: vi.fn(),
}));
vi.mock("firebase/firestore", () => firebase);
vi.mock("firebase/firestore/lite", () => firebase);
const callable = vi.hoisted(() => vi.fn());
vi.mock("firebase/functions", () => ({ httpsCallable: vi.fn((_functions, name) => (data) => callable(name, data)) }));
vi.mock("../../services/firebase/client.js", () => ({ db: {}, functions: {} }));
vi.mock("../../services/firebase/serverReads.js", () => ({ serverFirestore: () => ({}), withReadDeadline: (read) => read }));
vi.mock("../availability/managerAvailabilityService.js", () => ({ readCurrentAndUpcomingAvailability: vi.fn() }));

import { readCurrentAndUpcomingAvailability } from "../availability/managerAvailabilityService.js";
import {
  archiveRepeatedJobs, assignCleanerToRepeat, createRepeatedJobs, endRepeat, getCleanerDaysFrom, getEndingRepeats, getPropertyJobsFrom,
} from "./repeatService.js";

const jobsPath = "organizations/cleanflow-demo/jobs";
const rule = { frequency: "WEEKLY", weekdays: [2] };
const input = { propertyId: "house", propertyName: "Sample house", clientName: "Sample client", scheduledDate: "ignored",
  scheduledStart: "11:00", clientPrice: 180, cleanerPayout: 90, notes: "Keys at the door", serviceType: "STANDARD" };
let records;
let writes;

beforeEach(() => {
  vi.clearAllMocks();
  records = {};
  writes = [];
  let created = 0;
  firebase.doc.mockImplementation((source, ...path) => {
    const id = path.at(-1) ?? `new-${created += 1}`;
    return { id, path: `${path.length ? path.join("/") : `${source.path}/${id}`}` };
  });
  firebase.runTransaction.mockImplementation(async (_db, body) => {
    const pending = [];
    const result = await body({
      get: async ({ path, id }) => ({ id, exists: () => Boolean(records[path]), data: () => records[path] }),
      set: ({ path }, data) => pending.push(["set", path, data]),
      update: ({ path }, data) => pending.push(["update", path, data]),
    });
    writes.push(...pending);
    return result;
  });
});

const rejectedAsChanged = (action) => expect(action).rejects.toMatchObject({ code: "repeat-changed" });

describe("creating services that repeat", () => {
  it("creates all of them in one write, and only the last one knows where the repetition ends", async () => {
    const jobs = await createRepeatedJobs(input, { rule, dates: ["2027-01-05", "2027-01-12", "2027-01-19"] });
    expect(firebase.runTransaction).toHaveBeenCalledTimes(1);
    expect(writes.map(([kind, path]) => [kind, path])).toEqual(["new-1", "new-2", "new-3"].map((id) => ["set", `${jobsPath}/${id}`]));
    expect(writes.map(([, , data]) => data)).toEqual([
      ["2027-01-05", {}], ["2027-01-12", {}], ["2027-01-19", { endsOn: "2027-01-19" }],
    ].map(([scheduledDate, end]) => expect.objectContaining({
      organizationId: "cleanflow-demo", scheduledDate, scheduledStart: "11:00", propertyId: "house", clientPrice: 180, cleanerPayout: 90,
      operationalStatus: "UNASSIGNED", assignedCleanerIds: [], checklistContextRevision: 0, createdAt: "now",
      repeat: { ...rule, seriesId: "new-1", ...end },
    })));
    expect(jobs.map(({ id, scheduledDate }) => [id, scheduledDate])).toEqual([
      ["new-1", "2027-01-05"], ["new-2", "2027-01-12"], ["new-3", "2027-01-19"],
    ]);
    expect(jobs[0].repeat).toEqual({ ...rule, seriesId: "new-1" });
  });

  it("gives the guest's name to the first service only", async () => {
    const jobs = await createRepeatedJobs({ ...input, guestName: "Sample guest" }, { rule, dates: ["2027-01-05", "2027-01-12"] });
    expect(jobs.map(({ guestName }) => guestName ?? null)).toEqual(["Sample guest", null]);
    expect(writes[1][2]).not.toHaveProperty("guestName");
  });

  it("turns a service that already exists into the first one", async () => {
    records[`${jobsPath}/single`] = { scheduledDate: "2027-01-05", operationalStatus: "ASSIGNED" };
    await createRepeatedJobs(input, { rule, dates: ["2027-01-12"], start: { id: "single", repeat: null } });
    expect(writes[0]).toEqual(["update", `${jobsPath}/single`, { repeat: { ...rule, seriesId: "single" } }]);
    expect(writes[1][2].repeat).toEqual({ ...rule, seriesId: "single", endsOn: "2027-01-12" });
  });

  it("continues a repetition and moves its end", async () => {
    records[`${jobsPath}/last`] = { repeat: { ...rule, seriesId: "first", endsOn: "2027-01-19" }, archivedAt: "deleted on its own" };
    await createRepeatedJobs(input, { rule, dates: ["2027-01-26", "2027-02-02"], end: { seriesId: "first", ids: ["last"] } });
    expect(writes[0]).toEqual(["update", `${jobsPath}/last`, { "repeat.endsOn": "removed" }]);
    expect(writes.slice(1).map(([, , { repeat }]) => repeat)).toEqual([
      { ...rule, seriesId: "first" }, { ...rule, seriesId: "first", endsOn: "2027-02-02" },
    ]);
  });

  it("mends a repetition that two people continued at the same time", async () => {
    records[`${jobsPath}/last`] = { repeat: { ...rule, seriesId: "first", endsOn: "2027-01-19" } };
    records[`${jobsPath}/later`] = { repeat: { ...rule, seriesId: "first", endsOn: "2027-02-02" } };
    await createRepeatedJobs(input, { rule, dates: ["2027-02-09"], end: { seriesId: "first", ids: ["last", "later"] } });
    expect(writes.slice(0, 2)).toEqual(["last", "later"].map((id) => ["update", `${jobsPath}/${id}`, { "repeat.endsOn": "removed" }]));
    expect(writes[2][2].repeat.endsOn).toBe("2027-02-09");
  });

  it("writes nothing when another screen was faster", async () => {
    const dates = ["2027-01-26"];
    records[`${jobsPath}/last`] = { repeat: { ...rule, seriesId: "first" } };
    await rejectedAsChanged(createRepeatedJobs(input, { rule, dates, end: { seriesId: "first", ids: ["last"] } }));
    await rejectedAsChanged(createRepeatedJobs(input, { rule, dates, end: { seriesId: "first", ids: ["gone"] } }));
    await rejectedAsChanged(createRepeatedJobs(input, { rule, dates, start: { id: "last", repeat: null } }));
    records[`${jobsPath}/deleted`] = { archivedAt: "yesterday" };
    await rejectedAsChanged(createRepeatedJobs(input, { rule, dates, start: { id: "deleted", repeat: null } }));
    expect(writes).toEqual([]);
  });

  it("refuses an empty or oversized list before writing", async () => {
    for (const dates of [[], Array.from({ length: 61 }, () => "2027-01-05")]) {
      await expect(createRepeatedJobs(input, { rule, dates })).rejects.toThrow("between 1 and 60");
    }
    expect(firebase.runTransaction).not.toHaveBeenCalled();
  });
});

describe("stopping a repetition", () => {
  const reason = { reason: "CLIENT_CANCELLED", note: " Moved away " };
  const service = (scheduledDate, extra = {}) => ({
    schemaVersion: 2, scheduledDate, operationalStatus: "UNASSIGNED", assignedCleanerIds: [], checklistContextRevision: 1,
    repeat: { ...rule, seriesId: "first" }, ...extra,
  });
  const taken = (...assignedCleanerIds) => ({ operationalStatus: "ASSIGNED", assignedCleanerIds });
  const stop = (jobIds, extra = {}) => archiveRepeatedJobs(jobIds, { seriesId: "first", endIds: ["w4"], actorUid: "manager", archiveReason: reason, ...extra });

  beforeEach(() => {
    records[`${jobsPath}/w2`] = service("2027-01-12", taken("ana"));
    records[`${jobsPath}/w3`] = service("2027-01-19", taken("ana", "bia"));
    records[`${jobsPath}/w4`] = service("2027-01-26", { repeat: { ...rule, seriesId: "first", endsOn: "2027-01-26" } });
  });

  it("deletes the chosen services together, with the reason, and tells each cleaner once", async () => {
    await stop(["w4", "w3", "w2"]);
    const changes = Object.fromEntries(writes.map(([kind, path, data]) => [path.split("/").at(-1), { kind, ...data }]));
    for (const id of ["w2", "w3", "w4"]) {
      expect(changes[id]).toMatchObject({
        kind: "update", archivedAt: "now", archivedBy: "manager", archiveReason: "CLIENT_CANCELLED", archiveNote: "Moved away", checklistContextRevision: 2,
      });
    }
    expect(changes.w2.noticeGroup.counts).toEqual({ ana: 2 });
    expect(changes.w3.noticeGroup).toEqual({ id: changes.w2.noticeGroup.id, counts: { ana: 0, bia: 1 } });
    expect(changes.w4).not.toHaveProperty("noticeGroup");
    expect(changes.w4["repeat.endsOn"]).toBe("removed");
  });

  it("stops asking for more dates even when the last service stays", async () => {
    await stop(["w2"]);
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(["update", `${jobsPath}/w4`, { "repeat.endsOn": "removed" }]);
  });

  it("can stop without deleting anything", async () => {
    await endRepeat({ seriesId: "first", endIds: ["w4", "gone"] });
    expect(writes).toEqual([["update", `${jobsPath}/w4`, { "repeat.endsOn": "removed" }]]);
    writes = [];
    await endRepeat({ seriesId: "other", endIds: ["w4"] });
    expect(writes).toEqual([]);
  });

  it.each([
    ["was deleted", { archivedAt: "yesterday" }], ["started", { operationalStatus: "IN_PROGRESS" }],
    ["belongs to another repetition", { repeat: { ...rule, seriesId: "other" } }],
  ])("deletes nothing when one of them %s", async (_, change) => {
    Object.assign(records[`${jobsPath}/w3`], change);
    await rejectedAsChanged(stop(["w2", "w3"]));
    expect(writes).toEqual([]);
  });

  it("needs a reason and a list", async () => {
    await expect(stop(["w2"], { archiveReason: { reason: "OTHER", note: "" } })).rejects.toThrow("reason");
    await expect(stop([])).rejects.toThrow("between 1 and 60");
    expect(firebase.runTransaction).not.toHaveBeenCalled();
  });
});

describe("reading what is on those days", () => {
  const rows = (...list) => ({ docs: list.map(([id, data]) => ({ id, data: () => data })) });

  it("reads one house from a day on with the index that exists, nearest first", async () => {
    firebase.getDocs.mockResolvedValue(rows(["b", { scheduledDate: "2027-01-12" }], ["a", { scheduledDate: "2027-01-05", archivedAt: "x" }]));
    const { jobs, isPartial } = await getPropertyJobsFrom("house", "2027-01-05");
    expect(firebase.getDocs.mock.calls[0][0]).toMatchObject({ path: jobsPath, constraints: [
      ["propertyId", "==", "house"], ["scheduledDate", ">=", "2027-01-05"], ["order", "scheduledDate", "desc"], ["limit", 201],
    ] });
    expect(jobs.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(isPartial).toBe(false);
  });

  it("says when a house has more services than it read", async () => {
    firebase.getDocs.mockResolvedValue(rows(...Array.from({ length: 201 }, (_, index) => [`s${index}`, { scheduledDate: "2027-01-05" }])));
    await expect(getPropertyJobsFrom("house", "2027-01-05")).resolves.toMatchObject({ isPartial: true, jobs: { length: 200 } });
  });

  it("reads what one cleaner already has: her days off and her services, without the deleted ones", async () => {
    const blocks = [{ cleanerId: "ana", startDate: "2027-01-10", endDate: "2027-01-12" }];
    readCurrentAndUpcomingAvailability.mockResolvedValue(blocks);
    firebase.getDocs.mockResolvedValue(rows(["b", { scheduledDate: "2027-01-12" }], ["a", { scheduledDate: "2027-01-05", archivedAt: "x" }]));
    const days = await getCleanerDaysFrom("ana", "2027-01-05");
    expect(readCurrentAndUpcomingAvailability).toHaveBeenCalledWith("2027-01-05");
    expect(firebase.getDocs.mock.calls[0][0].constraints[0]).toEqual(["assignedCleanerIds", "array-contains", "ana"]);
    expect(days).toEqual({ blocks, jobs: [expect.objectContaining({ id: "b" })], isPartial: false });
  });

  it("finds the repetitions that end in a period with one field, so it needs no new index", async () => {
    firebase.getDocs.mockResolvedValue(rows(["last", { scheduledDate: "2027-01-19", repeat: { ...rule, seriesId: "first", endsOn: "2027-01-19" } }]));
    await expect(getEndingRepeats({ start: "2027-01-10", end: "2027-01-24" })).resolves.toHaveLength(1);
    expect(firebase.getDocs.mock.calls[0][0].constraints).toEqual([["repeat.endsOn", ">=", "2027-01-10"], ["repeat.endsOn", "<=", "2027-01-24"]]);
  });
});

describe("the same cleaner on several services", () => {
  it("asks the server for all of them at once", async () => {
    callable.mockResolvedValue({ data: { cleanerId: "ana", jobIds: ["w2", "w3"] } });
    await expect(assignCleanerToRepeat("ana", ["w3", "w2"])).resolves.toEqual(["w2", "w3"]);
    expect(callable).toHaveBeenCalledExactlyOnceWith("assignCleanerToRepeat", { cleanerId: "ana", jobIds: ["w3", "w2"] });
  });

  it("speaks of a change on another screen like the other actions do", async () => {
    for (const reason of ["repeat-changed", "assignment-mismatch"]) {
      callable.mockRejectedValue({ code: "functions/failed-precondition", details: { reason } });
      await rejectedAsChanged(assignCleanerToRepeat("ana", ["w2"]));
    }
    callable.mockRejectedValue({ code: "functions/unavailable" });
    await expect(assignCleanerToRepeat("ana", ["w2"])).rejects.toMatchObject({ code: "functions/unavailable" });
  });
});
