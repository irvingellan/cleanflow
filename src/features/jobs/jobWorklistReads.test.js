import { beforeEach, describe, expect, it, vi } from "vitest";

// The Jobs list must show every open service, even when deleted records (which
// keep their open status) fill the first page of the query.
const lite = vi.hoisted(() => ({ records: [], getDocs: null, queries: [] }));

vi.mock("firebase/firestore");
vi.mock("firebase/functions");
vi.mock("firebase/auth");
vi.mock("firebase/firestore/lite", () => {
  const matches = (record, [field, operator, value]) => {
    if (operator === "in") return value.includes(record[field]);
    if (operator === "==") return record[field] === value;
    // Firestore compares within one type: null and missing never match a date range.
    if (operator === ">") return record[field] instanceof Date && record[field] > value;
    throw new Error(`Unexpected operator in this test: ${operator}`);
  };
  lite.getDocs = vi.fn(async ({ constraints }) => {
    lite.queries.push(constraints);
    const wheres = constraints.filter((constraint) => constraint.where).map((constraint) => constraint.where);
    const order = constraints.find((constraint) => constraint.orderBy)?.orderBy;
    const cursor = constraints.find((constraint) => constraint.startAfter)?.startAfter;
    const max = constraints.find((constraint) => constraint.limit).limit;
    let rows = lite.records.filter((record) => wheres.every((where) => matches(record, where)));
    // Firestore leaves out documents that lack the ordering field.
    if (order) rows = rows.filter((record) => record[order[0]] !== undefined);
    rows = [...rows].sort((first, second) =>
      (order ? String(first[order[0]]).localeCompare(String(second[order[0]])) : 0)
        || first.id.localeCompare(second.id));
    if (cursor) rows = rows.slice(rows.findIndex((record) => record.id === cursor.id) + 1);
    return { docs: rows.slice(0, max).map((record) => ({ id: record.id, data: () => record })) };
  });
  return {
    getDocs: lite.getDocs,
    getDoc: vi.fn(),
    getFirestore: () => ({}),
    setLogLevel: () => {},
    connectFirestoreEmulator: () => {},
    collection: (_database, ...path) => ({ path: path.join("/") }),
    doc: (_database, ...path) => ({ path: path.join("/") }),
    query: (target, ...constraints) => ({ target, constraints }),
    where: (...condition) => ({ where: condition }),
    orderBy: (...order) => ({ orderBy: order }),
    limit: (count) => ({ limit: count }),
    startAfter: (cursor) => ({ startAfter: cursor }),
    documentId: () => "__name__",
    Timestamp: { fromDate: (date) => date },
  };
});
vi.mock("../../services/firebase/client.js", () => ({
  db: {}, functions: {}, firebaseApp: {}, useFirebaseEmulators: false, emulatorPorts: {},
}));

import { getJobs } from "./jobService.js";

function record(index, overrides = {}) {
  return {
    id: `job-${String(index).padStart(4, "0")}`,
    propertyId: "property-a",
    propertyName: "Sample House",
    operationalStatus: "ASSIGNED",
    scheduledDate: `2027-01-${String((index % 28) + 1).padStart(2, "0")}`,
    scheduledStart: "11:00",
    ...overrides,
  };
}

const ids = (jobs) => jobs.map((job) => job.id).sort();

