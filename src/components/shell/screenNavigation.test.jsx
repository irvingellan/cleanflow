import { act, fireEvent, render as renderPlain, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { trackHistorySteps } from "../../test/historySteps.js";
import { BackButton } from "../UiPrimitives.jsx";
import { useBackGesture, useCloseOnBack } from "./screenNavigation.js";

let history;

beforeEach(() => {
  vi.useFakeTimers();
  history = trackHistorySteps();
});
afterEach(() => {
  history.restore();
  vi.useRealTimers();
});

function App({ start = ["home"] }) {
  const [path, setPath] = useState(start);
  const [isPhotoOpen, setPhotoOpen] = useState(false);
  const current = path.at(-1);
  useBackGesture(current === "home" ? null : () => setPath(["home"]), path.length - 1);
  return (
    <main>
      <h1>{current}</h1>
      <button type="button" onClick={() => setPath([...path, "list"])}>open list</button>
      <button type="button" onClick={() => setPath([...path, "record"])}>open record</button>
      <button type="button" onClick={() => setPath(["home"])}>go home</button>
      <button type="button" onClick={() => setPhotoOpen(true)}>open photo</button>
      {current === "record" && <BackButton onClick={() => setPath(path.slice(0, -1))} />}
      <a href="#end">go to the end</a>
      <section id="end">the end</section>
      {isPhotoOpen && <Photo onClose={() => setPhotoOpen(false)} />}
    </main>
  );
}

function Photo({ onClose }) {
  useCloseOnBack(onClose);
  return <button type="button" onClick={onClose}>close photo</button>;
}

const render = (screenUnderTest) => renderPlain(screenUnderTest, { wrapper: TranslationProvider });
const press = (name) => fireEvent.click(screen.getByRole("button", { name }));
const shown = () => screen.getByRole("heading").textContent;
const steps = () => history.urls().length - 1;
/** Lets the browser answer `history.go()`. */
const settle = () => act(() => vi.runAllTimersAsync());

describe("the phone's back gesture", () => {
  it("leaves the app from Home, as before", () => {
    render(<App />);
    expect(steps()).toBe(0);
  });

  it("runs the screen's own Back instead of leaving the app", async () => {
    render(<App />);
    press("open list");
    press("open record");

    history.step(-1);
    expect(shown()).toBe("list");
    await settle();
    history.step(-1);
    expect(shown()).toBe("home");
  });

  it("goes Home from a menu screen that has no Back of its own", () => {
    render(<App />);
    press("open list");
    history.step(-1);
    expect(shown()).toBe("home");
  });

  it("closes an open photo before leaving the screen below it", async () => {
    render(<App />);
    press("open record");
    press("open photo");
    await settle();

    history.step(-1);
    expect(screen.queryByRole("button", { name: "close photo" })).not.toBeInTheDocument();
    expect(shown()).toBe("record");

    await settle();
    history.step(-1);
    expect(shown()).toBe("home");
  });

  it("stays ready when Back only asked something on the same screen", async () => {
    const ask = vi.fn();
    function Form() {
      useBackGesture(null, 1);
      return <BackButton onClick={ask} />;
    }
    render(<Form />);
    expect(steps()).toBe(1);

    history.step(-1);
    await settle();

    expect(ask).toHaveBeenCalledTimes(1);
    expect(history.position()).toBe(1);
  });

  it("stays on the screen when a link goes to another part of it", () => {
    render(<App start={["home", "record"]} />);
    const end = document.getElementById("end");
    end.scrollIntoView = vi.fn();

    history.follow(screen.getByRole("link", { name: "go to the end" }));
    expect(shown()).toBe("record");
    expect(end.scrollIntoView).toHaveBeenCalledOnce();
    expect(end).toHaveFocus();

    history.step(-1);
    expect(shown()).toBe("home");
  });

  it("stops listening when the app is closed", () => {
    const { unmount } = render(<App start={["home", "list"]} />);
    unmount();
    expect(() => history.step(-1)).not.toThrow();
  });
});

// While the finger moves, the phone slides in the picture it kept of the entry
// below. It is the right screen only if there is one entry per step back.
describe("one history entry per step back", () => {
  it("adds one for each screen that opens and for what opens over it", async () => {
    render(<App />);
    press("open list");
    expect(history.position()).toBe(1);
    press("open record");
    expect(history.position()).toBe(2);
    press("open photo");
    await settle();
    expect(history.position()).toBe(3);
  });

  it("steps down with the Back on the screen, a closed photo and the menu", async () => {
    render(<App />);
    press("open list");
    press("open record");
    press("open photo");
    await settle();

    press("close photo");
    await settle();
    expect(history.position()).toBe(2);

    press(/back/i);
    await settle();
    expect(shown()).toBe("list");
    expect(history.position()).toBe(1);

    press("open record");
    press("go home");
    await settle();
    expect(shown()).toBe("home");
    expect(history.position()).toBe(0);
  });

  it("keeps a record opened while the history was still stepping down", async () => {
    render(<App />);
    press("open list");
    press("open record");

    press(/back/i);
    press("open record");
    expect(shown()).toBe("record");
    await settle();

    expect(shown()).toBe("record");
    expect(history.position()).toBe(2);
  });

  it("stays on the open screen when the person goes forward in the browser", async () => {
    render(<App />);
    press("open list");
    history.step(-1);
    await settle();
    expect(shown()).toBe("home");

    history.step(1);
    await settle();

    expect(shown()).toBe("home");
    expect(history.position()).toBe(0);
  });

  it("leaves the entries of an earlier visit alone after a reload", async () => {
    const { unmount } = render(<App />);
    press("open list");
    press("open record");
    unmount();

    render(<App />);
    expect(shown()).toBe("home");
    expect(history.position()).toBe(2);
    press("open list");
    expect(history.position()).toBe(3);
    history.step(-1);
    await settle();
    expect(shown()).toBe("home");

    // Nothing is open to go back to: one gesture passes all of them.
    history.step(-1);
    await settle();
    expect(shown()).toBe("home");
    expect(history.position()).toBe(0);
  });
});
