import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetCurrentOrganizationId, setCurrentOrganizationId } from "../../services/organization/currentOrganization.js";

const reads = vi.hoisted(() => ({ jobs: vi.fn() }));
vi.mock("./payoutService.js", () => ({
  getUnpaidCompletedJobs: reads.jobs, getRecentPayouts: async () => [], recordPayout: vi.fn(),
}));
vi.mock("../cleaners/cleanerService.js", () => ({ getAllCleaners: async () => [] }));
vi.mock("./payoutProofService.js", () => ({ getPayoutProofUrl: vi.fn(), uploadPayoutProof: vi.fn() }));
vi.mock("./payoutGrouping.js", () => ({ groupUnpaidJobsByCleaner: (jobs) => jobs }));
vi.mock("./payoutShares.js", () => ({ missingAgreementReview: () => false, payoutNeedsHoursReview: () => false }));

import { uploadPayoutProof } from "./payoutProofService.js";
import { usePayoutsController } from "./usePayoutsController.js";

function answer() {
  let resolve, reject;
  reads.jobs.mockReturnValueOnce(new Promise((yes, no) => { resolve = yes; reject = no; }));
  return { resolve: (jobs) => act(async () => resolve(jobs)), reject: () => act(async () => reject(new Error("offline"))) };
}
const open = () => renderHook((props) => usePayoutsController(props), { initialProps: { view: "payout-list" } });
const directory = (hook) => hook.result.current.directory;

beforeEach(() => reads.jobs.mockReset());

describe("usePayoutsController directory", () => {
  it("keeps the list on screen when the manager asks to read it again, and when that fails", async () => {
    const first = answer();
    const hook = open();
    expect(directory(hook)).toMatchObject({ isLoading: true, isRefreshing: false, hasLoaded: false });
    await first.resolve(["one"]);
    expect(directory(hook)).toMatchObject({ payoutGroups: ["one"], isLoading: false, isRefreshing: false, hasLoaded: true });

    const again = answer();
    act(() => { directory(hook).refresh(); });
    expect(directory(hook)).toMatchObject({ payoutGroups: ["one"], isLoading: false, isRefreshing: true, hasLoaded: true });
    await again.reject();
    expect(directory(hook)).toMatchObject({ payoutGroups: ["one"], isRefreshing: false, hasError: true, hasLoaded: true });

    const last = answer();
    act(() => { directory(hook).refresh(); });
    expect(directory(hook).hasError).toBe(false);
    await last.resolve(["two"]);
    expect(directory(hook)).toMatchObject({ payoutGroups: ["two"], isRefreshing: false, hasError: false });
  });

  it("starts over each time the screen opens: a payment just recorded is never shown as due", async () => {
    const first = answer();
    const hook = open();
    await first.resolve(["just paid"]);
    hook.rerender({ view: "payout-review" });

    const next = answer();
    hook.rerender({ view: "payout-list" });
    expect(directory(hook)).toMatchObject({ isLoading: true, hasLoaded: false });
    await next.reject();
    expect(directory(hook)).toMatchObject({ isLoading: false, hasError: true, hasLoaded: false });
  });

  it("starts over too when a payment is recorded with the list already on screen", async () => {
    const first = answer();
    const hook = open();
    await first.resolve(["just paid"]);
    answer();
    act(() => {
      hook.result.current.review.recordPayoutComplete({ amount: 120, jobIds: ["job"] });
      directory(hook).refresh();
    });
    expect(directory(hook)).toMatchObject({ isLoading: true, hasLoaded: false });
  });

  it("ignores an old answer that arrives after a newer one", async () => {
    const slow = answer();
    const hook = open();
    hook.rerender({ view: "payout-review" });
    const next = answer();
    hook.rerender({ view: "payout-list" });
    await next.resolve(["now"]);
    await slow.resolve(["before"]);
    expect(directory(hook)).toMatchObject({ payoutGroups: ["now"], isLoading: false });
  });
});

afterEach(() => {
  resetCurrentOrganizationId();
  uploadPayoutProof.mockReset();
});

function openReview() {
  setCurrentOrganizationId("company-one");
  return renderHook(() => usePayoutsController({ view: "payout-review" }));
}

it.each(["switch", "unmount"])("rejects a follow-up proof upload after a session %s", async (change) => {
  const { result, unmount } = openReview();
  const attach = result.current.proof.attachProof;
  uploadPayoutProof.mockResolvedValueOnce(undefined);
  if (change === "switch") setCurrentOrganizationId("company-two");
  else unmount();
  await expect(attach("payout-1", new Blob(["example"]))).rejects.toMatchObject({ code: "organization-changed" });
  expect(uploadPayoutProof).not.toHaveBeenCalled();
});

it("keeps the original upload arguments on a retry in the same company", async () => {
  const { result } = openReview();
  const file = new Blob(["example"]);
  const progress = vi.fn();
  uploadPayoutProof.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
  await expect(result.current.proof.attachProof("payout-1", file, progress)).rejects.toThrow("offline");
  await result.current.proof.attachProof("payout-1", file, progress);
  expect(uploadPayoutProof).toHaveBeenCalledTimes(2);
  expect(uploadPayoutProof).toHaveBeenLastCalledWith({ payoutId: "payout-1", file, onProgress: progress });
});
