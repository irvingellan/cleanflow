import { prefersReducedMotion } from "./shell/pageScroll.js";
import { cropOver, fitPhoto, largestScale, settleView, softScale, softView, tapScale, wholePhoto, zoomAt } from "./photoZoom.js";

const ease = "cubic-bezier(0.22, 1, 0.36, 1)"; // --cf-ease
export const photoGap = 24; // between two photos while one takes the place of the other
const startsAt = 8; // px a finger moves before it is a movement, not a tap
const secondTapWithin = 300; // ms
const flick = 0.35; // px per ms: a quick movement counts even when it is short
const closesAt = 110; // px pulled down

const between = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function draw(element, transform, glideMs = 0) {
  if (!element) return;
  element.style.transition = glideMs && !prefersReducedMotion() ? `transform ${glideMs}ms ${ease}` : "none";
  element.style.transform = transform;
}

/** Where a gliding element is right now, so that a finger can take it from there. */
function drawnAt(element) {
  if (typeof DOMMatrixReadOnly !== "function") return null;
  const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
  return { scale: matrix.a, x: matrix.e, y: matrix.f };
}

const transformOf = ({ scale, x, y }) => (scale === 1 && !x && !y ? "none" : `translate3d(${x}px, ${y}px, 0) scale(${scale})`);

/**
 * The fingers, the mouse and the trackpad over the open photo: enlarge it and move it, go to the
 * next one, pull it down to close. It draws straight on the elements, without React, so that each
 * movement costs one style change on an old laptop too.
 *
 * `photo()` is the element of the photo on the screen; it changes with every step.
 */
