import { act } from "@testing-library/react";
import { vi } from "vitest";

/**
 * The person comes back to the app after `ms` away. Needs a fake `Date`
 * (`vi.useFakeTimers({ toFake: ["Date"] })`), so reads still answer on their own.
 */
export async function returnToAppAfter(ms) {
  await act(async () => {
    vi.setSystemTime(Date.now() + ms);
    window.dispatchEvent(new Event("focus"));
  });
}
