import { prefersReducedMotion } from "./shell/pageScroll.js";

/** The `ref` of a question that opens below its button: on a phone it would open behind the tab bar. */
export function bringIntoView(node) {
  node?.scrollIntoView?.({ block: "nearest" });
}

/**
 * The `onFocus` of a text field. iOS opens its keyboard with a bar that can cover the field, and
 * moves the page only at the first letter; this moves it as soon as the keyboard is up.
 */
export function keepAboveKeyboard({ currentTarget: field }) {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const height = viewport.height;

  function stop() {
    viewport.removeEventListener("resize", onResize);
    field.removeEventListener("blur", stop);
  }

  function onResize() {
    if (viewport.height > height - 120) return; // the browser's own bars, not a keyboard
    stop();
    field.scrollIntoView?.({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }

  viewport.addEventListener("resize", onResize);
  field.addEventListener("blur", stop);
}
