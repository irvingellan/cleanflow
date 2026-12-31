import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getChecklistRun: vi.fn(),
  createChecklistRun: vi.fn(),
  completeJobWithoutChecklist: vi.fn(),
  abandonChecklistRunAndCompleteJob: vi.fn(),
  getChecklistCapability: vi.fn(),
  issueChecklistCapability: vi.fn(),
  getJobById: vi.fn(),
  getServerJobById: vi.fn(),
  subscribeToJob: vi.fn(),
  subscribeToJobOffer: vi.fn(),
  rescheduleJob: vi.fn(),
  getCleaners: vi.fn(),
  getJobIssues: vi.fn(),
  getJobOffers: vi.fn(),
  remindUnansweredOffers: vi.fn(),
  getJobAssignments: vi.fn(),
  archiveJob: vi.fn(),
  restoreJob: vi.fn(),
  createManagerPageVisitId: vi.fn(),
  createManagerOperationTracker: vi.fn(),
  trackers: [],
}));

vi.mock("../telemetry/managerOperationTelemetryService.js", () => ({
  createManagerPageVisitId: mocks.createManagerPageVisitId,
  createManagerOperationTracker: mocks.createManagerOperationTracker,
}));

vi.mock("../checklists/checklistRunService.js", () => ({
  getChecklistRun: mocks.getChecklistRun,
  createChecklistRun: mocks.createChecklistRun,
  completeJobWithoutChecklist: mocks.completeJobWithoutChecklist,
  abandonChecklistRunAndCompleteJob: mocks.abandonChecklistRunAndCompleteJob,
  approveChecklistRun: vi.fn(),
}));

vi.mock("../checklists/checklistCapabilityService.js", () => ({
  getChecklistCapability: mocks.getChecklistCapability,
  issueChecklistCapability: mocks.issueChecklistCapability,
  revokeChecklistCapability: vi.fn(),
}));

vi.mock("../cleaners/cleanerService.js", () => ({
  getCleaners: mocks.getCleaners,
}));

vi.mock("../issues/issueService.js", () => ({
  getJobIssues: mocks.getJobIssues,
  resolveIssue: vi.fn(),
}));

vi.mock("./jobOfferService.js", () => ({
  getJobOffers: mocks.getJobOffers,
  remindUnansweredOffers: mocks.remindUnansweredOffers,
  createPublicOfferLink: vi.fn(),
  subscribeToJobOffer: mocks.subscribeToJobOffer,
}));

vi.mock("./jobScheduleService.js", () => ({
  rescheduleJob: mocks.rescheduleJob,
  createManualReplacementOffer: vi.fn(),
}));

vi.mock("./assignmentService.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getJobAssignments: mocks.getJobAssignments,
}));

vi.mock("./jobService.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getJobById: mocks.getJobById,
  getServerJobById: mocks.getServerJobById,
  subscribeToJob: mocks.subscribeToJob,
  archiveJob: mocks.archiveJob,
  restoreJob: mocks.restoreJob,
}));

import { jobScheduleAvailability } from "./jobScheduleAvailability.js";
import { useJobDetailController } from "./useJobDetailController.js";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getChecklistRun.mockResolvedValue(null);
  mocks.getChecklistCapability.mockResolvedValue({ state: "NONE" });
  mocks.getCleaners.mockResolvedValue([]);
  mocks.getJobIssues.mockResolvedValue([]);
  mocks.getJobOffers.mockResolvedValue([]);
  mocks.getJobAssignments.mockResolvedValue([]);
  mocks.subscribeToJob.mockReturnValue(() => {});
  mocks.subscribeToJobOffer.mockReturnValue(() => {});
  mocks.trackers.length = 0;
  mocks.createManagerPageVisitId.mockImplementation(
    () => `visit-${mocks.createManagerPageVisitId.mock.calls.length}`,
  );
  mocks.createManagerOperationTracker.mockImplementation((options) => {
    const tracker = { options, track: vi.fn((_operation, task) => task()) };
    mocks.trackers.push(tracker);
    return tracker;
  });
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => { resolve = resolvePromise; reject = rejectPromise; });
  return { promise, resolve, reject };
}

describe("useJobDetailController reschedule readback", () => {
  it("sends the editor revision and publishes server confirmation metadata", async () => {
    const job = { id: "job-a", operationalStatus: "ASSIGNED", scheduleRevision: 2 };
    const fresh = { ...job, scheduleRevision: 3, scheduleConfirmation: { revision: 3, byCleaner: {
      ana: { state: "PENDING", assignmentId: "assignment-a" },
    } } };
    mocks.rescheduleJob.mockResolvedValue({ changed: true, scheduleRevision: 3 });
    mocks.getJobById.mockResolvedValue(fresh);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob(job));
    let resultOfSave;
    await act(async () => {
      resultOfSave = await result.current.actions.saveJobSchedule({
        scheduledDate: "2026-10-25", scheduledStart: "10:30", expectedScheduleRevision: 1,
      });
    });
    expect(mocks.rescheduleJob).toHaveBeenCalledWith({
      jobId: job.id, scheduledDate: "2026-10-25", scheduledStart: "10:30", expectedScheduleRevision: 1,
    });
    expect(mocks.getJobById).toHaveBeenCalledWith(job.id, { serverOnly: true });
    expect(resultOfSave.job).toEqual(fresh);
    expect(result.current.job).toEqual(fresh);
  });

  it("merges a current replacement observation and unsubscribes on a new revision", async () => {
    const unsubscribe = vi.fn();
    mocks.subscribeToJobOffer.mockReturnValue(unsubscribe);
    const job = { id: "job-a", operationalStatus: "ASSIGNED", scheduleRevision: 2,
      manualReplacementOffer: { offerId: "replacement-example", scheduleRevision: 2 } };
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob(job));
    const observeOffer = mocks.subscribeToJobOffer.mock.lastCall[2];
    const observeJob = mocks.subscribeToJob.mock.lastCall[1];
    await act(async () => observeOffer({ id: "replacement-example", status: "INTERESTED" }));
    expect(result.current.detail.offers).toEqual([{ id: "replacement-example", status: "INTERESTED" }]);
    await act(async () => observeJob({ ...job, scheduleRevision: 3, manualReplacementOffer: undefined }));
    expect(unsubscribe).toHaveBeenCalledOnce();
    await act(async () => observeOffer({ id: "replacement-example", status: "DECLINED" }));
    expect(result.current.detail.offers).toEqual([]);
  });
});

