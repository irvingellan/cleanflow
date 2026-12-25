import { useLayoutEffect, useRef } from "react";
import { keepPlace } from "./pageScroll.js";

/**
 * What the app knows about moving between screens.
 *
 * - A move can say what it is ("back" or "menu"), so the screen that opens
 *   knows whether to keep its place in the list. See ScreenStage.
 * - Every open screen, sheet or photo says what "back" means on it, and the
 *   phone's back gesture runs the last one instead of leaving the app.
 * - The browser's history follows the app with one entry per step back. While
 *   the finger moves, the phone slides in the picture it kept of the entry
 *   below, so that entry must be the screen Back returns to.
 */

const stepKey = "cleanflowStep";
const backActions = [];
let screenDepth = 0;
let mark = null;
let browserHistory = null;
let isFollowQueued = false;

/**
 * Says what the move that is about to happen is. `still` skips its animation;
 * `onUnused` runs when no screen changed (the menu item was already open).
 */
export function markNavigation(kind, { still = false, onUnused } = {}) {
  const current = { kind, still };
  mark = current;
  setTimeout(() => {
    if (mark !== current) return;
    mark = null;
    onUnused?.();
  }, 0);
}

export function takeNavigationMark() {
  const taken = mark;
  mark = null;
  return taken;
}

/**
 * How many Backs lead from the next screen to the app's first one. Say it while
 * the old screen is still on the page: the browser keeps the picture and the
 * scroll position of an entry at the moment it is left.
 */
export function setScreenDepth(depth) {
  screenDepth = depth;
  browserHistory?.enter();
}

function historyStep() {
  return window.history.state?.[stepKey] || 0;
}

/**
 * A link to a part of the same screen. The browser would add an entry of its own
 * for it, without a step, which looks like the way back to the first screen.
 */
function goToPart(event) {
  const link = event.target.closest?.('a[href^="#"]');
  if (!link || event.defaultPrevented) return;
  event.preventDefault();
  const part = document.getElementById(link.getAttribute("href").slice(1));
  if (!part) return;
  part.scrollIntoView();
  // The keyboard and screen readers go on from there, as with the browser's own jump.
  part.tabIndex = -1;
  part.focus({ preventScroll: true });
}

/** Once per update: React can close one thing and open another in the same one. */
function followSoon() {
  if (!browserHistory || isFollowQueued) return;
  isFollowQueued = true;
  queueMicrotask(() => {
    isFollowQueued = false;
    browserHistory?.follow();
  });
}

function useBackAction(action, { isCover, isOpen }) {
  const latest = useRef(action);
  useLayoutEffect(() => { latest.current = action; });
  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    const entry = { run: () => latest.current?.(), isCover };
    backActions.push(entry);
    followSoon();
    return () => {
      backActions.splice(backActions.indexOf(entry), 1);
      followSoon();
    };
  }, [isCover, isOpen]);
}

/** A screen's own Back: the phone's back gesture runs it while the screen is open. */
export function useBackHandler(handler) {
  useBackAction(handler, { isCover: false, isOpen: true });
}

/** What opens over a screen (a sheet, a panel, a photo): the phone's back gesture closes it first. */
export function useCloseOnBack(close, isOpen = true) {
  useBackAction(close, { isCover: true, isOpen });
}

/**
 * Connects the phone's back gesture (and the browser's Back) to the app.
 * `fallback` answers when the open screen has no Back of its own; without it
 * the gesture leaves the app, as on any first screen. `depth` is for apps
 * without a ScreenStage, which otherwise says it.
 */
export function useBackGesture(fallback, depth) {
  const latest = useRef(fallback);

  useLayoutEffect(() => {
    latest.current = fallback;
    if (depth !== undefined) setScreenDepth(depth);
    browserHistory?.follow();
  });

  useLayoutEffect(() => {
    // A reload keeps the entries of the visit before it and opens the app again.
    let entriesBelow = Math.max(0, historyStep() - screenDepth);
    let ownStep = null;
    const leftAt = [];
    const wantedStep = () => entriesBelow + screenDepth + backActions.filter(({ isCover }) => isCover).length;

    function addEntriesUpTo(wanted) {
      // `history.go()` answers later. The app is already where it wants to be,
      // so whatever changed meanwhile waits for the answer.
      if (ownStep) return;
      try {
        for (let next = historyStep() + 1; next <= wanted; next += 1) {
          leftAt[next - 1] = window.scrollY;
          window.history.pushState({ ...window.history.state, [stepKey]: next }, "");
        }
      } catch {
        // Safari refuses more than 100 entries in 30 seconds. The screens work without them.
      }
    }

    /** The next screen. What was open over the old one closes with it. */
    const enter = () => addEntriesUpTo(entriesBelow + screenDepth);

    function follow() {
      const wanted = wantedStep();
      addEntriesUpTo(wanted);
      const step = historyStep();
      if (ownStep || step <= wanted) return;
      ownStep = setTimeout(() => { ownStep = null; }, 2000);
      window.history.go(wanted - step);
    }

    function onPopState(event) {
      if (ownStep) {
        clearTimeout(ownStep);
        ownStep = null;
        keepPlace(leftAt[historyStep()]);
        follow();
        return;
      }
      if (historyStep() >= wantedStep()) {
        keepPlace();
        follow(); // Forward: what Back closed is not opened again.
        return;
      }
      const goBack = backActions.at(-1)?.run || latest.current;
      if (!goBack) {
        entriesBelow = 0;
        follow();
        return;
      }
      // iPhones and newer Androids already slid the page with the finger.
      markNavigation("back", { still: event.hasUAVisualTransition !== false });
      goBack();
      // By then React has put the screen on the page, and the browser has not scrolled it yet.
      queueMicrotask(() => keepPlace(leftAt[historyStep()]));
      // A Back that only asked something left the screen open: be ready again.
      setTimeout(() => browserHistory?.follow(), 0);
    }

    window.addEventListener("popstate", onPopState);
    document.addEventListener("click", goToPart);
    browserHistory = { enter, follow };
    follow();
    return () => {
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", goToPart);
      clearTimeout(ownStep);
      browserHistory = null;
      screenDepth = 0;
    };
  }, []);
}
