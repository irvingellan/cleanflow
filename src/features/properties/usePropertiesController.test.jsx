import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getProperties = vi.hoisted(() => vi.fn());
vi.mock("./propertyService.js", () => ({ getProperties }));

import { usePropertiesController } from "./usePropertiesController.js";

const houses = [{ id: "one", name: "One" }];
const directory = (hook) => hook.result.current.directory;

async function open() {
  const hook = renderHook(() => usePropertiesController({ actorUid: "manager" }));
  expect(directory(hook)).toMatchObject({ properties: [], isLoading: true, isRefreshing: false });
  await waitFor(() => expect(directory(hook).isLoading).toBe(false));
  return hook;
}

beforeEach(() => getProperties.mockReset());

describe("usePropertiesController directory", () => {
  it("keeps the houses on screen while it reads them again, and when that fails", async () => {
    getProperties.mockResolvedValueOnce(houses);
    const hook = await open();
    let fail;
    getProperties.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    act(() => directory(hook).retry());
    expect(directory(hook)).toMatchObject({ properties: houses, isLoading: false, isRefreshing: true, hasError: false });
    await act(async () => fail(new Error("offline")));
    expect(directory(hook)).toMatchObject({ properties: houses, isLoading: false, isRefreshing: false, hasError: true });

    const now = [...houses, { id: "two", name: "Two" }];
    getProperties.mockResolvedValueOnce(now);
    await act(async () => directory(hook).retry());
    expect(directory(hook)).toMatchObject({ properties: now, isRefreshing: false, hasError: false });
  });

  it("can be asked again when the first reading failed", async () => {
    getProperties.mockRejectedValueOnce(new Error("offline"));
    const hook = await open();
    expect(directory(hook)).toMatchObject({ properties: [], hasError: true });
    getProperties.mockResolvedValueOnce(houses);
    act(() => directory(hook).retry());
    expect(directory(hook)).toMatchObject({ isLoading: true, hasError: false });
    await waitFor(() => expect(directory(hook).properties).toEqual(houses));
  });
});