describe("useJobDetailController live copy of the Job", () => {
  const at = (seconds) => ({ seconds, nanoseconds: 0 });
  const job = {
    id: "job-a", schemaVersion: 2, operationalStatus: "ASSIGNED", assignedCleanerIds: ["ana"], createdAt: at(10),
    scheduleConfirmation: { revision: 1, byCleaner: { ana: { state: "PENDING" } } },
  };

  async function openWithListener() {
    const onJobUpdated = vi.fn();
    const hook = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated }));
    act(() => hook.result.current.openJob(job));
    await waitFor(() => expect(hook.result.current.detail.isLoadingChecklistRun).toBe(false));
    return { ...hook, onJobUpdated, receive: mocks.subscribeToJob.mock.lastCall[1] };
  }

  it("does not load the service again when the live copy says the same", async () => {
    const { result, receive, onJobUpdated } = await openWithListener();
    // The same content in another order, as the server may send it.
    const copy = Object.fromEntries(Object.entries(structuredClone(job)).reverse());
    act(() => receive(copy));

    expect(result.current.detail).toMatchObject({ isLoadingChecklistRun: false, isLoadingOffers: false, isLoadingAssignments: false });
    [mocks.getJobOffers, mocks.getJobIssues, mocks.getJobAssignments, mocks.getChecklistRun, mocks.getChecklistCapability]
      .forEach((read) => expect(read).toHaveBeenCalledTimes(1));
    expect(onJobUpdated).toHaveBeenLastCalledWith(copy); // the list may hold an older copy
  });

  it.each([
    ["status", { operationalStatus: "IN_PROGRESS" }],
    ["nested value", { scheduleConfirmation: { revision: 1, byCleaner: { ana: { state: "CONFIRMED" } } } }],
    ["time", { createdAt: at(11) }],
    ["removed field", { scheduleConfirmation: undefined }],
  ])("loads it again when the live copy brings another %s", async (_what, change) => {
    const { result, receive } = await openWithListener();
    act(() => receive({ ...job, ...change }));

    expect(result.current.job).toEqual({ ...job, ...change });
    await waitFor(() => expect(mocks.getChecklistRun).toHaveBeenCalledTimes(2));
    expect(mocks.getJobAssignments).toHaveBeenCalledTimes(2);
  });
});

describe("useJobDetailController offer refresh isolation", () => {
  it("reads the offers again after reminding whoever has not answered", async () => {
    const outcome = { reminded: ["a-cleaner"], missed: [] };
    mocks.remindUnansweredOffers.mockResolvedValue(outcome);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob({ id: "job-a", operationalStatus: "OFFERED" }));
    await waitFor(() => expect(mocks.getJobOffers).toHaveBeenCalledOnce());
    const reminded = [{ id: "a-offer", cleanerId: "a-cleaner", status: "PENDING", remindedAt: "now" }];
    mocks.getJobOffers.mockResolvedValue(reminded);
    await act(async () => expect(await result.current.offerFlow.remindCleanerOffers()).toBe(outcome));
    expect(mocks.remindUnansweredOffers).toHaveBeenCalledExactlyOnceWith("job-a");
    expect(result.current.detail.offers).toEqual(reminded);
  });

  it.each(["success", "failure"])("ignores an old Job's late %s after the new Job's offers arrive", async (outcome) => {
    const first = deferred();
    const second = deferred();
    mocks.getJobOffers.mockImplementation((jobId) => jobId === "job-a" ? first.promise : second.promise);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob({ id: "job-a", operationalStatus: "OFFERED" }));
    await waitFor(() => expect(mocks.getJobOffers).toHaveBeenCalledWith("job-a"));
    act(() => result.current.openJob({ id: "job-b", operationalStatus: "OFFERED" }));
    await waitFor(() => expect(mocks.getJobOffers).toHaveBeenCalledWith("job-b"));
    const currentOffers = [{ id: "b-offer", cleanerId: "b-cleaner", status: "INTERESTED" }];
    await act(async () => second.resolve(currentOffers));
    await act(async () => outcome === "success"
      ? first.resolve([{ id: "a-offer", cleanerId: "a-cleaner", status: "INTERESTED" }])
      : first.reject(new Error("old read failed")));
    expect(result.current.job.id).toBe("job-b");
    expect(result.current.detail.offers).toEqual(currentOffers);
    expect(result.current.detail.hasOffersError).toBe(false);
    expect(result.current.detail.isLoadingOffers).toBe(false);
  });

  it("does not let an old request clear a new Job's loading state", async () => {
    const first = deferred();
    const second = deferred();
    mocks.getJobOffers.mockImplementation((jobId) => jobId === "job-a" ? first.promise : second.promise);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob({ id: "job-a", operationalStatus: "OFFERED" }));
    act(() => result.current.openJob({ id: "job-b", operationalStatus: "OFFERED" }));
    await act(async () => first.resolve([{ id: "a-offer", status: "INTERESTED" }]));
    expect(result.current.detail.offers).toEqual([]);
    expect(result.current.detail.isLoadingOffers).toBe(true);
    await act(async () => second.resolve([]));
    expect(result.current.detail.isLoadingOffers).toBe(false);
  });

  it("keeps the latest same-Job refresh when requests resolve backwards", async () => {
    const first = deferred();
    const second = deferred();
    mocks.getJobOffers.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob({ id: "job-a", operationalStatus: "OFFERED" }));
    act(() => { void result.current.detail.refreshOffers(); });
    const currentOffers = [{ id: "a-offer", status: "DECLINED" }];
    await act(async () => second.resolve(currentOffers));
    await act(async () => first.resolve([{ id: "a-offer", status: "INTERESTED" }]));
    expect(result.current.detail.offers).toEqual(currentOffers);
  });

  it("invalidates a pending read when the same Job is closed and reopened", async () => {
    const first = deferred();
    mocks.getJobOffers.mockReturnValue(first.promise);
    const { result } = renderHook(() => useJobDetailController({ view: "checklist-run", onJobUpdated: vi.fn() }));
    const job = { id: "job-a", operationalStatus: "OFFERED" };
    act(() => result.current.openJob(job));
    act(() => { void result.current.detail.refreshOffers(); });
    act(() => result.current.closeJob());
    act(() => result.current.openJob(job));
    await act(async () => first.resolve([{ id: "a-offer", status: "INTERESTED" }]));
    expect(result.current.detail.offers).toEqual([]);
    expect(result.current.detail.isLoadingOffers).toBe(true);
  });
});

