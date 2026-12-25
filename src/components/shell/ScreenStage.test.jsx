import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { trackHistorySteps } from "../../test/historySteps.js";
import { BackButton } from "../UiPrimitives.jsx";
import { ScreenStage } from "./ScreenStage.jsx";
import { markNavigation, useBackGesture } from "./screenNavigation.js";

// jsdom has no layout: the page height is a number the test controls, and
// scrollTo clamps to it the way a browser does.
let pageHeight;
let resizeCallbacks;
let animations;
const original = {};

beforeEach(() => {
  pageHeight = 5000;
  resizeCallbacks = [];
  animations = [];
  original.scrollTo = window.scrollTo;
  original.scrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
  original.matchMedia = window.matchMedia;
  let scrollY = 0;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
  window.scrollTo = vi.fn(({ top }) => { scrollY = Math.min(top, pageHeight); });
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { this.callback = callback; resizeCallbacks.push(callback); }
    observe() {}
    disconnect() { resizeCallbacks = resizeCallbacks.filter((entry) => entry !== this.callback); }
  });
  Element.prototype.animate = function animate(keyframes, options) {
    animations.push({ element: this, keyframes, options });
    return { cancel: () => {} };
  };
});

afterEach(() => {
  window.scrollTo = original.scrollTo;
  if (original.scrollY) Object.defineProperty(window, "scrollY", original.scrollY);
  else delete window.scrollY;
  window.matchMedia = original.matchMedia;
  delete Element.prototype.animate;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const list = { screen: "property-list", level: 0 };
const detail = { screen: "property-detail", record: "1", level: 1 };
const form = { screen: "property-edit", record: "1", level: 2 };

function renderStage(first = list) {
  const view = render(<ScreenStage {...first}><p>{first.screen}</p></ScreenStage>);
  return { go: (next, children) => view.rerender(<ScreenStage {...next}>{children || <p>{next.screen}</p>}</ScreenStage>) };
}

/** "Back" and the menu say what they are; every other move is told by its depth. */
function goMarked(kind, move) {
  act(() => { markNavigation(kind); move(); });
}

const startOf = (animation) => animation.keyframes[0].transform || "";

describe("ScreenStage keeps the place in lists", () => {
  it("opens a detail at the top and Back returns to the same place in the list", () => {
    const { go } = renderStage();
    window.scrollTo({ top: 500 });

    go(detail);
    expect(window.scrollY).toBe(0);

    goMarked("back", () => go(list));
    expect(window.scrollY).toBe(500);
  });

  it("starts at the top when the list is opened from the menu", () => {
    const { go } = renderStage();
    window.scrollTo({ top: 500 });
    go(detail);

    goMarked("menu", () => go(list));

    expect(window.scrollY).toBe(0);
  });

  it("starts at the top when a detail jumps to a list, because the list may be another one", () => {
    const { go } = renderStage();
    window.scrollTo({ top: 500 });
    go(detail);

    go(list);

    expect(window.scrollY).toBe(0);
  });

  it("returns to the same place after a form is cancelled or saved", () => {
    const { go } = renderStage(detail);
    window.scrollTo({ top: 320 });
    go(form);
    expect(window.scrollY).toBe(0);

    go(detail);

    expect(window.scrollY).toBe(320);
  });

  it("starts another record of the same kind at the top", () => {
    const { go } = renderStage(detail);
    window.scrollTo({ top: 700 });
    go({ ...detail, record: "2" });
    expect(window.scrollY).toBe(0);
  });

  it("does not move a screen that only updates its content", () => {
    const { go } = renderStage();
    window.scrollTo({ top: 500 });
    window.scrollTo.mockClear();

    go(list, <p>new content</p>);

    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(animations).toHaveLength(0);
  });

  it("reaches the place once a list that is still loading grows tall enough", () => {
    const { go } = renderStage();
    window.scrollTo({ top: 900 });
    go(detail);
    pageHeight = 200;
    goMarked("back", () => go(list));
    expect(window.scrollY).toBe(200);

    pageHeight = 5000;
    act(() => resizeCallbacks.forEach((callback) => callback()));

    expect(window.scrollY).toBe(900);
    expect(resizeCallbacks).toHaveLength(0);
  });

  it("stops looking for the place as soon as the person touches the page", () => {
    const { go } = renderStage();
    window.scrollTo({ top: 900 });
    go(detail);
    pageHeight = 200;
    goMarked("back", () => go(list));

    fireEvent.touchStart(window);
    pageHeight = 5000;
    act(() => resizeCallbacks.forEach((callback) => callback()));

    expect(window.scrollY).toBe(200);
  });
});

// Safari slides in a picture of the entry below while the finger moves, but only
// when the browser itself keeps the scroll positions. So it does, and the app
// has to agree with it.
describe("ScreenStage and the places the browser keeps", () => {
  const home = { screen: "dashboard", level: 0, home: "dashboard" };
  const properties = { ...list, home: "dashboard" };
  const property = { ...detail, home: "dashboard" };
  const cleaners = { screen: "cleaner-list", level: 0, home: "dashboard" };
  let history;

  beforeEach(() => {
    vi.useFakeTimers();
    history = trackHistorySteps();
  });
  afterEach(() => history.restore());

  function App({ at, onBack }) {
    useBackGesture(onBack);
    return <ScreenStage {...at}><p>{at.screen}</p></ScreenStage>;
  }
  function openApp() {
    let at = home;
    const app = () => <App at={at} onBack={() => go(properties)} />;
    const view = render(app());
    function go(next) {
      at = next;
      view.rerender(app());
    }
    return { go };
  }
  const settle = () => act(() => vi.runAllTimersAsync());

  it("leaves a list while it is still where the person saw it", () => {
    const { go } = openApp();
    window.scrollTo({ top: 120 });
    go(properties);
    window.scrollTo({ top: 500 });
    go(property);

    expect(history.leftAt()).toEqual([120, 500, undefined]);
    expect(window.scrollY).toBe(0);
  });

  it("the phone's back gesture finds the list at the same place", async () => {
    const { go } = openApp();
    go(properties);
    window.scrollTo({ top: 500 });
    go(property);

    history.step(-1);
    await settle();

    expect(screen.getByText("property-list")).toBeInTheDocument();
    expect(window.scrollY).toBe(500);
  });

  it("a menu screen stays at the top, although its entry was left further down", async () => {
    const { go } = openApp();
    go(properties);
    window.scrollTo({ top: 500 });
    go(property);

    goMarked("menu", () => go(cleaners));
    await settle();

    expect(history.position()).toBe(1);
    expect(window.scrollY).toBe(0);
  });

  it("the person can move the page right after a menu screen opens", async () => {
    const { go } = openApp();
    go(properties);
    window.scrollTo({ top: 500 });
    go(property);
    goMarked("menu", () => go(cleaners));
    await act(() => vi.advanceTimersByTimeAsync(5));

    fireEvent.touchStart(window);
    window.scrollTo({ top: 80 });
    fireEvent.scroll(window);
    await settle();

    expect(window.scrollY).toBe(80);
  });
});

describe("ScreenStage motion", () => {
  it("does not animate the first screen", () => {
    renderStage();
    expect(animations).toHaveLength(0);
  });

  it("brings a detail from the right and the list back from the left", () => {
    const { go } = renderStage();
    go(detail);
    goMarked("back", () => go(list));

    expect(animations).toHaveLength(2);
    expect(startOf(animations[0])).toMatch(/translateX\(\d+px\)/);
    expect(startOf(animations[1])).toMatch(/translateX\(-\d+px\)/);
    expect(animations.every(({ options }) => options.duration <= 220)).toBe(true);
  });

  it("never starts from an empty page, which would read as a blink", () => {
    const { go } = renderStage();
    go(detail);
    goMarked("back", () => go(list));
    goMarked("menu", () => go({ screen: "cleaner-list", level: 0 }));

    expect(animations).toHaveLength(3);
    expect(animations.every(({ keyframes }) => keyframes[0].opacity >= 0.3)).toBe(true);
  });

  it("does not slide sideways between menu screens or between records of the same kind", () => {
    const { go } = renderStage();
    goMarked("menu", () => go({ screen: "cleaner-list", level: 0 }));
    go(detail);
    go({ ...detail, record: "2" });

    expect(startOf(animations[0])).not.toMatch(/translateX/);
    expect(startOf(animations[2])).not.toMatch(/translateX/);
  });

  it("brings one record from another record from the right", () => {
    const { go } = renderStage({ screen: "client-detail", record: "9", level: 1 });
    go(detail);
    expect(startOf(animations[0])).toMatch(/translateX\(\d+px\)/);
  });

  it("moves only the open record when a list stays beside it", () => {
    const { go } = renderStage();
    go(detail, <div><aside>list</aside><div data-stage-focus="">record</div></div>);

    expect(animations).toHaveLength(1);
    expect(animations[0].element).toHaveTextContent(/^record$/);
  });

  it("does not animate for people who ask for less motion, and still keeps the place", () => {
    window.matchMedia = (query) => ({ matches: query.includes("prefers-reduced-motion") });
    const { go } = renderStage();
    window.scrollTo({ top: 500 });
    go(detail);
    goMarked("back", () => go(list));

    expect(animations).toHaveLength(0);
    expect(window.scrollY).toBe(500);
  });
});

describe("navigation marks", () => {
  it("a Back button marks its own move", () => {
    const { go } = renderStage();
    window.scrollTo({ top: 500 });
    const onBack = vi.fn(() => go(list));
    go(detail, <TranslationProvider><BackButton onClick={onBack} /></TranslationProvider>);

    fireEvent.click(screen.getByRole("button"));

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(window.scrollY).toBe(500);
  });

  it("a mark that changed no screen does not colour the next move", () => {
    vi.useFakeTimers();
    const { go } = renderStage();
    window.scrollTo({ top: 500 });
    go(detail);
    markNavigation("back");
    vi.runAllTimers();

    go(list);

    expect(window.scrollY).toBe(0);
  });
});
