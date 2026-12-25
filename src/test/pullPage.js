import { act } from "@testing-library/react";

function stretch(distance) {
  Object.defineProperty(window, "scrollY", { configurable: true, value: -distance });
  window.dispatchEvent(new Event("scroll"));
}

function touch(type, touches = []) {
  window.dispatchEvent(Object.assign(new Event(type), { touches }));
}

/** An iPhone stretches a page below its top: `scrollY` is negative meanwhile. */
export function stretchPage(distance) {
  act(() => stretch(distance));
}

export function touchPage(type, touches) {
  act(() => touch(type, touches));
}

/** The whole gesture: a finger goes down, takes the page to each distance and leaves. */
export async function pullPage(...distances) {
  await act(async () => {
    touch("touchstart", [{}]);
    distances.forEach(stretch);
    touch("touchend");
  });
}