describe.each([
  ["issues", "getJobIssues", "issues", "hasIssuesError", "isLoadingIssues"],
  ["assignments", "getJobAssignments", "assignments", "hasAssignmentsError", "isLoadingAssignments"],
])("useJobDetailController %s refresh isolation", (_name, read, list, errorFlag, loadingFlag) => {
  const jobA = { id: "job-a", schemaVersion: 2, operationalStatus: "OFFERED" };
  const jobB = { id: "job-b", schemaVersion: 2, operationalStatus: "OFFERED" };

  it.each(["success", "failure"])("ignores an old Job's late %s after the new Job's records arrive", async (outcome) => {
    const first = deferred();
    const second = deferred();
    mocks[read].mockImplementation((jobId) => jobId === "job-a" ? first.promise : second.promise);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob(jobA));
    await waitFor(() => expect(mocks[read]).toHaveBeenCalledWith("job-a"));
    act(() => result.current.openJob(jobB));
    await waitFor(() => expect(mocks[read]).toHaveBeenCalledWith("job-b"));
    const currentRecords = [{ id: "b-record" }];
    await act(async () => second.resolve(currentRecords));
    await act(async () => outcome === "success"
      ? first.resolve([{ id: "a-record" }])
      : first.reject(new Error("old read failed")));
    expect(result.current.job.id).toBe("job-b");
    expect(result.current.detail[list]).toEqual(currentRecords);
    expect(result.current.detail[errorFlag]).toBe(false);
    expect(result.current.detail[loadingFlag]).toBe(false);
  });

  it("does not let an old request clear a new Job's loading state", async () => {
    const first = deferred();
    const second = deferred();
    mocks[read].mockImplementation((jobId) => jobId === "job-a" ? first.promise : second.promise);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob(jobA));
    act(() => result.current.openJob(jobB));
    await act(async () => first.resolve([{ id: "a-record" }]));
    expect(result.current.detail[list]).toEqual([]);
    expect(result.current.detail[loadingFlag]).toBe(true);
    await act(async () => second.resolve([]));
    expect(result.current.detail[loadingFlag]).toBe(false);
  });

  it("keeps the latest same-Job refresh when requests resolve backwards", async () => {
    const first = deferred();
    const second = deferred();
    mocks[read].mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const watchedJob = { ...jobA, operationalStatus: "ASSIGNED" };
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob(watchedJob));
    await waitFor(() => expect(mocks[read]).toHaveBeenCalledTimes(1));
    const observeJob = mocks.subscribeToJob.mock.lastCall[1];
    await act(async () => observeJob({ ...watchedJob, notes: "Server update" }));
    await waitFor(() => expect(mocks[read]).toHaveBeenCalledTimes(2));
    const currentRecords = [{ id: "a-record", state: "current" }];
    await act(async () => second.resolve(currentRecords));
    await act(async () => first.resolve([{ id: "a-record", state: "old" }]));
    expect(result.current.detail[list]).toEqual(currentRecords);
    expect(result.current.detail[loadingFlag]).toBe(false);
  });

  it("invalidates a pending read when the same Job is closed and reopened", async () => {
    const first = deferred();
    mocks[read].mockReturnValueOnce(first.promise).mockReturnValue(deferred().promise);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob(jobA));
    await waitFor(() => expect(mocks[read]).toHaveBeenCalledTimes(1));
    act(() => result.current.closeJob());
    act(() => result.current.openJob(jobA));
    await waitFor(() => expect(mocks[read]).toHaveBeenCalledTimes(2));
    await act(async () => first.resolve([{ id: "a-record" }]));
    expect(result.current.detail[list]).toEqual([]);
    expect(result.current.detail[loadingFlag]).toBe(true);
  });
});

describe("useJobDetailController assignment refresh for a legacy Job", () => {
  it("does not show an Assignment-aware Job's late roster on a legacy Job", async () => {
    const first = deferred();
    mocks.getJobAssignments.mockReturnValue(first.promise);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob({ id: "job-a", schemaVersion: 2, operationalStatus: "ASSIGNED" }));
    await waitFor(() => expect(mocks.getJobAssignments).toHaveBeenCalledWith("job-a"));
    act(() => result.current.openJob({ id: "job-legacy", operationalStatus: "ASSIGNED" }));
    await act(async () => first.resolve([{ id: "a-assignment", cleanerId: "a-cleaner" }]));
    expect(result.current.job.id).toBe("job-legacy");
    expect(result.current.detail.assignments).toEqual([]);
    expect(result.current.detail.isLoadingAssignments).toBe(false);
  });
});