export function followPhoto({ stage, track, photo, canStep, onStep, onPull, onClose, onEnlarge }) {
  const fingers = new Map();
  let box = stage.getBoundingClientRect();
  let view = wholePhoto;
  let drag = null;
  let pinch = null;
  let trackpad = null;
  let lastTap = null;

  const photoSize = () => {
    const image = photo()?.querySelector("img");
    return { width: image?.naturalWidth, height: image?.naturalHeight };
  };
  const fitted = () => fitPhoto(photoSize(), box);
  const point = (event) => ({ x: event.clientX - box.left - box.width / 2, y: event.clientY - box.top - box.height / 2 });

  function show(next, glideMs) {
    view = next;
    draw(photo(), transformOf(view), glideMs);
    onEnlarge(view.scale > 1);
  }

  function enlargeTo(scale, at, glideMs) {
    show(settleView(zoomAt(view, scale, at), fitted(), box), glideMs);
  }

  function toggle(at = { x: 0, y: 0 }) {
    box = stage.getBoundingClientRect();
    if (view.scale > 1) show(wholePhoto, 260);
    else enlargeTo(tapScale, at, 260);
  }

  function isBeside(at) {
    const { width, height } = fitted();
    return Math.abs(at.x) > width / 2 || Math.abs(at.y) > height / 2;
  }

  function tap(at, { timeStamp, pointerType }) {
    const isSecond = lastTap && timeStamp - lastTap.time < secondTapWithin && distance(at, lastTap.at) < 30;
    lastTap = isSecond ? null : { at, time: timeStamp };
    if (pointerType !== "mouse") {
      if (isSecond) toggle(at);
    } else if (!isSecond) {
      if (view.scale === 1 && isBeside(at)) onClose();
      else toggle(at);
    }
  }

  function begin(at, event, kind = null) {
    drag = { kind, from: at, view, track: drawnAt(track)?.x || 0, last: at, trail: [{ at, time: event.timeStamp }] };
    if (drag.track) draw(track, `translate3d(${drag.track}px, 0, 0)`);
    else if (view.scale > 1) {
      drag.view = { ...view, ...drawnAt(photo()) };
      show(drag.view);
    }
  }

  function kindOf(dx, dy) {
    if (view.scale > 1) return "move";
    if (Math.abs(dx) > Math.abs(dy) || drag.track) return "step";
    return dy > 0 ? "pull" : "none";
  }

  function follow(at, event) {
    if (!drag.kind) {
      const { x, y } = drag.from;
      if (distance(at, drag.from) < startsAt) return;
      drag.kind = kindOf(at.x - x, at.y - y);
      drag.from = at; // The photo starts to move from where it is, without a jump.
      stage.setPointerCapture?.(event.pointerId);
    }
    const dx = at.x - drag.from.x;
    const dy = at.y - drag.from.y;
    drag.last = at;
    drag.trail = [...drag.trail.filter(({ time }) => event.timeStamp - time < 90), { at, time: event.timeStamp }];
    if (drag.kind === "move") {
      show(softView({ ...drag.view, x: drag.view.x + dx, y: drag.view.y + dy }, fitted(), box));
    } else if (drag.kind === "step") {
      draw(track, `translate3d(${drag.track + (canStep() ? dx : dx / 3)}px, 0, 0)`);
    } else if (drag.kind === "pull") {
      const pulled = Math.min(1, Math.max(0, dy) / box.height);
      draw(photo(), `translate3d(${dx}px, ${dy > 0 ? dy : dy / 3}px, 0) scale(${1 - pulled * 0.4})`);
      onPull(pulled);
    }
  }

  function speed() {
    const [first] = drag.trail;
    const last = drag.trail.at(-1);
    const time = Math.max(1, last.time - first.time);
    return { x: (last.at.x - first.at.x) / time, y: (last.at.y - first.at.y) / time };
  }

  function letGo() {
    const dx = drag.last.x - drag.from.x;
    const dy = drag.last.y - drag.from.y;
    const { x: speedX, y: speedY } = speed();
    if (drag.kind === "move") {
      show(settleView({ ...view, x: view.x + speedX * 180, y: view.y + speedY * 180 }, fitted(), box), 380);
    } else if (drag.kind === "step") {
      const isFar = Math.abs(dx) > Math.min(90, box.width / 5);
      const isFlick = Math.abs(dx) > 16 && Math.abs(speedX) > flick && Math.sign(speedX) === Math.sign(dx);
      if (canStep() && (isFar || isFlick)) onStep(dx < 0 ? 1 : -1);
      else draw(track, "none", 220);
    } else if (drag.kind === "pull") {
      if (dy > closesAt || (dy > 24 && speedY > flick)) onClose();
      else putBack();
    }
  }

  function putBack() {
    draw(track, "none", 220);
    show(settleView(view, fitted(), box), 220);
    onPull(0);
  }

  function beginPinch() {
    const [a, b] = fingers.values();
    if (drag?.kind === "step" || drag?.track) draw(track, "none", 160);
    if (drag?.kind === "pull") onPull(0);
    drag = null;
    lastTap = null;
    pinch = { view, distance: Math.max(1, distance(a, b)), middle: between(a, b) };
  }

  function followPinch() {
    const [a, b] = fingers.values();
    const middle = between(a, b);
    const next = zoomAt(pinch.view, softScale(pinch.view.scale * (distance(a, b) / pinch.distance)), pinch.middle);
    show({ ...next, x: next.x + middle.x - pinch.middle.x, y: next.y + middle.y - pinch.middle.y });
  }

  function onDown(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!fingers.size) box = stage.getBoundingClientRect();
    const at = point(event);
    fingers.set(event.pointerId, at);
    if (fingers.size === 1) begin(at, event);
    else if (fingers.size === 2) beginPinch();
  }

  function onMove(event) {
    if (!fingers.has(event.pointerId)) return;
    const at = point(event);
    fingers.set(event.pointerId, at);
    if (pinch) followPinch();
    else if (drag) follow(at, event);
  }

  function onEnd(event) {
    if (!fingers.delete(event.pointerId)) return;
    const wasCancelled = event.type === "pointercancel";
    if (pinch) {
      if (fingers.size > 1) return;
      pinch = null;
      show(settleView(view, fitted(), box), 220);
      // The finger that stays goes on moving an enlarged photo.
      if (fingers.size === 1 && view.scale > 1) begin([...fingers.values()][0], event, "move");
      return;
    }
    if (!drag) return;
    if (wasCancelled) putBack();
    else if (drag.kind) letGo();
    else {
      if (drag.track) draw(track, "none", 220);
      if (!event.target.closest?.("button")) tap(point(event), event);
    }
    drag = null;
  }

  function onWheel(event) {
    event.preventDefault();
    if (!event.ctrlKey && view.scale === 1) return;
    box = stage.getBoundingClientRect();
    // Browsers report a pinch on a trackpad as a wheel with Ctrl.
    const step = Math.max(-25, Math.min(25, event.deltaY));
    if (event.ctrlKey) enlargeTo(Math.min(largestScale, view.scale * Math.exp(-step / 100)), point(event));
    else show(settleView({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY }, fitted(), box));
  }

  // Safari on a Mac reports it as a gesture. On an iPhone the fingers above already answer.
  function onGestureStart(event) {
    event.preventDefault();
    if (fingers.size) return;
    box = stage.getBoundingClientRect();
    trackpad = view;
  }
  function onGestureChange(event) {
    event.preventDefault();
    if (trackpad) show(zoomAt(trackpad, softScale(trackpad.scale * event.scale), point(event)));
  }
  function onGestureEnd() {
    if (trackpad) show(settleView(view, fitted(), box), 220);
    trackpad = null;
  }

  function onResize() {
    box = stage.getBoundingClientRect();
    show(settleView(view, fitted(), box));
  }

  const listeners = {
    pointerdown: onDown, pointermove: onMove, pointerup: onEnd, pointercancel: onEnd,
    wheel: onWheel, gesturestart: onGestureStart, gesturechange: onGestureChange, gestureend: onGestureEnd,
  };
  Object.entries(listeners).forEach(([name, listener]) => stage.addEventListener(name, listener, { passive: false }));
  window.addEventListener("resize", onResize);

  /** The photo and its cut preview, as the two ends of the same movement. */
  function flight(preview) {
    const small = cropOver(preview.getBoundingClientRect(), fitted(), box);
    const { width, height } = fitted();
    const corner = parseFloat(getComputedStyle(preview.closest("button") || preview).borderTopLeftRadius) || 0;
    return {
      small: { transform: transformOf(small), clipPath: `inset(${small.cut.y}px ${small.cut.x}px round ${corner / small.scale}px)` },
      large: { transform: "none", clipPath: `inset(${(box.height - height) / 2}px ${(box.width - width) / 2}px round 0px)` },
    };
  }

  return {
    toggle: () => toggle(),

    /** The next photo is already in its place: the track comes from where the finger left it. */
    arrive(step, left) {
      const width = box.width + photoGap;
      const from = Math.max(-width, Math.min(width, (drawnAt(track)?.x || 0) + step * width));
      if (view.scale > 1) draw(left, "none", 220);
      view = wholePhoto;
      onEnlarge(false);
      draw(track, `translate3d(${from}px, 0, 0)`);
      track.getBoundingClientRect(); // The browser draws the start before the glide begins.
      draw(track, "none", 260);
    },

    /** From its preview to the whole photo. */
    open(preview) {
      const target = photo();
      if (!preview || prefersReducedMotion() || typeof target?.animate !== "function") return;
      const { small, large } = flight(preview);
      target.animate([small, large], { duration: 260, easing: ease });
    },

    /** Back to its preview, from wherever the fingers left it: a promise, or null without movement. */
    leave(preview, backdrop) {
      const target = photo();
      if (prefersReducedMotion() || typeof target?.animate !== "function") return null;
      const shown = Number(getComputedStyle(backdrop).opacity);
      const fade = backdrop.animate([{ opacity: shown }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" });
      if (!preview) {
        target.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: "ease-out", fill: "forwards" });
        return fade.finished;
      }
      const { small, large } = flight(preview);
      const from = { transform: getComputedStyle(target).transform, clipPath: large.clipPath };
      return target.animate([from, small], { duration: 230, easing: ease, fill: "forwards" }).finished;
    },

    stop() {
      Object.entries(listeners).forEach(([name, listener]) => stage.removeEventListener(name, listener));
      window.removeEventListener("resize", onResize);
    },
  };
}
