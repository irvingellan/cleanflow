import { useCallback, useEffect, useRef, useState } from "react";
import { currentOrganizationId } from "../../services/organization/currentOrganization.js";
import { loadWeeklyClose } from "../weekly-close/weeklyCloseService.js";
import { currentServiceMonth, currentServiceWeek } from "../weekly-close/weeklyCloseModel.js";

/** Reuse a recent read so opening Home again does not read the month again. Only the company it belongs to may see it. */
export const earningsCacheMs = 5 * 60_000;
let cached = null;
const recentRead = () => (cached?.organizationId === currentOrganizationId() ? cached : null);

export function clearDashboardEarningsCache() {
  cached = null;
}

/** Services still without an amount, split by why: hours to approve or a missing price. */
function summary(close) {
  const pending = (close.jobs || []).filter((row) => row.clientCharge === null || row.cleanerPayout === null);
  const hours = pending.filter((row) => row.attentionReasons?.includes("hours_review")).length;
  return { period: close.period, overall: close.overall, pending: { hours, price: pending.length - hours } };
}

const systemClock = () => new Date();

/**
 * Week and month earnings for Home. Both come from the Weekly close model, so
 * Home shows exactly the totals the Weekly close shows for the same dates
 * (completed, non-archived REAL services by service date). The read starts only
 * while Home is open and never blocks the rest of the dashboard.
 */
export function useDashboardEarnings({ enabled, load = loadWeeklyClose, clock = systemClock }) {
  const [state, setState] = useState(() => {
    const recent = recentRead();
    return recent ? { status: "ready", ...recent.value } : { status: "idle" };
  });
  const controller = useRef(null);

  const run = useCallback(async ({ force = false } = {}) => {
    const now = clock();
    const week = currentServiceWeek(now);
    const month = currentServiceMonth(now);
    const key = `${week.start}|${month.start}`;
    const recent = recentRead();
    if (!force && recent?.key === key && now.getTime() - recent.at < earningsCacheMs) {
      setState({ status: "ready", ...recent.value });
      return;
    }
    const organizationId = currentOrganizationId();
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setState((current) => (current.status === "ready" ? { ...current, status: "refreshing" } : { status: "loading" }));
    try {
      const [weekClose, monthClose] = await Promise.all([
        load(week, { signal: abort.signal }),
        load(month, { signal: abort.signal }),
      ]);
      if (abort.signal.aborted) return;
      const value = { week: summary(weekClose), month: summary(monthClose) };
      cached = { organizationId, key, at: clock().getTime(), value };
      setState({ status: "ready", ...value });
    } catch {
      if (abort.signal.aborted) return;
      setState({ status: "error" });
    }
  }, [load, clock]);

  useEffect(() => {
    if (!enabled) return undefined;
    void run();
    return () => controller.current?.abort();
  }, [enabled, run]);

  const reload = useCallback(() => run({ force: true }), [run]);
  /** Reads again only what is no longer recent. */
  const refresh = useCallback(() => run(), [run]);
  return { ...state, reload, refresh };
}
