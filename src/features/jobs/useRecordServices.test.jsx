import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({ getServicePeriodJobs: vi.fn(), getCleanerNamesById: vi.fn() }));
vi.mock("./jobService.js", () => ({ getServicePeriodJobs: reads.getServicePeriodJobs }));
vi.mock("../cleaners/cleanerService.js", () => ({ getCleanerNamesById: reads.getCleanerNamesById }));

import { loadRecordServices, useRecordServices } from "./useRecordServices.js";

const now = new Date("2026-12-04T20:00:00Z");
const next = { id: "next", scheduledDate: "2026-12-05", operationalStatus: "ASSIGNED", assignedCleanerIds: ["ana"], propertyId: "house" };
const last = { id: "last", scheduledDate: "2026-11-24", operationalStatus: "COMPLETED", assignedCleanerIds: ["rosa"], propertyId: "house" };
const answer = (jobs, truncated = false) => ({ jobs, coverage: { truncated } });

beforeEach(() => {
  reads.getServicePeriodJobs.mockReset().mockImplementation(async (_period, { latestFirst } = {}) => answer(latestFirst ? [last] : [next]));
  reads.getCleanerNamesById.mockReset().mockResolvedValue({ ana: "Ana" });
});

describe("loadRecordServices", () => {
  it("reads two months each way and names only the cleaners of open services", async () => {
    await expect(loadRecordServices({ now })).resolves.toEqual({
      today: "2026-12-04", jobs: [next, last], cleanerNames: { ana: "Ana" }, isPastComplete: true,
    });
    expect(reads.getServicePeriodJobs.mock.calls.map(([period, { latestFirst }]) => [period, Boolean(latestFirst)])).toEqual([
      [{ start: "2026-12-04", end: "2027-02-02" }, false],
      [{ start: "2026-10-05", end: "2026-12-03" }, true],
    ]);
    expect(reads.getCleanerNamesById).toHaveBeenCalledExactlyOnceWith(["ana"]);
  });

  it("keeps the next services when the past or the names cannot be read", async () => {
    reads.getServicePeriodJobs.mockImplementation(async (_period, { latestFirst } = {}) => {
      if (latestFirst) throw new Error("offline");
      return answer([next]);
    });
    reads.getCleanerNamesById.mockRejectedValue(new Error("offline"));
    await expect(loadRecordServices({ now })).resolves.toMatchObject({ jobs: [next], cleanerNames: {}, isPastComplete: false });
  });

  it("does not claim a record had no service when the past was cut", async () => {
    reads.getServicePeriodJobs.mockImplementation(async (_period, { latestFirst } = {}) => answer(latestFirst ? [last] : [next], latestFirst));
    await expect(loadRecordServices({ now })).resolves.toMatchObject({ jobs: [next, last], isPastComplete: false });
  });

  it("fails when what comes next cannot be read", async () => {
    reads.getServicePeriodJobs.mockImplementation(async (_period, { latestFirst } = {}) => {
      if (!latestFirst) throw new Error("offline");
      return answer([last]);
    });
    await expect(loadRecordServices({ now })).rejects.toThrow("offline");
  });
});

describe("useRecordServices", () => {
  it("reads only while the list is open, and keeps the last answer on screen while it reads again", async () => {
    const { result, rerender } = renderHook(({ isOpen }) => useRecordServices(isOpen), { initialProps: { isOpen: false } });
    expect(reads.getServicePeriodJobs).not.toHaveBeenCalled();
    expect(result.current.services).toEqual({ loading: true });

    rerender({ isOpen: true });
    await waitFor(() => expect(result.current.services.jobs).toHaveLength(2));

    let release;
    reads.getServicePeriodJobs.mockImplementation(() => new Promise((resolve) => { release = () => resolve(answer([])); }));
    act(() => result.current.refresh());
    expect(result.current.services.jobs).toHaveLength(2);
    expect(reads.getServicePeriodJobs.mock.calls.length).toBeGreaterThan(2);
    release();
  });

  it("shows nothing extra after a failure", async () => {
    reads.getServicePeriodJobs.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useRecordServices(true));
    await waitFor(() => expect(result.current.services).toBeNull());
  });
});
