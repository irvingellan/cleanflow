import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { trackHistorySteps } from "../test/historySteps.js";
import { PhotoLightbox } from "./PhotoLightbox.jsx";
import { useBackGesture } from "./shell/screenNavigation.js";

const translate = (key, values) => (key === "photoViewer.counter" ? `Photo ${values.index} of ${values.count}` : key);
const sources = ["blob:one", "blob:two", "blob:three"];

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
    const image = container.querySelector(".photo-lightbox__image");
    if (image) { observer.disconnect(); image.dispatchEvent(new Event("load")); }
  });
  observer.observe(container, { childList: true, subtree: true });
  setTimeout(() => reveal(), 0);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(container.querySelector(".photo-lightbox__image")).toHaveClass("is-loaded");
  expect(container.querySelector(".photo-lightbox__spinner")).toBeNull();
  await act(async () => root.unmount());
  container.remove();
});
