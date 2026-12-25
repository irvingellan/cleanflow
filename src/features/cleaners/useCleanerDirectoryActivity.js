import { useEffect, useState } from "react";
import { getServicePeriodJobs } from "../jobs/jobService.js";
import { readCurrentAndUpcomingAvailability } from "../availability/managerAvailabilityService.js";
import { withReadDeadline } from "../../services/firebase/serverReads.js";
import { currentServiceWeek, serviceToday } from "../weekly-close/weeklyCloseModel.js";
import { activityLookaheadDays, addServiceDays, buildCleanerActivity } from "./cleanerDirectoryActivity.js";

/**
 * Two read-only queries for the Cleaners list: the jobs from Monday of this
 * service week through the lookahead window, and the time off that has not
 * ended. A failure or a truncated read shows nothing extra, never "no services".
 */
export async function loadCleanerDirectoryActivity({ now = new Date(), signal } = {}) {
  const today = serviceToday(now);
  const week = currentServiceWeek(now);
  const end = addServiceDays(today, activityLookaheadDays - 1);
  const [{ jobs, coverage }, blocks] = await Promise.all([
    // A stalled read must not leave the placeholders up forever.
    withReadDeadline(getServicePeriodJobs({ start: week.start, end: end > week.end ? end : week.end }, { signal })),
    // Time off is extra: if it cannot be read, the list still shows the services.
    readCurrentAndUpcomingAvailability(today).catch(() => []),
  ]);
  if (coverage?.truncated) return null;
  return { today, byCleaner: buildCleanerActivity({ jobs, blocks, today, week }) };
}

const loading = Object.freeze({ loading: true });

/** `{ loading: true }` while loading, `null` when unavailable, otherwise `{ today, byCleaner }`. */
export function useCleanerDirectoryActivity(enabled) {
  const [activity, setActivity] = useState(loading);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    setActivity(loading);
    loadCleanerDirectoryActivity({ signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setActivity(result); })
      .catch(() => { if (!controller.signal.aborted) setActivity(null); });
    return () => controller.abort();
  }, [enabled]);

  return activity;
}
