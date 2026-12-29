import { useCallback, useEffect, useState } from "react";
import { addDaysToKey, localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { repeatNoticeDays } from "./repeatSeries.js";
import { getEndingRepeats } from "./repeatService.js";

/**
 * The repetitions that end within two weeks, or ended up to two weeks ago. Read on its own and only while Home is
 * open: a failure leaves the rest of Home as it is, and each service page says the same thing.
 */
export function useEndingRepeats({ enabled }) {
  const [services, setServices] = useState([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let isCurrent = true;
    const today = localDateKey();
    getEndingRepeats({ start: addDaysToKey(today, -repeatNoticeDays), end: addDaysToKey(today, repeatNoticeDays) }).then(
      (read) => { if (isCurrent) setServices(read); },
      () => {},
    );
    return () => { isCurrent = false; };
  }, [enabled, attempt]);

  return { services, reload: useCallback(() => setAttempt((count) => count + 1), []) };
}