describe("useJobDetailController direct checklist review", () => {
  const job = { id: "job-a", schemaVersion: 2, operationalStatus: "IN_PROGRESS" };

  it("loads the checklist and its cleaners when the review opens without showing the service", async () => {
    mocks.getChecklistRun.mockResolvedValue({ id: "run-a" });
    mocks.getJobAssignments.mockResolvedValue([{ id: "assignment-a" }]);
    const { result, rerender } = renderHook(
      ({ view }) => useJobDetailController({ view, onJobUpdated: vi.fn() }),
      { initialProps: { view: "notification-inbox" } },
    );
    // A notice opens the service and the review in one update, so "job-detail" never renders.
    act(() => {
      result.current.openJob(job);
      rerender({ view: "checklist-run" });
    });
    await waitFor(() => expect(result.current.detail.checklistRun).toEqual({ id: "run-a" }));
    await waitFor(() => expect(result.current.detail.assignments).toEqual([{ id: "assignment-a" }]));
    expect(result.current.detail.isLoadingChecklistRun).toBe(false);
    expect(mocks.getChecklistRun).toHaveBeenCalledTimes(1);
    expect(mocks.getChecklistRun).toHaveBeenCalledWith(job.id);
    expect(mocks.getJobOffers).not.toHaveBeenCalled();

    // Leaving for the service still loads everything that screen needs.
    rerender({ view: "job-detail" });
    await waitFor(() => expect(mocks.getJobOffers).toHaveBeenCalledWith(job.id));
  });

  it("stops loading when the direct review has no checklist or cannot read it", async () => {
    for (const answer of [() => Promise.resolve(null), () => Promise.reject(new Error("offline"))]) {
      mocks.getChecklistRun.mockImplementation(answer);
      const { result, unmount } = renderHook(() => useJobDetailController({ view: "checklist-run", onJobUpdated: vi.fn() }));
      act(() => result.current.openJob(job));
      expect(result.current.detail.isLoadingChecklistRun).toBe(true);
      await waitFor(() => expect(result.current.detail.isLoadingChecklistRun).toBe(false));
      expect(result.current.detail.checklistRun).toBeNull();
      unmount();
    }
  });

  it("does not reload a checklist already loaded by the service screen", async () => {
    mocks.getChecklistRun.mockResolvedValue({ id: "run-a" });
    const { result, rerender } = renderHook(
      ({ view }) => useJobDetailController({ view, onJobUpdated: vi.fn() }),
      { initialProps: { view: "job-detail" } },
    );
    act(() => result.current.openJob(job));
    await waitFor(() => expect(result.current.detail.checklistRun).toEqual({ id: "run-a" }));
    await act(async () => rerender({ view: "checklist-run" }));
    expect(mocks.getChecklistRun).toHaveBeenCalledTimes(1);
    expect(mocks.getJobAssignments).toHaveBeenCalledTimes(1);
  });
});

describe("useJobDetailController checklist refresh", () => {
  it("keeps schedule availability pending until getChecklistRun settles", async () => {
    const pending = deferred();
    mocks.getChecklistRun.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    const job = { id: "job-a", operationalStatus: "ASSIGNED", schemaVersion: 2 };
    const scheduleBlock = () => jobScheduleAvailability(result.current.job, {
      run: result.current.detail.checklistRun,
      loading: result.current.detail.isLoadingChecklistRun,
      error: result.current.detail.hasChecklistRunError,
    });
    act(() => result.current.openJob(job));
    await waitFor(() => expect(mocks.getChecklistRun).toHaveBeenCalledWith(job.id));
    expect(scheduleBlock()).toBe("jobs.scheduleCheckingChecklist");
    await act(async () => pending.resolve(null));
    expect(scheduleBlock()).toBeFalsy();
  });

  it("does not let a stale manager refresh overwrite a different Job's checklist run", async () => {
    const first = deferred();
    const second = deferred();
    mocks.getChecklistRun.mockImplementation((jobId) => (jobId === "job-a" ? first.promise : second.promise));
    const { result } = renderHook(() => useJobDetailController({
      view: "checklist-run",
      onJobUpdated: vi.fn(),
      actorUid: "manager-1",
    }));
    const jobA = { id: "job-a", operationalStatus: "UNASSIGNED" };
    const jobB = { id: "job-b", operationalStatus: "UNASSIGNED" };

    act(() => result.current.openJob(jobA));
    act(() => { result.current.detail.refreshChecklistRun(jobA, { manual: true }); });
    await waitFor(() => expect(mocks.getChecklistRun).toHaveBeenCalledWith("job-a"));

    act(() => result.current.openJob(jobB));
    act(() => { result.current.detail.refreshChecklistRun(jobB, { manual: true }); });
    await waitFor(() => expect(mocks.getChecklistRun).toHaveBeenCalledWith("job-b"));

    await act(async () => { second.resolve({ id: "initial", property: { name: "Job B" }, draft: { revision: 3 } }); });
    await waitFor(() => expect(result.current.detail.checklistRun?.property?.name).toBe("Job B"));
    expect(result.current.detail.checklistRun?.draft?.revision).toBe(3);
    await act(async () => { first.resolve({ id: "initial", property: { name: "Job A" } }); });

    expect(result.current.detail.checklistRun?.property?.name).toBe("Job B");
  });
});

