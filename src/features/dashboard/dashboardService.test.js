import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const services = vi.hoisted(() => ({
  getDocs: vi.fn(),
  readServer: vi.fn(),
  getCleanerNamesById: vi.fn(),
  getOpenJobIssues: vi.fn(),
  getInterestedJobOffers: vi.fn(),
  getPendingJobOffers: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({ getDocs: services.getDocs }));
vi.mock("firebase/firestore/lite", () => ({
  setLogLevel: vi.fn(),
  collection: vi.fn(), orderBy: vi.fn(), query: vi.fn(), where: vi.fn(), limit: vi.fn((count) => ({ limit: count })),
  getFirestore: vi.fn(), getDocs: services.readServer,
  Timestamp: { fromDate: vi.fn((date) => date) },
}));
vi.mock("../../services/firebase/client.js", () => ({
  firebaseApp: {}, useFirebaseEmulators: false, emulatorPorts: {},
}));
vi.mock("./dashboardReads.js", async (original) => ({
  ...await original(),
  getCleanerNamesById: services.getCleanerNamesById,
  getOpenJobIssues: services.getOpenJobIssues,
  getInterestedJobOffers: services.getInterestedJobOffers,
  getPendingJobOffers: services.getPendingJobOffers,
}));

import { filterArchivedRecords } from "../../lib/archiveState.js";
import { assignedCleanerSummary } from "../jobs/assignmentPresentation.js";
import {
  composeAttentionJobCandidates,
  splitByAssignmentHorizon,
  filterVisibleActiveJobs,
  getOperationalDashboard,
  visibleDashboardCounts,
} from "./dashboardService.js";

describe("splitByAssignmentHorizon", () => {
  it("keeps services up to the horizon (and undated ones) in view and sets later ones aside", () => {
    const jobs = [
      { id: "past", scheduledDate: "2026-11-20" },
      { id: "edge", scheduledDate: "2026-12-16" },
      { id: "undated" },
      { id: "later", scheduledDate: "2027-05-16" },
    ];
    const { soon, later } = splitByAssignmentHorizon(jobs, "2026-12-16");
    expect(soon.map((job) => job.id)).toEqual(["past", "edge", "undated"]);
    expect(later.map((job) => job.id)).toEqual(["later"]);
  });
});

describe("composeAttentionJobCandidates", () => {
  it("keeps bounded stale attention work while adding current assignment candidates", () => {
    const staleAttentionJobs = Array.from({ length: 10 }, (_, index) => ({
      id: `august-${index}`,
      operationalStatus: "UNASSIGNED",
      scheduledDate: `2026-08-${String(index + 1).padStart(2, "0")}`,
    }));
    const next48HoursJobs = [
      {
        id: "today-unassigned",
        operationalStatus: "UNASSIGNED",
        scheduledDate: "2026-09-08",
      },
      {
        id: "tomorrow-offered",
        operationalStatus: "OFFERED",
        scheduledDate: "2026-09-09",
      },
      {
        id: "today-assigned",
        operationalStatus: "ASSIGNED",
        scheduledDate: "2026-09-08",
      },
      staleAttentionJobs[0],
    ];

    const candidates = composeAttentionJobCandidates(staleAttentionJobs, next48HoursJobs);

    expect(candidates).toHaveLength(12);
    expect(candidates.map((job) => job.id)).toEqual([
      ...staleAttentionJobs.map((job) => job.id),
      "today-unassigned",
      "tomorrow-offered",
    ]);
    expect(candidates).not.toContainEqual(
      expect.objectContaining({ id: "today-assigned" }),
    );
  });

  it("uses one active-Job boundary for Dashboard rows and counts", () => {
    const activeJob = { id: "active", propertyId: "active-property", operationalStatus: "UNASSIGNED" };
    const archivedJob = { id: "archived-job", propertyId: "active-property", archivedAt: {}, operationalStatus: "UNASSIGNED" };
    const archivedPropertyJob = { id: "archived-property-job", propertyId: "archived-property", operationalStatus: "UNASSIGNED" };
    const orphanedJob = { id: "orphaned-job", propertyId: "missing-property", operationalStatus: "UNASSIGNED" };
    const propertiesById = {
      "active-property": { id: "active-property" },
      "archived-property": { id: "archived-property", archivedAt: {} },
    };

    const visibleJobs = filterVisibleActiveJobs(
      [activeJob, archivedJob, archivedPropertyJob, orphanedJob],
      propertiesById,
    );

    expect(visibleJobs).toEqual([activeJob]);
    expect(visibleDashboardCounts({
      todayJobs: visibleJobs,
      openJobs: visibleJobs,
      inProgressJobs: [],
      completedTodayJobs: [],
    })).toMatchObject({ today: 1, needsAssignment: 1, inProgress: 0, completedToday: 0 });
    expect(filterArchivedRecords([archivedJob], true)).toEqual([archivedJob]);
  });
});

describe("Dashboard cleaner names across Job schemas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 30, 12));
    services.getOpenJobIssues.mockResolvedValue([]);
    services.getInterestedJobOffers.mockResolvedValue([]);
    services.getPendingJobOffers.mockResolvedValue([]);
    services.getCleanerNamesById.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function loadDashboard({ open = [], upcoming = [], completed = [], names = {} }) {
    const snapshot = (records) => ({
      docs: records.map(({ id, ...data }) => ({ id, data: () => data })),
    });
    const jobs = (records) => records.map((job) => ({
      propertyId: "property-a",
      scheduledDate: "2026-09-30",
      scheduledStart: "13:00",
      operationalStatus: "ASSIGNED",
      ...job,
    }));
    for (const records of [
      [{ id: "property-a" }],
      jobs(open),
      [],
      jobs(upcoming),
      jobs(completed),
      [],
      [],
    ]) {
      services.readServer.mockResolvedValueOnce(snapshot(records));
    }
    // Mirrors the existing batched name lookup: absent records are simply absent.
    services.getCleanerNamesById.mockImplementation(async (ids) =>
      Object.fromEntries([...new Set(ids)].filter((id) => names[id])
        .map((id) => [id, names[id]])));

    return getOperationalDashboard();
  }

  const translate = (key, { count }) => `${key}:${count}`;
  const summary = (job, dashboard) => assignedCleanerSummary(
    job, dashboard.cleanerNamesById, translate, "Not assigned",
  );

  describe("a repetition without a cleaner", () => {
    // Today is Wednesday, September 30, 2026, so the assignment horizon ends on October 14.
    const weekly = (dates, extra = {}) => dates.map((scheduledDate) => ({
      id: `weekly-${scheduledDate}`, scheduledDate, operationalStatus: "UNASSIGNED",
      repeat: { seriesId: "weekly", frequency: "WEEKLY", weekdays: [5] }, ...extra,
    }));
    const ids = (jobs) => jobs.map(({ id }) => id);

    it("is one decision: its next service speaks for the others", async () => {
      const dashboard = await loadDashboard({ open: [
        ...weekly(["2026-10-02", "2026-10-09", "2026-10-16", "2026-10-23"]),
        { id: "once", scheduledDate: "2026-10-05", operationalStatus: "UNASSIGNED" },
        { id: "far", scheduledDate: "2026-11-20", operationalStatus: "UNASSIGNED" },
      ] });

      expect(ids(dashboard.attentionJobs)).toEqual(["weekly-2026-10-02", "once", "far"]);
      expect(dashboard.openInRepeat).toEqual({ "weekly-2026-10-02": 4 });
      // The planning line does not count again what that card already says.
      expect(dashboard.laterAssignment).toEqual({ count: 1, after: "2026-10-14", firstDate: "2026-11-20" });
      expect(dashboard.counts.needsAssignment).toBe(6);
    });

    it("counts every service in the planning line while the first one is far", async () => {
      const dashboard = await loadDashboard({ open: weekly(["2026-10-23", "2026-10-30", "2026-11-06"]) });
      expect(dashboard.laterAssignment).toEqual({ count: 3, after: "2026-10-14", firstDate: "2026-10-23" });
    });

    it("leaves out neither a service of a past day nor one that was already offered", async () => {
      const [offered] = weekly(["2026-10-09"], { operationalStatus: "OFFERED" });
      const dashboard = await loadDashboard({ open: [...weekly(["2026-09-25", "2026-10-02", "2026-10-16"]), offered] });
      expect(ids(dashboard.attentionJobs)).toEqual(["weekly-2026-09-25", "weekly-2026-10-02", "weekly-2026-10-09"]);
      expect(dashboard.openInRepeat).toEqual({ "weekly-2026-10-02": 2 });
    });

    it("still shows each service of today and tomorrow", async () => {
      const both = weekly(["2026-09-30", "2026-10-01", "2026-10-07"]);
      const dashboard = await loadDashboard({ open: both, upcoming: both.slice(0, 2) });
      expect(ids(dashboard.attentionJobs)).toEqual(["weekly-2026-09-30", "weekly-2026-10-01"]);
    });
  });

  it("resolves a v2 roster name in one existing batched lookup", async () => {
    const dashboard = await loadDashboard({
      upcoming: [{ id: "job-v2", schemaVersion: 2, assignedCleanerIds: ["cleaner-a"] }],
      names: { "cleaner-a": "Cleaner Alpha" },
    });

    expect(summary(dashboard.next48HoursJobs[0], dashboard)).toBe("Cleaner Alpha");
    expect(services.getCleanerNamesById).toHaveBeenCalledTimes(1);
    expect(services.getCleanerNamesById).toHaveBeenCalledWith(expect.arrayContaining(["cleaner-a"]), expect.any(Function));
    expect(services.readServer).toHaveBeenCalledTimes(7);
  });

  it("reads only a bounded buffer of completed services, never the whole history", async () => {
    const { limit } = await import("firebase/firestore/lite");
    const { recentlyCompletedReadLimit } = await import("./dashboardReads.js");
    limit.mockClear();
    await loadDashboard({ upcoming: [], names: {} });
    expect(recentlyCompletedReadLimit).toBe(25);
    expect(limit).toHaveBeenCalledTimes(1);
    expect(limit).toHaveBeenCalledWith(25);
  });

  it("renders current multi-cleaner roster names once each using existing presentation", async () => {
    const dashboard = await loadDashboard({
      upcoming: [{
        id: "job-team", schemaVersion: 2,
        assignedCleanerIds: ["cleaner-a", "cleaner-b", "cleaner-a"],
      }],
      completed: [{
        id: "job-completed", schemaVersion: 2,
        operationalStatus: "COMPLETED", assignedCleanerIds: ["cleaner-b"],
      }],
      names: { "cleaner-a": "Cleaner Alpha", "cleaner-b": "Cleaner Beta" },
    });

    expect(summary(dashboard.next48HoursJobs[0], dashboard)).toBe("Cleaner Alpha · Cleaner Beta");
    expect(summary(dashboard.recentlyCompletedJobs[0], dashboard)).toBe("Cleaner Beta");
    expect(services.getCleanerNamesById).toHaveBeenCalledTimes(1);
    expect(services.getCleanerNamesById).toHaveBeenCalledWith(expect.arrayContaining([
      "cleaner-a", "cleaner-b",
    ]), expect.any(Function));
  });

  it("preserves singular legacy current-name and historical snapshot fallbacks", async () => {
    const dashboard = await loadDashboard({
      upcoming: [{ id: "job-legacy", assignedCleanerId: "cleaner-a", assignedCleanerName: "Old name" }],
      completed: [{ id: "legacy-history", operationalStatus: "COMPLETED", assignedCleanerName: "Historical name" }],
      names: { "cleaner-a": "Cleaner Alpha" },
    });

    expect(summary(dashboard.next48HoursJobs[0], dashboard)).toBe("Cleaner Alpha");
    expect(summary(dashboard.recentlyCompletedJobs[0], dashboard)).toBe("Historical name");
  });

  it("retains the graceful assigned-count fallback when a v2 Cleaner record is missing", async () => {
    const dashboard = await loadDashboard({
      upcoming: [{ id: "missing-cleaner", schemaVersion: 2, assignedCleanerIds: ["missing"] }],
    });

    expect(summary(dashboard.next48HoursJobs[0], dashboard)).toBe("jobs.cleanerAssignedOne:1");
    expect(services.getCleanerNamesById).toHaveBeenCalledTimes(1);
  });

  it("rejects the dashboard load when the server is unavailable even if cached reads could succeed", async () => {
    services.getDocs.mockResolvedValue({ docs: [], metadata: { fromCache: true } });
    const unavailable = Object.assign(new Error("Network unavailable"), { code: "unavailable" });
    services.readServer.mockRejectedValue(unavailable);
    try {
      await expect(getOperationalDashboard()).rejects.toBe(unavailable);
      expect(services.getDocs).not.toHaveBeenCalled();
    } finally {
      services.getDocs.mockReset();
      services.readServer.mockReset();
    }
  });
});
