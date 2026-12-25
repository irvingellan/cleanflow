import { act, fireEvent } from "@testing-library/react";
import { vi } from "vitest";

/**
 * The browser's history, driven by hand: jsdom cannot say which entry the page
 * landed on. As in a browser, `history.go()` answers a moment later, and each
 * entry keeps the scroll position it was left at and returns to it.
 */
export function trackHistorySteps() {
  let entries = [{ state: null, url: "/" }];
  let position = 0;

  const leave = () => { entries = entries.with(position, { ...entries[position], leftAt: window.scrollY }); };

  function step(delta) {
    leave();
    position += delta;
    act(() => { window.dispatchEvent(new PopStateEvent("popstate", { state: entries[position].state })); });
    const { leftAt = 0 } = entries[position];
    if (leftAt === window.scrollY) return;
    window.scrollTo({ top: leftAt });
    act(() => { window.dispatchEvent(new Event("scroll")); });
  }

  const spies = [
    vi.spyOn(window.history, "state", "get").mockImplementation(() => entries[position].state),
    vi.spyOn(window.history, "pushState").mockImplementation((state, _title, url) => {
      leave();
      entries = [...entries.slice(0, position + 1), { state, url: url || entries[position].url }];
      position += 1;
    }),
    vi.spyOn(window.history, "replaceState").mockImplementation((state, _title, url) => {
      entries = entries.with(position, { ...entries[position], state, url: url || entries[position].url });
    }),
    vi.spyOn(window.history, "go").mockImplementation((delta) => { setTimeout(() => step(delta), 0); }),
  ];
  /** A tap on a "#part" link. Unless the app answers it, the browser adds an entry without a state and tells the page. */
  function follow(link) {
    if (!fireEvent.click(link)) return;
    leave();
    entries = [...entries.slice(0, position + 1), { state: null, url: link.getAttribute("href") }];
    position += 1;
    act(() => { window.dispatchEvent(new PopStateEvent("popstate", { state: null })); });
  }

  return {
    urls: () => entries.map(({ url }) => url),
    position: () => position,
    /** Where the page was when each entry was left. */
    leftAt: () => entries.map(({ leftAt }) => leftAt),
    /** What the person does. Back is -1, forward is 1: land on another entry, then tell the page. */
    step,
    follow,
    restore: () => spies.forEach((spy) => spy.mockRestore()),
  };
}
