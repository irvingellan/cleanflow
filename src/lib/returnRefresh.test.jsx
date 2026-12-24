import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { returnRefreshMs, useReturnRefresh } from "./returnRefresh.js";

let visibility;
beforeEach(() => {
  vi.useFakeTimers();
  visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The app goes to the background for `ms` and comes back, as a phone or a tab does. */
function leaveFor(ms) {
  act(() => {
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(ms);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pageshow"));
    window.dispatchEvent(new Event("focus"));
  });
}

describe("coming back to the app", () => {
  it("reads the open screen again, once per return", () => {
    const refresh = vi.fn();
    renderHook(() => useReturnRefresh(refresh));
    leaveFor(returnRefreshMs);
    expect(refresh).toHaveBeenCalledTimes(1);
    leaveFor(8 * 60 * 60_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("keeps what was just read after a short absence", () => {
    const refresh = vi.fn();
    renderHook(() => useReturnRefresh(refresh));
    leaveFor(returnRefreshMs - 1000);
    expect(refresh).not.toHaveBeenCalled();
    leaveFor(1000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("reads again when the person returns to a window that never left the screen", () => {
    const refresh = vi.fn();
    renderHook(() => useReturnRefresh(refresh));
    act(() => { vi.advanceTimersByTime(returnRefreshMs); });
    expect(refresh).not.toHaveBeenCalled();
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("waits for a connection", () => {
    const refresh = vi.fn();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderHook(() => useReturnRefresh(refresh));
    leaveFor(returnRefreshMs);
    expect(refresh).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("belongs to the open screen, which was read when it opened", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, unmount } = renderHook(({ refresh, isOpen }) => useReturnRefresh(refresh, isOpen), {
      initialProps: { refresh: first, isOpen: false },
    });
    leaveFor(returnRefreshMs);
    expect(first).not.toHaveBeenCalled();
    rerender({ refresh: second, isOpen: true });
    leaveFor(1000);
    expect(second).not.toHaveBeenCalled();
    leaveFor(returnRefreshMs);
    expect(second).toHaveBeenCalledTimes(1);
    unmount();
    leaveFor(returnRefreshMs);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