describe("useJobDetailController operation telemetry", () => {
  const job = { id: "synthetic-job-1", schemaVersion: 2, operationalStatus: "ASSIGNED" };

  it("tracks six independent initial reads in one visit and refreshes without serializing them", async () => {
    const pending = Object.fromEntries(
      ["offers", "issues", "assignments", "checklist-run", "checklist-capability", "cleaners"]
        .map((operation) => [operation, deferred()]),
    );
    mocks.getJobOffers.mockReturnValue(pending.offers.promise);
    mocks.getJobIssues.mockReturnValue(pending.issues.promise);
    mocks.getJobAssignments.mockReturnValue(pending.assignments.promise);
    mocks.getChecklistRun.mockReturnValue(pending["checklist-run"].promise);
    mocks.getChecklistCapability.mockReturnValue(pending["checklist-capability"].promise);
    mocks.getCleaners.mockReturnValue(pending.cleaners.promise);

    const { result, rerender } = renderHook(({ view }) => useJobDetailController({
      view, onJobUpdated: vi.fn(), actorUid: "manager-1",
    }), { initialProps: { view: "dashboard" } });
    act(() => result.current.openJob(job));
    rerender({ view: "job-detail" });
    await waitFor(() => expect(mocks.trackers).toHaveLength(1));
    const tracker = mocks.trackers[0];
    await waitFor(() => expect(tracker.track).toHaveBeenCalledTimes(6));
    expect(tracker.options).toEqual({ uid: "manager-1", pageVisitId: "visit-1" });
    expect(tracker.track.mock.calls.map(([operation]) => operation).sort()).toEqual([
      "assignments", "checklist-capability", "checklist-run", "cleaners", "issues", "offers",
    ]);
    // All six requests started before any response was released.
    expect(mocks.getJobOffers).toHaveBeenCalledOnce();
    expect(mocks.getJobIssues).toHaveBeenCalledOnce();
    expect(mocks.getJobAssignments).toHaveBeenCalledOnce();
    expect(mocks.getChecklistRun).toHaveBeenCalledOnce();
    expect(mocks.getChecklistCapability).toHaveBeenCalledOnce();
    expect(mocks.getCleaners).toHaveBeenCalledOnce();

    await act(async () => {
      pending.offers.resolve([]);
      pending.issues.resolve([]);
      pending.assignments.resolve([]);
      pending["checklist-run"].resolve(null);
      pending["checklist-capability"].resolve({ state: "NONE" });
      pending.cleaners.resolve([]);
      await Promise.all(Object.values(pending).map((entry) => entry.promise));
    });
    await act(async () => { await result.current.detail.refreshOffers(); });
    expect(tracker.track.mock.calls.filter(([operation]) => operation === "offers")).toHaveLength(2);
    expect(mocks.createManagerPageVisitId).toHaveBeenCalledOnce();
  });

  it("uses a fresh opaque visit after Job switch and does not instrument other views", async () => {
    const { result, rerender } = renderHook(({ view }) => useJobDetailController({
      view, onJobUpdated: vi.fn(), actorUid: "manager-1",
    }), { initialProps: { view: "dashboard" } });
    act(() => result.current.openJob(job));
    rerender({ view: "job-detail" });
    await waitFor(() => expect(mocks.trackers).toHaveLength(1));
    act(() => result.current.openJob({ ...job, id: "synthetic-job-2" }));
    await waitFor(() => expect(mocks.trackers).toHaveLength(2));
    expect(mocks.trackers[1].options.pageVisitId).not.toBe(mocks.trackers[0].options.pageVisitId);
    rerender({ view: "checklist-run" });
    await act(async () => { await result.current.detail.refreshChecklistRun(); });
    expect(mocks.trackers[1].track.mock.calls.filter(([operation]) => operation === "checklist-run"))
      .toHaveLength(1);
    rerender({ view: "job-detail" });
    await waitFor(() => expect(mocks.trackers).toHaveLength(3));
    expect(mocks.trackers[2].options.pageVisitId).not.toBe(mocks.trackers[1].options.pageVisitId);
  });

  it("loads a Draft and stale link in one visit, then reloads the refreshed Run after reissue", async () => {
    const draft = { id: "initial", status: "DRAFT" };
    const stale = { state: "STALE", cleanerId: "cleaner-1" };
    mocks.getChecklistRun.mockResolvedValue(draft);
    mocks.getChecklistCapability.mockResolvedValue(stale);
    const { result, rerender } = renderHook(({ view }) => useJobDetailController({
      view, onJobUpdated: vi.fn(), actorUid: "manager-1",
    }), { initialProps: { view: "dashboard" } });
    act(() => result.current.openJob(job));
    rerender({ view: "job-detail" });

    await waitFor(() => expect(result.current.detail.checklistRun).toEqual(draft));
    await waitFor(() => expect(result.current.detail.checklistCapability).toEqual(stale));
    const tracker = mocks.trackers[0];
    expect(tracker.track.mock.calls.map(([operation]) => operation)).toContain("checklist-run");
    expect(tracker.track.mock.calls.map(([operation]) => operation)).toContain("checklist-capability");

    const refreshedRun = { ...draft, checklistItemCount: 32 };
    const issued = {
      capability: { state: "ACTIVE", cleanerId: "cleaner-1" },
      url: "synthetic-link",
      checklistRefresh: "refreshed",
    };
    mocks.getChecklistRun.mockResolvedValue(refreshedRun);
    mocks.issueChecklistCapability.mockResolvedValue(issued);
    await act(async () => {
      await result.current.actions.issueChecklistCapability("cleaner-1");
    });
    expect(mocks.createChecklistRun).not.toHaveBeenCalled();
    expect(result.current.detail.checklistRun).toEqual(refreshedRun);
    expect(result.current.detail.checklistCapability).toEqual(issued.capability);
  });

  it("refreshes Run and capability in parallel after a confirmed Draft abandonment", async () => {
    mocks.getChecklistRun.mockResolvedValue({ id: "initial", status: "DRAFT" });
    mocks.getChecklistCapability.mockResolvedValue({ state: "ACTIVE" });
    const { result, rerender } = renderHook(({ view }) => useJobDetailController({
      view, onJobUpdated: vi.fn(), actorUid: "manager-1",
    }), { initialProps: { view: "dashboard" } });
    act(() => result.current.openJob(job));
    rerender({ view: "job-detail" });
    await waitFor(() => expect(result.current.detail.isLoadingChecklistRun).toBe(false));
    await waitFor(() => expect(result.current.detail.isLoadingChecklistCapability).toBe(false));

    const completedJob = { ...job, operationalStatus: "COMPLETED" };
    const runRead = deferred();
    const capabilityRead = deferred();
    mocks.abandonChecklistRunAndCompleteJob.mockResolvedValue({ completed: true });
    mocks.getJobById.mockResolvedValue(completedJob);
    mocks.getChecklistRun.mockReturnValue(runRead.promise);
    mocks.getChecklistCapability.mockReturnValue(capabilityRead.promise);
    let completion;
    act(() => { completion = result.current.actions.abandonChecklistRunAndCompleteJob(); });
    await waitFor(() => expect(mocks.getChecklistRun.mock.calls.length).toBeGreaterThan(1));
    await waitFor(() => expect(mocks.getChecklistCapability.mock.calls.length).toBeGreaterThan(1));
    // A pending Run read must not hold up capability state or vice versa.
    await act(async () => {
      runRead.resolve({ id: "initial", status: "ABANDONED" });
      capabilityRead.resolve({ state: "REVOKED" });
      await completion;
    });
    expect(result.current.job).toEqual(completedJob);
    expect(result.current.detail.checklistRun?.status).toBe("ABANDONED");
    expect(result.current.detail.checklistCapability.state).toBe("REVOKED");
    expect(mocks.trackers[0].track.mock.calls.map(([operation]) => operation))
      .toEqual(expect.arrayContaining(["checklist-run", "checklist-capability"]));
  });
});

