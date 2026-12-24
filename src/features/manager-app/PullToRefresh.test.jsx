import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { pullPage, stretchPage, touchPage } from "../../test/pullPage.js";
import { PullToRefresh, pullDistance, shortestReadingMs } from "./PullToRefresh.jsx";

const device = vi.hoisted(() => ({}));
vi.mock("../install/installEnvironment.js", () => ({
  detectPlatform: () => device.platform,
  isStandalone: () => device.isInstalled,
}));

const onRefresh = vi.fn();
const mark = () => document.querySelector(".cf-pull");
const phase = () => mark()?.dataset.phase;

function open(props = {}) {
  const view = (next) => <TranslationProvider><PullToRefresh onRefresh={onRefresh} {...next} /></TranslationProvider>;
  const { rerender, ...result } = render(view(props));
  return { ...result, update: (next) => rerender(view(next)) };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const wait = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(device, { platform: "ios", isInstalled: true });
  localStorage.setItem("cleanflow-language", "en");
  onRefresh.mockReset();
  Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
});

describe("PullToRefresh", () => {
  it("reads the screen again when a page pulled far enough is let go", async () => {
    open();
    touchPage("touchstart", [{}]);
    stretchPage(pullDistance / 2);
    expect(phase()).toBe("pull");
    stretchPage(pullDistance);
    expect(phase()).toBe("ready");
    expect(onRefresh).not.toHaveBeenCalled();

    touchPage("touchend");
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(phase()).toBe("reading");
    expect(screen.getByRole("status").textContent).toBe("Refreshing…");
  });

  it.each([
    ["was short", [pullDistance - 1]],
    ["was pushed back before letting go", [pullDistance + 40, 10]],
  ])("does nothing when the pull %s", async (_case, distances) => {
    open();
    await pullPage(...distances);
    expect(onRefresh).not.toHaveBeenCalled();
    stretchPage(0);
    expect(phase()).toBe("rest");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("does not take the bounce of a fast scroll for a pull", () => {
    open();
    stretchPage(pullDistance + 20);
    expect(phase()).toBe("rest");
    stretchPage(0);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("waits for the last finger, and gives up when iOS takes the gesture", () => {
    open();
    touchPage("touchstart", [{}, {}]);
    stretchPage(pullDistance);
    touchPage("touchend", [{}]);
    expect(onRefresh).not.toHaveBeenCalled();
    touchPage("touchcancel");
    expect(onRefresh).not.toHaveBeenCalled();
    stretchPage(0);
    expect(phase()).toBe("rest");
  });

  it("goes on turning until the reading ends, and once at least", async () => {
    const reading = deferred();
    onRefresh.mockReturnValue(reading.promise);
    open();
    await pullPage(pullDistance);
    stretchPage(0);
    await wait(shortestReadingMs * 3);
    expect(phase()).toBe("reading");
    await act(async () => reading.resolve());
    expect(phase()).toBe("rest");

    onRefresh.mockReturnValue(undefined);
    await pullPage(pullDistance);
    stretchPage(0);
    await wait(shortestReadingMs - 1);
    expect(phase()).toBe("reading");
    await wait(1);
    expect(phase()).toBe("rest");
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });

  it("follows a screen that tells by itself that it is reading", async () => {
    const { update } = open({ isRefreshing: false });
    await pullPage(pullDistance);
    update({ isRefreshing: true });
    await wait(shortestReadingMs * 2);
    expect(phase()).toBe("reading");
    update({ isRefreshing: false });
    expect(phase()).toBe("rest");
  });

  it("shows nothing for a reading that nobody pulled for", () => {
    open({ isRefreshing: true });
    expect(phase()).toBe("rest");
  });

  it("does not read twice at the same time, and recovers when a reading fails", async () => {
    const reading = deferred();
    onRefresh.mockReturnValue(reading.promise);
    open();
    await pullPage(pullDistance);
    await pullPage(pullDistance);
    expect(onRefresh).toHaveBeenCalledOnce();
    await act(async () => reading.reject(new Error("offline")));
    await wait(shortestReadingMs);
    stretchPage(0);
    expect(phase()).toBe("rest");
    onRefresh.mockReturnValue(undefined);
    await pullPage(pullDistance);
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["Safari, which has its own", { isInstalled: false }],
    ["an Android phone, which has its own", { platform: "android" }],
    ["a computer", { platform: "mac" }],
  ])("stays out of %s", async (_case, other) => {
    Object.assign(device, other);
    open();
    await pullPage(pullDistance);
    expect(mark()).toBeNull();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("stops listening when its screen closes", async () => {
    const { unmount } = open();
    unmount();
    await pullPage(pullDistance);
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
