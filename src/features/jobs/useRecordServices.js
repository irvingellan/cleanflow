import { useCallback, useEffect, useState } from "react";
import { withReadDeadline } from "../../services/firebase/serverReads.js";
import { addServiceDays } from "../cleaners/cleanerDirectoryActivity.js";
import { getCleanerNamesById } from "../cleaners/cleanerService.js";
import { serviceToday } from "../weekly-close/weeklyCloseModel.js";
import { getServicePeriodJobs } from "./jobService.js";
import { rosterCleanerIds } from "./offerSlots.js";
import { recordWindowDays } from "./recordServices.js";

/**
 * Two read-only queries for the Properties and Clients lists: two months ahead and
 * two months back. Without the first there is nothing to say; the past and the
 * cleaners' names are extra, and are left out when they cannot be read.
 */
export async function loadRecordServices({ now = new Date(), signal } = {}) {
  const today = serviceToday(now);
  const [ahead, back] = await Promise.all([
    withReadDeadline(getServicePeriodJobs({ start: today, end: addServiceDays(today, recordWindowDays) }, { signal })),
    withReadDeadline(getServicePeriodJobs(
      { start: addServiceDays(today, -recordWindowDays), end: addServiceDays(today, -1) }, { signal, latestFirst: true },
    )).catch(() => null),
  ]);
  const openJobs = ahead.jobs.filter((job) => !job.archivedAt && job.operationalStatus !== "COMPLETED");
  const cleanerNames = await getCleanerNamesById([...new Set(openJobs.flatMap(rosterCleanerIds))]).catch(() => ({}));
  return {
    today,
    jobs: [...ahead.jobs, ...(back?.jobs ?? [])],
    cleanerNames,
    isPastComplete: Boolean(back && !back.coverage?.truncated),
  };
}

const loading = Object.freeze({ loading: true });

/** `services` is `{ loading: true }` before the first answer and `null` when it could not be read. */
export function useRecordServices(isOpen) {
  const [services, setServices] = useState(loading);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isOpen) return undefined;
    const controller = new AbortController();
    const settle = (result) => { if (!controller.signal.aborted) setServices(result); };
    loadRecordServices({ signal: controller.signal }).then(settle, () => settle(null));
    return () => controller.abort();
  }, [isOpen, attempt]);

  const refresh = useCallback(() => setAttempt((count) => count + 1), []);
  return { services, refresh };
}