describe("Jobs list reads", () => {
  beforeEach(() => {
    lite.queries.length = 0;
    lite.getDocs.mockClear();
  });

  it("shows open services that sit behind more than a page of deleted ones", async () => {
    const deleted = Array.from({ length: 130 }, (_, index) =>
      record(index, { scheduledDate: "2026-12-01", archivedAt: { seconds: 1 } }));
    // New services have no archivedAt field at all; restored ones have null.
    const open = [
      record(500, { scheduledDate: "2026-11-01", operationalStatus: "IN_PROGRESS" }),
      record(501, { scheduledDate: "2027-01-31" }),
      record(502, { scheduledDate: "2027-01-31", operationalStatus: "UNASSIGNED" }),
      record(503, { scheduledDate: "2027-01-31", operationalStatus: "OFFERED", archivedAt: null }),
    ];
    lite.records = [...deleted, ...open, record(900, { operationalStatus: "COMPLETED", completedAt: 5 })];

    const page = await getJobs();

    expect(ids(page.jobs)).toEqual(ids(open));
    expect(page.hasMore).toBe(false);
    // The default list is open work: completed services are not read.
    expect(lite.queries.every((constraints) =>
      constraints.some((constraint) => constraint.where?.[0] === "operationalStatus" && constraint.where[1] === "in"))).toBe(true);
    // No query filters on archivedAt: records without the field would vanish.
    expect(JSON.stringify(lite.queries)).not.toContain("archivedAt");
  });

  it("keeps Load more available instead of cutting silently at the page cap", async () => {
    lite.records = Array.from({ length: 1205 }, (_, index) => record(index));

    const first = await getJobs();
    expect(first.jobs).toHaveLength(1000);
    expect(first.hasMore).toBe(true);

    const second = await getJobs({}, first.nextPageCursors);
    expect(second.jobs).toHaveLength(205);
    expect(second.hasMore).toBe(false);
    expect(new Set([...first.jobs, ...second.jobs].map((job) => job.id)).size).toBe(1205);
  });

  it("with All, lists open services to the end and one page of completed ones", async () => {
    lite.records = [
      ...Array.from({ length: 150 }, (_, index) => record(index)),
      ...Array.from({ length: 120 }, (_, index) =>
        record(2000 + index, { operationalStatus: "COMPLETED", completedAt: String(index).padStart(4, "0") })),
    ];

    const page = await getJobs({ status: "all" });

    expect(page.jobs.filter((job) => job.operationalStatus !== "COMPLETED")).toHaveLength(150);
    expect(page.jobs.filter((job) => job.operationalStatus === "COMPLETED")).toHaveLength(100);
    expect(page.hasMore).toBe(true);
    expect(page.nextPageCursors.activeExhausted).toBe(true);
  });

  it("reads one chosen day in every status and narrows by the status filter", async () => {
    lite.records = [
      record(1, { scheduledDate: "2027-01-31" }),
      record(2, { scheduledDate: "2027-01-31", operationalStatus: "UNASSIGNED" }),
      record(3, { scheduledDate: "2027-01-31", operationalStatus: "COMPLETED", completedAt: 5 }),
      record(4, { scheduledDate: "2027-01-31", archivedAt: { seconds: 1 } }),
      record(5, { scheduledDate: "2027-01-30" }),
    ];

    expect(ids((await getJobs({ status: "all", date: "2027-01-31" })).jobs)).toEqual(["job-0001", "job-0002", "job-0003"]);
    expect(ids((await getJobs({ status: "open", date: "2027-01-31" })).jobs)).toEqual(["job-0001", "job-0002"]);
    expect(ids((await getJobs({ status: "needs-assignment", date: "2027-01-31" })).jobs)).toEqual(["job-0002"]);
    expect(ids((await getJobs({ status: "completed", date: "2027-01-31" })).jobs)).toEqual(["job-0003"]);
    expect(ids((await getJobs({ status: "all", date: "2027-01-31" }, { includeArchived: true })).jobs)).toHaveLength(4);
  });

  it("lists only deleted services, read to the end, and narrows them by day or period", async () => {
    const day = (offset) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    };
    lite.records = [
      ...Array.from({ length: 130 }, (_, index) =>
        record(index, { scheduledDate: "2020-01-05", archivedAt: new Date(1000 + index) })),
      record(600, { scheduledDate: day(2), archivedAt: new Date(5000), operationalStatus: "COMPLETED" }),
      record(601, { scheduledDate: day(2) }),
      record(602, { scheduledDate: day(2), archivedAt: null }),
    ];

    const all = await getJobs({ status: "deleted" });
    expect(all.jobs).toHaveLength(131);
    expect(all.jobs.every((job) => job.archivedAt)).toBe(true);
    expect(all.hasMore).toBe(false);
    expect(lite.queries[0].some((constraint) => constraint.where?.[0] === "archivedAt")).toBe(true);

    const soon = await getJobs({ status: "deleted", datePreset: "next-7-days" });
    expect(ids(soon.jobs)).toEqual(["job-0600"]);

    const oneDay = await getJobs({ status: "deleted", date: day(2) });
    expect(ids(oneDay.jobs)).toEqual(["job-0600"]);
  });
});
