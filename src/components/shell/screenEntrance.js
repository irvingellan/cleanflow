import { prefersReducedMotion } from "./pageScroll.js";

const ease = "cubic-bezier(0.22, 1, 0.36, 1)"; // --cf-ease
const entrances = {
  forward: { from: "translateX(24px)", duration: 220 },
  back: { from: "translateX(-24px)", duration: 220 },
  beside: { from: "translateY(6px)", duration: 160 },
};

/**
 * A screen arrives from the side it is on: deeper ones ("forward") from the
 * right, "back" from the left, and one at the same depth ("beside") in place.
 * It is already partly visible at the start: the old screen is gone by then, so
 * starting from nothing would blink on every tap.
 */
export function playEntrance(element, move) {
  if (typeof element?.animate !== "function" || prefersReducedMotion()) return;
  const { from, duration } = entrances[move];
  element.animate(
    [{ opacity: 0.4, transform: from }, { opacity: 1, transform: "none" }],
    { duration, easing: ease },
  );
}
