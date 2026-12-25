import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepAboveKeyboard } from "./bringIntoView.js";

let viewport;
let field;

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { height: 812 });
  vi.stubGlobal("visualViewport", viewport);
  field = document.body.appendChild(document.createElement("input"));
  field.scrollIntoView = vi.fn();
});
afterEach(() => { field.remove(); vi.unstubAllGlobals(); });

function resizeTo(height) {
  viewport.height = height;
  viewport.dispatchEvent(new Event("resize"));
}

describe("a field and the phone's keyboard", () => {
  it("moves the field to the middle as soon as the keyboard is up, and only once", () => {
    keepAboveKeyboard({ currentTarget: field });
    expect(field.scrollIntoView).not.toHaveBeenCalled();
    resizeTo(399);
    expect(field.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "center", behavior: "smooth" });
    resizeTo(380);
    expect(field.scrollIntoView).toHaveBeenCalledOnce();
  });

  it("jumps instead of gliding for who asked for less motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    keepAboveKeyboard({ currentTarget: field });
    resizeTo(399);
    expect(field.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "center", behavior: "auto" });
  });

  it("stays still when only the browser's bars change, and after the person left the field", () => {
    keepAboveKeyboard({ currentTarget: field });
    resizeTo(760);
    expect(field.scrollIntoView).not.toHaveBeenCalled();
    field.dispatchEvent(new Event("blur"));
    resizeTo(399);
    expect(field.scrollIntoView).not.toHaveBeenCalled();
  });

  it("does nothing in a browser that cannot tell", () => {
    vi.stubGlobal("visualViewport", undefined);
    expect(() => keepAboveKeyboard({ currentTarget: field })).not.toThrow();
  });
});
