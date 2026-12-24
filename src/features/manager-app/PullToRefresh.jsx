import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { detectPlatform, isStandalone } from "../install/installEnvironment.js";

/** How far the page has to be stretched for letting go to read the screen again. */
export const pullDistance = 76;

/** A reading that ends at once is still seen. */
export const shortestReadingMs = 600;

/**
 * Pull to refresh for the installed iPhone app, the one place without it: Safari and
 * Android bring their own. iOS already stretches the page below the top bar. This only
 * watches that, so the scroll stays the phone's own.
 *
 * `onRefresh` may return a promise. `isRefreshing` is for a screen that tells it by itself.
 */
export function PullToRefresh({ onRefresh, isRefreshing = false }) {
  const { translate } = useTranslation();
  const [isOffered] = useState(() => isStandalone() && detectPlatform() === "ios");
  const [phase, setPhase] = useState("rest");
  const now = useRef(phase); // For events that arrive before the next render.
  const mark = useRef(null);
  const latest = useRef(onRefresh);
  useEffect(() => { latest.current = onRefresh; });

  function go(next) {
    now.current = next;
    setPhase(next);
  }

  useEffect(() => {
    if (!isOffered) return undefined;
    let isOpen = true;
    let isHeld = false;
    let timer;

    async function read() {
      go("reading");
      const seen = new Promise((resolve) => { timer = setTimeout(resolve, shortestReadingMs); });
      try {
        await latest.current();
      } catch {
        // The screen itself says what it could not read.
      }
      await seen;
      if (isOpen) go("settling");
    }

    const onScroll = () => {
      if (["reading", "settling"].includes(now.current)) return;
      // A fast scroll to the top ends in a bounce, with nobody holding the page.
      if (now.current === "rest" && !isHeld) return;
      const distance = Math.max(0, -window.scrollY);
      mark.current.style.setProperty("--pull", distance);
      if (!distance) go("rest");
      else go(distance < pullDistance ? "pull" : "ready");
    };
    const onTouch = (event) => {
      isHeld = event.touches.length > 0;
      if (event.type === "touchend" && !isHeld && now.current === "ready") void read();
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    for (const type of ["touchstart", "touchend", "touchcancel"]) window.addEventListener(type, onTouch, { passive: true });
    return () => {
      isOpen = false;
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      for (const type of ["touchstart", "touchend", "touchcancel"]) window.removeEventListener(type, onTouch);
    };
  }, [isOffered]);

  useEffect(() => {
    if (phase === "settling" && !isRefreshing) go("rest");
  }, [phase, isRefreshing]);

  if (!isOffered) return null;
  const isReading = phase === "reading" || phase === "settling";
  return (
    <div ref={mark} className="cf-pull" data-phase={isReading ? "reading" : phase}>
      <Icon name="refresh" size={18} />
      <span className="visually-hidden" role="status">{isReading ? translate("common.refreshing") : ""}</span>
    </div>
  );
}
