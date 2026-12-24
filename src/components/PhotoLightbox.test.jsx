import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { trackHistorySteps } from "../test/historySteps.js";
import { PhotoLightbox } from "./PhotoLightbox.jsx";
import { useBackGesture } from "./shell/screenNavigation.js";

const translate = (key, values) => (key === "photoViewer.counter" ? `Photo ${values.index} of ${values.count}` : key);
const sources = ["blob:one", "blob:two", "blob:three"];
const currentPhoto = ".photo-lightbox__slide:not([aria-hidden])";

function viewer(props = {}) {
  return <PhotoLightbox count={sources.length} index={0} getSrc={(index) => sources[index]} onIndexChange={() => {}}
    onClose={() => {}} translate={translate} alt="Photo" {...props} />;
}

afterEach(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; });

it("shows the loading state until this photo loads, and again for the next one", () => {
  const { rerender } = render(viewer());
  expect(screen.getByRole("status")).toBeInTheDocument();
  fireEvent.load(screen.getByRole("img", { name: "Photo" }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Photo" })).toHaveClass("is-loaded");
  rerender(viewer({ index: 1 }));
  expect(screen.getByRole("status")).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Photo" })).not.toHaveClass("is-loaded");
});

it("says when a photo cannot load", () => {
  render(viewer());
  fireEvent.error(screen.getByRole("img", { name: "Photo" }));
  expect(screen.getByText("photoViewer.unavailable")).toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("closes with the phone's back gesture", () => {
  const history = trackHistorySteps();
  const onClose = vi.fn();
  function App() {
    useBackGesture();
    return viewer({ onClose });
  }
  render(<App />);
  history.step(-1);
  expect(onClose).toHaveBeenCalledTimes(1);
  history.restore();
});

// A cached photo (a preloaded neighbour, or one already shown) can fire "load" right after React
// inserts it and before React runs its effects. That load must still count.
it("keeps a photo that loads before React finishes the update", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  const container = document.body.appendChild(document.createElement("div"));
  let reveal;
  function Parent() {
    const [ready, setReady] = useState(false);
    useEffect(() => { reveal = () => setReady(true); }, []);
    return viewer({ getSrc: (index) => (ready ? sources[index] : null) });
  }
  const root = createRoot(container);
  root.render(<Parent />);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const observer = new MutationObserver(() => {
    const image = container.querySelector(`${currentPhoto} .photo-lightbox__image`);
    if (image) { observer.disconnect(); image.dispatchEvent(new Event("load")); }
  });
  observer.observe(container, { childList: true, subtree: true });
  setTimeout(() => reveal(), 0);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(container.querySelector(`${currentPhoto} .photo-lightbox__image`)).toHaveClass("is-loaded");
  expect(container.querySelector(`${currentPhoto} .photo-lightbox__spinner`)).toBeNull();
  await act(async () => root.unmount());
  container.remove();
});

describe("under the fingers", () => {
  const stageBox = { left: 0, top: 80, width: 390, height: 600, right: 390, bottom: 680, x: 0, y: 80 };
  const centre = { clientX: 195, clientY: 380 };

  function Viewer({ onClose = () => {}, onIndexChange = () => {}, ...props }) {
    const [index, setIndex] = useState(0);
    return viewer({ index, onClose, onIndexChange: (next) => { onIndexChange(next); setIndex(next); }, ...props });
  }

  function open(props) {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function box() {
      return this.classList.contains("photo-lightbox__stage") ? stageBox : { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    });
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(1600);
    vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(1200);
    render(<Viewer {...props} />);
    fireEvent.load(screen.getByRole("img", { name: "Photo" }));
    return document.querySelector(".photo-lightbox__stage");
  }

  const photo = () => screen.getByRole("img", { name: "Photo" }).parentElement.style.transform;
  const press = (stage, at, pointerId = 1, pointerType = "touch") => fireEvent.pointerDown(stage, { ...at, pointerId, pointerType, button: 0 });
  const go = (stage, at, pointerId = 1) => fireEvent.pointerMove(stage, { ...at, pointerId, pointerType: "touch" });
  const lift = (stage, at, pointerId = 1, pointerType = "touch") => fireEvent.pointerUp(stage, { ...at, pointerId, pointerType, button: 0 });
  const tap = (stage, at, pointerType) => { press(stage, at, 1, pointerType); lift(stage, at, 1, pointerType); };
  function drag(stage, from, to) {
    press(stage, from);
    for (const part of [0.2, 0.6, 1]) {
      go(stage, { clientX: from.clientX + (to.clientX - from.clientX) * part, clientY: from.clientY + (to.clientY - from.clientY) * part });
    }
    lift(stage, to);
  }

  afterEach(() => vi.restoreAllMocks());

  it("enlarges where two quick taps land, and shows the whole photo again with two more", () => {
    const stage = open();
    const corner = { clientX: 295, clientY: 380 };
    tap(stage, corner);
    expect(photo()).not.toContain("scale(2.5)");
    tap(stage, corner);
    // 100 px right of the centre: the photo moves left so that this point stays under the finger.
    expect(photo()).toBe("translate3d(-150px, 0px, 0) scale(2.5)");
    tap(stage, centre);
    tap(stage, centre);
    expect(photo()).toBe("none");
  });

  it("enlarges with one click of a mouse, and a double click does not undo it", () => {
    const stage = open();
    tap(stage, centre, "mouse");
    expect(photo()).toContain("scale(2.5)");
    tap(stage, centre, "mouse");
    expect(photo()).toContain("scale(2.5)");
  });

  it("enlarges with two fingers, without changing or closing the photo", () => {
    const onIndexChange = vi.fn();
    const onClose = vi.fn();
    const stage = open({ onClose, onIndexChange });
    press(stage, { clientX: 145, clientY: 380 }, 1);
    press(stage, { clientX: 245, clientY: 380 }, 2);
    go(stage, { clientX: 95, clientY: 380 }, 1);
    go(stage, { clientX: 295, clientY: 380 }, 2);
    lift(stage, { clientX: 95, clientY: 380 }, 1);
    lift(stage, { clientX: 295, clientY: 380 }, 2);
    expect(photo()).toBe("translate3d(0px, 0px, 0) scale(2)");
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("goes to the next photo with a swipe, and stays with a short one", () => {
    const onIndexChange = vi.fn();
    const stage = open({ onIndexChange });
    press(stage, centre);
    go(stage, { clientX: 180, clientY: 380 });
    go(stage, { clientX: 160, clientY: 380 });
    expect(document.querySelector(".photo-lightbox__track").style.transform).toBe("translate3d(-20px, 0, 0)");
    fireEvent.pointerCancel(stage, { pointerId: 1, pointerType: "touch" });
    expect(onIndexChange).not.toHaveBeenCalled();
    drag(stage, { clientX: 300, clientY: 380 }, { clientX: 100, clientY: 390 });
    expect(onIndexChange).toHaveBeenCalledWith(1);
    expect(screen.getByRole("dialog", { name: "Photo 2 of 3" })).toBeInTheDocument();
    drag(stage, { clientX: 100, clientY: 380 }, { clientX: 300, clientY: 390 });
    expect(onIndexChange).toHaveBeenLastCalledWith(0);
  });

  it("moves an enlarged photo instead of changing it, up to its edge", () => {
    const onIndexChange = vi.fn();
    const stage = open({ onIndexChange });
    tap(stage, centre, "mouse");
    drag(stage, { clientX: 300, clientY: 380 }, { clientX: -900, clientY: 380 });
    expect(onIndexChange).not.toHaveBeenCalled();
    // 390 px wide at 2.5x: 292.5 px to each side.
    expect(photo()).toBe("translate3d(-292.5px, 0px, 0) scale(2.5)");
  });

  it("closes when it is pulled down, and returns from a short pull", () => {
    const onClose = vi.fn();
    const stage = open({ onClose });
    press(stage, centre);
    go(stage, { clientX: 195, clientY: 400 });
    go(stage, { clientX: 195, clientY: 430 });
    fireEvent.pointerCancel(stage, { pointerId: 1, pointerType: "touch" });
    expect(onClose).not.toHaveBeenCalled();
    expect(photo()).toBe("none");
    drag(stage, centre, { clientX: 205, clientY: 600 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("has a button that enlarges, and the next photo opens whole", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "photoViewer.enlarge" }));
    expect(photo()).toContain("scale(2.5)");
    fireEvent.click(screen.getByRole("button", { name: "photoViewer.showWhole" }));
    expect(photo()).toBe("none");
    fireEvent.click(screen.getByRole("button", { name: "photoViewer.enlarge" }));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByRole("dialog", { name: "Photo 2 of 3" })).toBeInTheDocument();
    expect(photo()).not.toContain("scale");
    expect(screen.getByRole("button", { name: "photoViewer.enlarge" })).toBeInTheDocument();
  });

  it("closes with a click beside the photo", () => {
    const onClose = vi.fn();
    const stage = open({ onClose });
    tap(stage, { clientX: 195, clientY: 640 }, "touch");
    expect(onClose).not.toHaveBeenCalled();
    tap(stage, { clientX: 195, clientY: 100 }, "mouse");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("focus", () => {
  function openFrom(hasFocus) {
    const preview = document.body.appendChild(document.createElement("button"));
    const picture = preview.appendChild(document.createElement("img"));
    if (hasFocus) preview.focus();
    return { preview, ...render(viewer({ getOrigin: () => picture })) };
  }

  it("goes to the photo and returns to the preview it was opened from", () => {
    const { preview, unmount } = openFrom(true);
    expect(screen.getByRole("dialog")).toHaveFocus();
    unmount();
    expect(preview).toHaveFocus();
    preview.remove();
  });

  // Safari does not focus a tapped button, and would draw a ring around it on the way back.
  it("leaves no ring on a preview that was only tapped", () => {
    const { preview, unmount } = openFrom(false);
    unmount();
    expect(document.body).toHaveFocus();
    preview.remove();
  });
});
