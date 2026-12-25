import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { returnToAppAfter } from "../../test/returnToApp.js";
import { useJobsWorklist } from "./useJobsWorklist.js";

const mocks = vi.hoisted(() => ({ getJobs: vi.fn(), getAllCleaners: vi.fn() }));
vi.mock("./jobService.js", () => ({ getJobs: mocks.getJobs }));
vi.mock("../cleaners/cleanerService.js", () => ({ getAllCleaners: mocks.getAllCleaners }));

function page(id, cursor = null) {
  return {
    jobs: id ? [{ id }] : [], hasMore: Boolean(cursor),
    nextPageCursors: { activeCursor: cursor, completedCursor: null, activeExhausted: !cursor, completedExhausted: true },
  };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const paneProps = { view: "job-detail", detailPaneActive: true, preserveLoadedJobs: true };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getAllCleaners.mockResolvedValue([]);
});

async function openPane(firstPage = page("initial", "initial-cursor")) {
  mocks.getJobs.mockResolvedValueOnce(firstPage);
  const hook = renderHook((props) => useJobsWorklist(props), { initialProps: { view: "job-list" } });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  hook.rerender(paneProps);
  return hook;
}

describe("Services pane worklist queries", () => {
  it("reuses loaded pages on opening the pane and paginates with their original cursor", async () => {
    const { result } = await openPane();
    expect(mocks.getJobs).toHaveBeenCalledTimes(1);
    expect(mocks.getAllCleaners).toHaveBeenCalledTimes(1);
    mocks.getJobs.mockResolvedValueOnce(page("next"));
    await act(async () => result.current.loadMore());
    expect(mocks.getJobs).toHaveBeenLastCalledWith(expect.objectContaining({ status: "open", datePreset: "any" }),
      expect.objectContaining({ activeCursor: "initial-cursor" }));
    expect(result.current.jobs.map(({ id }) => id)).toEqual(["initial", "next"]);
  });

  it.each([{ status: "completed" }, { datePreset: "today" }, { date: "2027-01-31" }])("reloads the first page for a pane filter %j without keeping unmatched jobs", async (updates) => {
    const { result } = await openPane();
    mocks.getJobs.mockResolvedValueOnce(page("matching"));
    act(() => result.current.setFilters((current) => ({ ...current, ...updates })));
    await waitFor(() => expect(result.current.jobs).toEqual([{ id: "matching" }]));
    expect(mocks.getJobs).toHaveBeenLastCalledWith(expect.objectContaining(updates), { includeArchived: false });
    expect(result.current.hasMore).toBe(false);
  });

  it("reloads when excluded-record scope changes, and allows clearing a filter that has no results", async () => {
    const { result, rerender } = await openPane();
    mocks.getJobs.mockResolvedValueOnce(page(null));
    rerender({ ...paneProps, includeArchived: true });
    await waitFor(() => expect(result.current.jobs).toEqual([]));
    expect(mocks.getJobs).toHaveBeenLastCalledWith(expect.any(Object), { includeArchived: true });
    mocks.getJobs.mockResolvedValueOnce(page("restored"));
    rerender(paneProps);
    await waitFor(() => expect(result.current.jobs).toEqual([{ id: "restored" }]));
  });

  it.each(["success", "error"])("ignores a previous filter's late pagination %s", async (outcome) => {
    const { result } = await openPane();
    const older = deferred();
    const replacement = deferred();
    mocks.getJobs.mockReturnValueOnce(older.promise).mockReturnValueOnce(replacement.promise);
    act(() => { void result.current.loadMore(); });
    act(() => { void result.current.loadMore(); });
    expect(mocks.getJobs).toHaveBeenCalledTimes(2);
    act(() => result.current.setFilters((current) => ({ ...current, status: "completed" })));
    expect(result.current.isLoadingMore).toBe(false);
    expect(result.current.isLoading).toBe(true);
    await act(async () => outcome === "success" ? older.resolve(page("wrong-old-job", "wrong-cursor")) : older.reject(new Error("old page failed")));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.hasError).toBe(false);
    await act(async () => replacement.resolve(page("completed-job", "new-cursor")));
    expect(result.current.jobs).toEqual([{ id: "completed-job" }]);
    mocks.getJobs.mockResolvedValueOnce(page("next-completed"));
    await act(async () => result.current.loadMore());
    expect(mocks.getJobs).toHaveBeenLastCalledWith(expect.objectContaining({ status: "completed" }),
      expect.objectContaining({ activeCursor: "new-cursor" }));
  });

  it("keeps client-only search local and refreshes normally on return to the full list", async () => {
    const { result, rerender } = await openPane();
    act(() => result.current.setFilters((current) => ({ ...current, search: "cottage", cleanerId: "synthetic-cleaner" })));
    expect(mocks.getJobs).toHaveBeenCalledTimes(1);
    mocks.getJobs.mockResolvedValueOnce(page("fresh"));
    rerender({ view: "job-list", preserveLoadedJobs: false });
    await waitFor(() => expect(result.current.jobs).toEqual([{ id: "fresh" }]));
    expect(mocks.getJobs).toHaveBeenCalledTimes(2);
  });

  it("keeps the loaded list on screen on return and refreshes it once", async () => {
    const { result, rerender } = await openPane();
    const refresh = deferred();
    mocks.getJobs.mockReturnValueOnce(refresh.promise);

    rerender({ view: "job-list", detailPaneActive: true, preserveLoadedJobs: true });
    expect(result.current).toMatchObject({ isLoading: false, isRefreshing: true, hasMore: true, jobs: [{ id: "initial" }] });
    // The list found its place again, so the pane state is dropped while the read is running.
    rerender({ view: "job-list", detailPaneActive: false, preserveLoadedJobs: false });
    expect(result.current).toMatchObject({ isLoading: false, isRefreshing: true });
    await act(async () => refresh.resolve(page("fresh")));

    expect(mocks.getJobs).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ isLoading: false, isRefreshing: false });
    expect(result.current.jobs.map(({ id }) => id)).toEqual(["initial", "fresh"]);
  });

  it("keeps the loaded list when its refresh fails, and asks again on request", async () => {
    const { result, rerender } = await openPane();
    mocks.getJobs.mockRejectedValueOnce(new Error("offline"));
    rerender({ view: "job-list", preserveLoadedJobs: false });
    await waitFor(() => expect(result.current.hasError).toBe(true));
    expect(result.current).toMatchObject({ isLoading: false, isRefreshing: false, hasMore: true, jobs: [{ id: "initial" }] });

    mocks.getJobs.mockResolvedValueOnce(page("fresh"));
    act(() => result.current.retry());
    expect(result.current).toMatchObject({ isLoading: false, isRefreshing: true, hasError: false, jobs: [{ id: "initial" }] });
    await waitFor(() => expect(result.current.jobs).toEqual([{ id: "fresh" }]));
  });

  it("does not leave another filter's services under the error", async () => {
    const { result } = await openPane();
    mocks.getJobs.mockRejectedValueOnce(new Error("offline"));
    act(() => result.current.setFilters((current) => ({ ...current, status: "completed" })));
    await waitFor(() => expect(result.current.hasError).toBe(true));
    expect(result.current.jobs).toEqual([]);
  });

  it("keeps the loaded pages when the next one fails, and can load it again", async () => {
    const { result } = await openPane();
    mocks.getJobs.mockRejectedValueOnce(new Error("offline"));
    await act(async () => result.current.loadMore());
    expect(result.current).toMatchObject({ hasError: true, hasMore: true, jobs: [{ id: "initial" }] });

    mocks.getJobs.mockResolvedValueOnce(page("next"));
    await act(async () => result.current.loadMore());
    expect(result.current).toMatchObject({ hasError: false, jobs: [{ id: "initial" }, { id: "next" }] });
  });

  it("shows the loading state again when the list returns with another filter", async () => {
    const { result, rerender } = await openPane();
    mocks.getJobs.mockReturnValueOnce(deferred().promise);
    act(() => result.current.setFilters((current) => ({ ...current, status: "completed" })));
    rerender({ view: "job-list", preserveLoadedJobs: false });
    expect(result.current).toMatchObject({ isLoading: true, isRefreshing: false });
  });

  describe("coming back to the app", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
    afterEach(() => vi.useRealTimers());

    async function openList(firstPage) {
      mocks.getJobs.mockResolvedValueOnce(firstPage);
      const hook = renderHook((props) => useJobsWorklist(props), { initialProps: { view: "job-list" } });
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
      return hook;
    }

    it("shows the list as it is now, without blanking it", async () => {
      const { result } = await openList(page("finished-meanwhile"));
      const refresh = deferred();
      mocks.getJobs.mockReturnValueOnce(refresh.promise);
      await returnToAppAfter(10 * 60_000);
      expect(result.current).toMatchObject({ isLoading: false, isRefreshing: true, jobs: [{ id: "finished-meanwhile" }] });
      await act(async () => refresh.resolve(page("open-now")));
      expect(result.current).toMatchObject({ isRefreshing: false, jobs: [{ id: "open-now" }] });
      expect(mocks.getJobs).toHaveBeenCalledTimes(2);
    });

    it("keeps the pages the manager had already loaded", async () => {
      const { result } = await openList(page("first", "cursor"));
      mocks.getJobs.mockResolvedValueOnce(page("second"));
      await act(async () => result.current.loadMore());
      mocks.getJobs.mockResolvedValueOnce(page("first", "cursor"));
      await returnToAppAfter(10 * 60_000);
      expect(mocks.getJobs).toHaveBeenCalledTimes(3);
      expect(result.current.jobs.map(({ id }) => id)).toEqual(["first", "second"]);

      // Asking for it by hand starts over, as before.
      mocks.getJobs.mockResolvedValueOnce(page("first", "cursor"));
      await act(async () => result.current.retry());
      expect(result.current.jobs.map(({ id }) => id)).toEqual(["first"]);
    });

    it("reads nothing while the list is not on screen", async () => {
      const { rerender } = await openList(page("one"));
      rerender({ view: "dashboard" });
      await returnToAppAfter(10 * 60_000);
      expect(mocks.getJobs).toHaveBeenCalledTimes(1);
    });
  });

  it("starts the list over when asked, also after a page that failed", async () => {
    mocks.getJobs.mockResolvedValueOnce(page("first", "cursor"));
    const { result } = renderHook(() => useJobsWorklist({ view: "job-list" }));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    mocks.getJobs.mockRejectedValueOnce(new Error("offline"));
    await act(async () => result.current.loadMore());
    expect(result.current.hasError).toBe(true);

    mocks.getJobs.mockResolvedValueOnce(page("newest", "cursor"));
    await act(async () => result.current.refresh());
    expect(mocks.getJobs).toHaveBeenLastCalledWith(expect.any(Object), { includeArchived: false });
    expect(result.current).toMatchObject({ hasError: false, jobs: [{ id: "newest" }] });
  });

  it("does not load a hidden pane for Jobs opened from other surfaces", () => {
    renderHook(() => useJobsWorklist({ view: "job-detail", detailPaneActive: false }));
    expect(mocks.getJobs).not.toHaveBeenCalled();
    expect(mocks.getAllCleaners).not.toHaveBeenCalled();
  });
});