describe("useJobDetailController manager fast path", () => {
  const job = { id: "job-1", operationalStatus: "IN_PROGRESS" };
  const draftRun = { id: "initial", status: "DRAFT" };
  const issued = {
    capability: { state: "ACTIVE", cleanerId: "cleaner-2" },
    url: "https://example.test/checklist?t=fictional-token",
  };

  function openController(onJobUpdated = vi.fn(), view = "checklist-run") {
    const hook = renderHook(() => useJobDetailController({
      view,
      onJobUpdated,
      actorUid: "manager-1",
    }));
    act(() => hook.result.current.openJob(job));
    return { ...hook, onJobUpdated };
  }

  it("creates a Draft only when the manager prepares a reminder, then issues for the selected cleaner", async () => {
    const { result } = openController(vi.fn(), "job-detail");
    await waitFor(() => expect(result.current.detail.isLoadingChecklistRun).toBe(false));
    expect(mocks.getChecklistRun).toHaveBeenCalledExactlyOnceWith("job-1");
    expect(result.current.detail.checklistRun).toBeNull();
    expect(mocks.createChecklistRun).not.toHaveBeenCalled();
    expect(mocks.issueChecklistCapability).not.toHaveBeenCalled();

    mocks.createChecklistRun.mockResolvedValue(draftRun);
    mocks.issueChecklistCapability.mockResolvedValue(issued);
    let reminder;
    await act(async () => {
      reminder = await result.current.actions.prepareChecklistReminder("cleaner-2");
    });

    expect(mocks.createChecklistRun).toHaveBeenCalledExactlyOnceWith("job-1");
    expect(mocks.issueChecklistCapability).toHaveBeenCalledExactlyOnceWith({
      jobId: "job-1", cleanerId: "cleaner-2",
    });
    expect(mocks.createChecklistRun.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.issueChecklistCapability.mock.invocationCallOrder[0]);
    expect(reminder).toEqual(issued);
    expect(result.current.detail.checklistRun).toEqual(draftRun);
  });

  it("has nothing to open when the checklist or the offers arrive after the manager left the service", async () => {
    const creation = deferred();
    mocks.createChecklistRun.mockReturnValue(creation.promise);
    const { result } = openController(vi.fn(), "job-detail");
    await waitFor(() => expect(result.current.detail.isLoadingChecklistRun).toBe(false));
    let created;
    act(() => { created = result.current.actions.createChecklistRun(); });
    act(() => result.current.closeJob());
    await act(async () => creation.resolve(draftRun));

    await expect(created).resolves.toBeNull();
    let isShown;
    act(() => { isShown = result.current.offerFlow.recordOffersCreated(2, { ...job, operationalStatus: "OFFERED" }); });
    expect(isShown).toBe(false);
    expect(result.current.job).toBeNull();
  });

  it("reuses an existing Draft Run when preparing a reminder", async () => {
    mocks.getChecklistRun.mockResolvedValue(draftRun);
    mocks.issueChecklistCapability.mockResolvedValue(issued);
    const { result } = openController();
    await act(async () => {
      await result.current.detail.refreshChecklistRun(job);
    });

    let reminder;
    await act(async () => {
      reminder = await result.current.actions.prepareChecklistReminder("cleaner-2");
    });

    expect(mocks.createChecklistRun).not.toHaveBeenCalled();
    expect(mocks.issueChecklistCapability).toHaveBeenCalledExactlyOnceWith({
      jobId: "job-1", cleanerId: "cleaner-2",
    });
    expect(reminder).toEqual(issued);
  });

  it("does not issue a reminder for a Run that is no longer a Draft", async () => {
    mocks.getChecklistRun.mockResolvedValue({ id: "initial", status: "READY_FOR_REVIEW" });
    const { result } = openController();
    await act(async () => {
      await result.current.detail.refreshChecklistRun(job);
    });

    await act(async () => {
      await expect(result.current.actions.prepareChecklistReminder("cleaner-2"))
        .rejects.toThrow("A Draft Checklist Run is required.");
    });

    expect(mocks.createChecklistRun).not.toHaveBeenCalled();
    expect(mocks.issueChecklistCapability).not.toHaveBeenCalled();
  });

  it("propagates Run creation failure without issuing a link or reporting success", async () => {
    mocks.createChecklistRun.mockRejectedValue(new Error("create failed"));
    const { result } = openController();

    await act(async () => {
      await expect(result.current.actions.prepareChecklistReminder("cleaner-2"))
        .rejects.toThrow("create failed");
    });

    expect(mocks.issueChecklistCapability).not.toHaveBeenCalled();
    expect(result.current.detail.checklistRun).toBeNull();
    expect(result.current.detail.hasCreateChecklistRunError).toBe(true);
  });

  it("propagates capability issuance failure without reporting a reminder", async () => {
    mocks.getChecklistRun.mockResolvedValue(draftRun);
    mocks.issueChecklistCapability.mockRejectedValue(new Error("issue failed"));
    const { result } = openController();
    await act(async () => {
      await result.current.detail.refreshChecklistRun(job);
    });

    await act(async () => {
      await expect(result.current.actions.prepareChecklistReminder("cleaner-2"))
        .rejects.toThrow("issue failed");
    });

    expect(mocks.createChecklistRun).not.toHaveBeenCalled();
    expect(result.current.detail.hasIssueChecklistCapabilityError).toBe(true);
    expect(result.current.detail.checklistCapability).toEqual({ state: "NONE" });
  });

  it("rejects an issued link that is not active for the selected cleaner", async () => {
    mocks.getChecklistRun.mockResolvedValue(draftRun);
    mocks.issueChecklistCapability.mockResolvedValue({
      ...issued,
      capability: { state: "ACTIVE", cleanerId: "another-cleaner" },
    });
    const { result } = openController();
    await act(async () => {
      await result.current.detail.refreshChecklistRun(job);
    });

    await act(async () => {
      await expect(result.current.actions.prepareChecklistReminder("cleaner-2"))
        .rejects.toThrow("Cleaner checklist link is unavailable.");
    });
  });

  it("completes through the server and publishes the authoritative Job readback", async () => {
    const persistedJob = {
      ...job,
      operationalStatus: "COMPLETED",
      completedAt: "server-timestamp",
    };
    mocks.completeJobWithoutChecklist.mockResolvedValue({ operationalStatus: "COMPLETED" });
    mocks.getJobById.mockResolvedValue(persistedJob);
    const { result, onJobUpdated } = openController();

    let returnedJob;
    await act(async () => {
      returnedJob = await result.current.actions.completeCleaning();
    });

    expect(mocks.completeJobWithoutChecklist).toHaveBeenCalledExactlyOnceWith("job-1");
    expect(mocks.getJobById).toHaveBeenCalledExactlyOnceWith("job-1");
    expect(mocks.completeJobWithoutChecklist.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.getJobById.mock.invocationCallOrder[0]);
    expect(returnedJob).toBe(persistedJob);
    expect(result.current.job).toBe(persistedJob);
    expect(onJobUpdated).toHaveBeenCalledExactlyOnceWith(persistedJob);
  });

  it("abandons a Draft through the server, then refreshes the authoritative Job and Run", async () => {
    const completedJob = { ...job, operationalStatus: "COMPLETED", completedAt: "server-timestamp" };
    const abandonedRun = { ...draftRun, status: "ABANDONED" };
    mocks.abandonChecklistRunAndCompleteJob.mockResolvedValue({ completed: true, operationalStatus: "COMPLETED" });
    mocks.getJobById.mockResolvedValue(completedJob);
    mocks.getChecklistRun.mockResolvedValue(abandonedRun);
    const { result, onJobUpdated } = openController();

    await act(async () => {
      await result.current.actions.abandonChecklistRunAndCompleteJob();
    });

    expect(mocks.abandonChecklistRunAndCompleteJob).toHaveBeenCalledExactlyOnceWith("job-1");
    expect(mocks.getJobById).toHaveBeenCalledExactlyOnceWith("job-1");
    expect(mocks.abandonChecklistRunAndCompleteJob.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.getJobById.mock.invocationCallOrder[0]);
    expect(result.current.job).toBe(completedJob);
    expect(result.current.detail.checklistRun).toEqual(abandonedRun);
    expect(onJobUpdated).toHaveBeenCalledExactlyOnceWith(completedJob);
  });

  it("does not report draft abandonment or completion when the server rejects it", async () => {
    mocks.abandonChecklistRunAndCompleteJob.mockRejectedValue(new Error("abandon failed"));
    const { result, onJobUpdated } = openController();

    await act(async () => {
      await expect(result.current.actions.abandonChecklistRunAndCompleteJob()).rejects.toThrow("abandon failed");
    });

    expect(mocks.getJobById).not.toHaveBeenCalled();
    expect(result.current.job).toEqual(job);
    expect(onJobUpdated).not.toHaveBeenCalled();
  });

  it("does not report completion when the server callable fails", async () => {
    mocks.completeJobWithoutChecklist.mockRejectedValue(new Error("completion failed"));
    const { result, onJobUpdated } = openController();

    await act(async () => {
      await expect(result.current.actions.completeCleaning()).rejects.toThrow("completion failed");
    });

    expect(mocks.getJobById).not.toHaveBeenCalled();
    expect(result.current.job).toEqual(job);
    expect(onJobUpdated).not.toHaveBeenCalled();
  });

  it("does not invent a completed Job if the authoritative readback fails", async () => {
    mocks.completeJobWithoutChecklist.mockResolvedValue({ operationalStatus: "COMPLETED" });
    mocks.getJobById.mockRejectedValue(new Error("readback failed"));
    const { result, onJobUpdated } = openController();

    await act(async () => {
      await expect(result.current.actions.completeCleaning()).rejects.toThrow("readback failed");
    });

    expect(result.current.job).toEqual(job);
    expect(onJobUpdated).not.toHaveBeenCalled();
  });

  it("does not reselect an old Job when its completion finishes after a Job switch", async () => {
    const pending = deferred();
    mocks.completeJobWithoutChecklist.mockReturnValue(pending.promise);
    mocks.getJobById.mockResolvedValue({ ...job, operationalStatus: "COMPLETED" });
    const { result, onJobUpdated } = openController();
    let completion;
    act(() => { completion = result.current.actions.completeCleaning(); });
    await waitFor(() => expect(mocks.completeJobWithoutChecklist).toHaveBeenCalledWith("job-1"));
    const otherJob = { id: "job-2", operationalStatus: "ASSIGNED" };
    act(() => result.current.openJob(otherJob));
    await act(async () => { pending.resolve({ operationalStatus: "COMPLETED" }); await completion; });
    expect(result.current.job).toEqual(otherJob);
    expect(onJobUpdated).toHaveBeenCalledWith({ ...job, operationalStatus: "COMPLETED" });
  });

  it.each([
    ["deletion", "archive", mocks.archiveJob, { archivedAt: "now" }],
    ["restoration", "restore", mocks.restoreJob, { archivedAt: null }],
  ])("does not reselect an old Job when its %s finishes after a Job switch", async (_what, action, request, change) => {
    const pending = deferred();
    request.mockReturnValue(pending.promise);
    const { result, onJobUpdated } = openController();
    let ended;
    act(() => { ended = result.current.actions[action]({ reason: "OTHER" }); });
    const otherJob = { id: "job-2", operationalStatus: "ASSIGNED" };
    act(() => result.current.openJob(otherJob));
    await act(async () => { pending.resolve(change); await ended; });
    expect(result.current.job).toEqual(otherJob);
    expect(onJobUpdated).toHaveBeenCalledWith({ ...job, ...change });
  });

  it("does not let an old capability response clear a new Job's pending issue", async () => {
    const first = deferred();
    const second = deferred();
    mocks.issueChecklistCapability.mockImplementation(({ jobId }) => jobId === "job-1"
      ? first.promise : second.promise);
    const { result } = openController();
    let oldIssue;
    act(() => { oldIssue = result.current.actions.issueChecklistCapability("cleaner-1"); });
    await waitFor(() => expect(mocks.issueChecklistCapability).toHaveBeenCalledWith({
      jobId: "job-1", cleanerId: "cleaner-1",
    }));
    act(() => result.current.openJob({ id: "job-2", operationalStatus: "ASSIGNED" }));
    let newIssue;
    act(() => { newIssue = result.current.actions.issueChecklistCapability("cleaner-2"); });
    await waitFor(() => expect(result.current.detail.isIssuingChecklistCapability).toBe(true));
    await act(async () => {
      first.resolve({ capability: { state: "ACTIVE", cleanerId: "cleaner-1" }, url: "old-url" });
      await oldIssue;
    });
    expect(result.current.job.id).toBe("job-2");
    expect(result.current.detail.isIssuingChecklistCapability).toBe(true);
    expect(result.current.detail.checklistCapability).toEqual({ state: "NONE" });
    await act(async () => {
      second.resolve({ capability: { state: "ACTIVE", cleanerId: "cleaner-2" }, url: "new-url" });
      await newIssue;
    });
    expect(result.current.detail.checklistCapability.cleanerId).toBe("cleaner-2");
    expect(result.current.detail.isIssuingChecklistCapability).toBe(false);
  });

  it("does not issue a second rotating capability for the same Job after reopening while pending", async () => {
    const pending = deferred();
    mocks.issueChecklistCapability.mockReturnValue(pending.promise);
    const { result } = openController();
    let first;
    act(() => { first = result.current.actions.issueChecklistCapability("cleaner-1"); });
    act(() => result.current.openJob({ ...job }));
    let duplicate;
    await act(async () => { duplicate = await result.current.actions.issueChecklistCapability("cleaner-1"); });
    expect(duplicate).toBeNull();
    expect(mocks.issueChecklistCapability).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve({ capability: { state: "ACTIVE", cleanerId: "cleaner-1" }, url: "old-url" });
      await first;
    });
    expect(result.current.detail.checklistCapability).toEqual({ state: "NONE" });
  });
});
describe("useJobDetailController team that could not be read", () => {
  it("reads only what failed again, and shows it", async () => {
    const job = { id: "team-job", schemaVersion: 2, operationalStatus: "ASSIGNED" };
    const assignments = [{ id: "a1", cleanerId: "sample-cleaner" }];
    mocks.getJobAssignments.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail" }));
    act(() => result.current.openJob(job));
    await waitFor(() => expect(result.current.detail.hasAssignmentsError).toBe(true));
    const offerReads = mocks.getJobOffers.mock.calls.length;

    mocks.getJobAssignments.mockResolvedValue(assignments);
    act(() => result.current.detail.retryTeam());
    expect(result.current.detail.isLoadingAssignments).toBe(true);
    await waitFor(() => expect(result.current.detail.assignments).toEqual(assignments));
    expect(result.current.detail.hasAssignmentsError).toBe(false);
    expect(mocks.getJobOffers).toHaveBeenCalledTimes(offerReads);
  });
});
describe("useJobDetailController worked time readback", () => {
  it("refreshes the Job and assignments after a worked time change on a completed Job", async () => {
    const job = { id: "worked-time-job", schemaVersion: 2, operationalStatus: "COMPLETED" };
    const updated = { ...job, approvedAssignments: { current: "sample-cleaner" } };
    const assignments = [{ id: "current", approvedWork: { minutes: 60 } }];
    const onJobUpdated = vi.fn();
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated }));
    act(() => result.current.openJob(job));
    await waitFor(() => expect(result.current.detail.isLoadingAssignments).toBe(false));
    mocks.getServerJobById.mockResolvedValue(updated);
    mocks.getJobAssignments.mockResolvedValue(assignments);
    await act(async () => result.current.detail.refreshWorkedTime());
    expect(mocks.getServerJobById).toHaveBeenCalledWith(job.id);
    expect(mocks.getJobAssignments).toHaveBeenCalledWith(job.id);
    expect(onJobUpdated).toHaveBeenCalledWith(updated);
    expect(result.current.job).toEqual(updated);
    expect(result.current.detail.assignments).toEqual(assignments);
  });

  it("never puts back the open Job from before the save", async () => {
    const job = { id: "typed-hours-job", schemaVersion: 2, operationalStatus: "ASSIGNED" };
    const completed = { ...job, operationalStatus: "COMPLETED", billing: { hours: { approved: true } } };
    let deliver;
    mocks.subscribeToJob.mockImplementation((id, onChange) => { deliver = onChange; return () => {}; });
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob(job));
    await waitFor(() => expect(result.current.detail.isLoadingAssignments).toBe(false));
    const team = deferred();
    mocks.getJobAssignments.mockReturnValue(team.promise);
    // While the Job is watched, the realtime client answers a read with the copy it already has.
    mocks.getJobById.mockResolvedValue(job);
    mocks.getServerJobById.mockResolvedValue(completed);
    let refreshed;
    act(() => { refreshed = result.current.detail.refreshWorkedTime(); });
    act(() => deliver(completed));
    await act(async () => { team.resolve([]); await refreshed; });
    expect(result.current.job).toEqual(completed);
  });

  it("keeps a newer copy that arrived while the team was read", async () => {
    const job = { id: "busy-job", schemaVersion: 2, operationalStatus: "ASSIGNED" };
    const saved = { ...job, approvedAssignments: { first: "cleaner-1" } };
    const newer = { ...saved, notes: "Changed on another device" };
    let deliver;
    mocks.subscribeToJob.mockImplementation((id, onChange) => { deliver = onChange; return () => {}; });
    const { result } = renderHook(() => useJobDetailController({ view: "job-detail", onJobUpdated: vi.fn() }));
    act(() => result.current.openJob(job));
    await waitFor(() => expect(result.current.detail.isLoadingAssignments).toBe(false));
    const team = deferred();
    mocks.getJobAssignments.mockReturnValue(team.promise);
    mocks.getServerJobById.mockResolvedValue(saved);
    let refreshed;
    act(() => { refreshed = result.current.detail.refreshWorkedTime(); });
    act(() => deliver(newer));
    await act(async () => { team.resolve([]); await refreshed; });
    expect(result.current.job).toEqual(newer);
  });
});
