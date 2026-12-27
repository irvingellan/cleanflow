import { useCallback, useEffect, useState } from "react";
import { localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { normalizeRepeat } from "./repeatDates.js";
import { readRepeatSeries } from "./repeatSeries.js";
import { getPropertyJobsFrom } from "./repeatService.js";

/** The repetition of one service. What was read stays on the screen while it is read again. */
export function useRepeatSeries(job) {
  const [read, setRead] = useState({ jobs: null, hasError: false });
  const [attempt, setAttempt] = useState(0);
  const today = localDateKey();
  const from = job.scheduledDate < today ? job.scheduledDate : today;
  const isRepeating = normalizeRepeat(job.repeat) !== null;

  useEffect(() => {
    if (!isRepeating) return undefined;
    let isCurrent = true;
    getPropertyJobsFrom(job.propertyId, from).then(
      ({ jobs }) => { if (isCurrent) setRead({ jobs, hasError: false }); },
      () => { if (isCurrent) setRead(({ jobs }) => ({ jobs, hasError: true })); },
    );
    return () => { isCurrent = false; };
  }, [isRepeating, job.propertyId, from, attempt]);

  return {
    series: isRepeating && read.jobs ? readRepeatSeries(job, read.jobs, today) : null,
    hasError: read.hasError,
    reload: useCallback(() => setAttempt((count) => count + 1), []),
  };
}
