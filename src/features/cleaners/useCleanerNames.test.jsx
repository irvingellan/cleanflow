import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCleanerNamesById } from "./cleanerService.js";
import { useCleanerNames } from "./useCleanerNames.js";

vi.mock("./cleanerService.js", () => ({ getCleanerNamesById: vi.fn() }));
const jobs = [
  { id: "one", assignedCleanerIds: ["ana", "bia"] },
  { id: "two", assignedCleanerIds: ["ana"] },
  { id: "three", assignedCleanerIds: [] },
];

describe("useCleanerNames", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks once for each cleaner and answers null until the names arrive", async () => {
    getCleanerNamesById.mockResolvedValue({ ana: "Ana Souza", bia: "Beatriz Lima" });
    const { result, rerender } = renderHook(({ list }) => useCleanerNames(list), { initialProps: { list: jobs } });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual({ ana: "Ana Souza", bia: "Beatriz Lima" }));
    rerender({ list: [...jobs] });
    expect(getCleanerNamesById).toHaveBeenCalledTimes(1);
    expect(getCleanerNamesById).toHaveBeenCalledWith(["ana", "bia"]);
  });

  it("reads nothing without a cleaner, and gives up quietly when the names cannot be read", async () => {
    const { result, rerender } = renderHook(({ list }) => useCleanerNames(list), { initialProps: { list: [jobs[2]] } });
    expect(result.current).toEqual({});
    expect(getCleanerNamesById).not.toHaveBeenCalled();
    getCleanerNamesById.mockRejectedValue(new Error("offline"));
    rerender({ list: jobs });
    await waitFor(() => expect(getCleanerNamesById).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current).toEqual({}));
  });
});
