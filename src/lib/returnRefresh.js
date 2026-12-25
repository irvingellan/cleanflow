import { useEffect, useRef } from "react";

/** A shorter absence (a message, another tab) keeps what was just read. */
export const returnRefreshMs = 60_000;

/**
 * Reads the open screen again when the person comes back to the app. A phone keeps the
 * app in memory for hours and a laptop keeps its tab for days: without this, the screen
 * goes on showing the moment it was opened, and its "today" can be yesterday.
 *
 * `isOpen` is for a screen that reads when it opens; the count starts there.
 */
export function useReturnRefresh(refresh, isOpen = true) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });

  useEffect(() => {
    if (!isOpen) return undefined;
    let readAt = Date.now();
    const onReturn = () => {
      if (document.visibilityState === "hidden" || navigator.onLine === false) return;
      if (Date.now() - readAt < returnRefreshMs) return;
      readAt = Date.now();
      latest.current();
    };
    // One return can fire several of these; the first one resets the count.
    document.addEventListener("visibilitychange", onReturn);
    for (const event of ["pageshow", "focus", "online"]) window.addEventListener(event, onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      for (const event of ["pageshow", "focus", "online"]) window.removeEventListener(event, onReturn);
    };
  }, [isOpen]);
}
