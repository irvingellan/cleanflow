import { useEffect, useRef, useState } from "react";
import { useReturnRefresh } from "../../lib/returnRefresh.js";
import { getAllCleaners } from "../cleaners/cleanerService.js";
import { getJobs } from "./jobService.js";
import { createJobListFilters } from "./jobListFilters.js";

function initialPageCursors() {
  return {
    activeCursor: null,
    completedCursor: null,
    activeExhausted: false,
    completedExhausted: false,
  };
}

function mergeJobs(currentJobs, incomingJobs) {
  return [
    ...new Map([...currentJobs, ...incomingJobs].map((job) => [job.id, job])).values(),
  ];
}

/**
 * Owns the bounded Jobs worklist. Navigation stays in the application shell so
 * Dashboard and detail-origin behavior remain explicit at the integration boundary.
 *
 * A list that was already loaded with the same filters stays on screen while it
 * refreshes (`isRefreshing`), and also when that fails (`hasError` with `jobs`);
 * `isLoading` is only for a list with nothing to show yet.
 */
export function useJobsWorklist({ view, detailPaneActive = false, preserveLoadedJobs = false, includeArchived = false }) {
  const [jobs, setJobs] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [failure, setFailure] = useState(null);
  const [attempt, setAttempt] = useState({ isReturn: false });
  const [filters, setFilters] = useState(createJobListFilters);
  const [cleaners, setCleaners] = useState([]);
  const [pageCursors, setPageCursors] = useState(initialPageCursors);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const requestGeneration = useRef(0);
  const loadedQuery = useRef(null);
  const hasExtraPages = useRef(false);
  const loadingMoreRequest = useRef(null);
  const previousViewRef = useRef(view);
  const previousAttemptRef = useRef(attempt);
  const queryKey = JSON.stringify([filters.status, filters.datePreset, filters.date, includeArchived]);
  const isPaneOpen = view === "job-detail" && detailPaneActive;
  const isEnteringJobList =
    view === "job-list" && previousViewRef.current !== "job-list" && loadedQuery.current !== queryKey;
  const isWorklistLoading = isLoading || isEnteringJobList;

  useReturnRefresh(() => setAttempt({ isReturn: true }), view === "job-list" || isPaneOpen);

  useEffect(() => {
    previousViewRef.current = view;
    const isRetry = previousAttemptRef.current !== attempt;
    previousAttemptRef.current = attempt;
    const generation = ++requestGeneration.current;
    const isCurrent = () => requestGeneration.current === generation;
    const cancel = () => { requestGeneration.current += 1; };
    loadingMoreRequest.current = null;
    setIsLoadingMore(false);

    const isLoaded = loadedQuery.current === queryKey;
    // Opening a loaded list beside a Job reuses its page and cursors. Changing
    // a server-side filter must instead start a fresh query, even in the pane.
    if ((view !== "job-list" && !isPaneOpen) || (isPaneOpen && isLoaded && !isRetry)) {
      setIsLoading(false);
      setIsRefreshing(false);
      return cancel;
    }

    // Coming back to the app does not undo "load more".
    const isReturn = isRetry && attempt.isReturn;
    const preservePage = isLoaded && (preserveLoadedJobs || (isReturn && hasExtraPages.current));
    setIsLoading(!isLoaded);
    setIsRefreshing(isLoaded);
    setFailure(null);
    if (!isLoaded) {
      loadedQuery.current = null;
      setPageCursors(initialPageCursors());
      setHasMore(false);
    }

    async function loadJobs() {
      try {
        const [loadedJobPage, loadedCleaners] = await Promise.all([
          getJobs(filters, { includeArchived }),
          getAllCleaners(),
        ]);

        if (isCurrent()) {
          loadedQuery.current = queryKey;
          if (!preservePage) hasExtraPages.current = false;
          setJobs((currentJobs) =>
            preservePage
              ? mergeJobs(currentJobs, loadedJobPage.jobs)
              : loadedJobPage.jobs,
          );
          setCleaners(loadedCleaners);
          setPageCursors(loadedJobPage.nextPageCursors);
          setHasMore(loadedJobPage.hasMore);
        }
      } catch {
        if (isCurrent()) {
          // Services of the filters before these would pass for the answer.
          if (!isLoaded) setJobs([]);
          setFailure("list");
        }
      } finally {
        if (isCurrent()) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    }

    loadJobs();

    return cancel;
  }, [view, isPaneOpen, queryKey, attempt]);

  async function loadMore() {
    if (isWorklistLoading || isRefreshing || !hasMore || loadingMoreRequest.current) return;
    const generation = requestGeneration.current;
    const request = {};
    loadingMoreRequest.current = request;
    const isCurrent = () => requestGeneration.current === generation && loadingMoreRequest.current === request;
    setFailure(null);
    setIsLoadingMore(true);

    try {
      const loadedJobPage = await getJobs(filters, { ...pageCursors, includeArchived });
      if (!isCurrent()) return;
      hasExtraPages.current = true;
      setJobs((currentJobs) => mergeJobs(currentJobs, loadedJobPage.jobs));
      setPageCursors(loadedJobPage.nextPageCursors);
      setHasMore(loadedJobPage.hasMore);
    } catch {
      if (isCurrent()) setFailure("more");
    } finally {
      if (isCurrent()) {
        loadingMoreRequest.current = null;
        setIsLoadingMore(false);
      }
    }
  }

  /** Starts the list over, from its first page. */
  function refresh() {
    setAttempt({ isReturn: false });
  }

  function retry() {
    if (failure === "more") loadMore();
    else refresh();
  }

  function resetPagination() {
    setPageCursors(initialPageCursors());
    setHasMore(false);
  }

  function replaceJob(updatedJob) {
    setJobs((currentJobs) =>
      currentJobs.map((job) => (job.id === updatedJob.id ? updatedJob : job)),
    );
  }

  function removeJob(jobId) {
    setJobs((currentJobs) => currentJobs.filter((job) => job.id !== jobId));
  }

  return {
    jobs,
    isLoading: isWorklistLoading,
    isRefreshing,
    hasError: failure !== null,
    filters,
    cleaners,
    hasMore,
    isLoadingMore,
    setFilters,
    resetPagination,
    loadMore,
    refresh,
    retry,
    replaceJob,
    removeJob,
  };
}
