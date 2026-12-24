import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DayHeading } from "./DayHeading.jsx";

let observer;

beforeEach(() => {
  observer = undefined;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback, options) { observer = { callback, options, disconnect: vi.fn() }; }
    observe(element) { observer.element = element; }
    disconnect() { observer.disconnect(); }
  });
});
afterEach(() => vi.unstubAllGlobals());

const report = (top, intersectionRatio, areaTop = 1) => observer.callback([{
  intersectionRatio, boundingClientRect: { top }, rootBounds: areaTop === null ? null : { top: areaTop },
}]);

it("reads as one sentence and can be named by its rows without the count", () => {
  render(<DayHeading id="day" title="Today" detail="Wednesday, December 23" note="4 days ago" count="4 services" />);
  expect(screen.getByRole("heading", { level: 3 })).toHaveAccessibleName("Today Wednesday, December 23 4 days ago 4 services");
  expect(document.getElementById("day")).toHaveTextContent(/^Today Wednesday, December 23$/);
});

it("paints its own ground only while it is held at the top", () => {
  render(<DayHeading id="day" title="Today" />);
  const heading = screen.getByRole("heading");

  report(300, 1);
  expect(heading).not.toHaveAttribute("data-stuck");
  report(0, 0.97);
  expect(heading).toHaveAttribute("data-stuck");
  report(890, 0.4);
  expect(heading).not.toHaveAttribute("data-stuck");
  report(0, 0.97, null);
  expect(heading).toHaveAttribute("data-stuck");
});

it("also hears about a title that jumps from outside the screen straight to the top", () => {
  render(<DayHeading id="day" title="Today" />);
  // With 1 alone the browser never reports a change from hidden to almost whole.
  expect(observer.options.threshold).toEqual([0, 1]);
});

it("follows the list that scrolls by itself, and stops when it leaves", () => {
  const { unmount } = render(<div data-scroll-pane="" data-testid="pane"><DayHeading id="day" title="Today" /></div>);
  expect(observer.options.root).toBe(screen.getByTestId("pane"));
  unmount();
  expect(observer.disconnect).toHaveBeenCalled();
});

it("can also be a plain title inside a short block, one level down", () => {
  render(<DayHeading title="Today" detail="Wednesday, December 23" count={2} level="h4" isHeld={false} />);
  expect(screen.getByRole("heading", { level: 4, name: "Today Wednesday, December 23 2" })).toHaveClass("cf-day-heading--still");
  expect(observer).toBeUndefined();
});
