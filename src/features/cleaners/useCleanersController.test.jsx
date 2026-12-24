import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useClientsController } from "../clients/useClientsController.js";
import { useCleanersController } from "./useCleanersController.js";

const reads = vi.hoisted(() => ({ cleaners: vi.fn(), clients: vi.fn() }));
vi.mock("./cleanerService.js", () => ({ getAllCleaners: reads.cleaners }));
vi.mock("../clients/clientService.js", () => ({ getClients: reads.clients }));

beforeEach(() => vi.resetAllMocks());

it.each([
  ["cleaners", useCleanersController, "cleaner-list", "cleaner-detail"],
  ["clients", useClientsController, "client-list", "client-detail"],
])("keeps the loaded %s on screen while the list refreshes on return", async (name, useController, list, detail) => {
  reads[name].mockResolvedValueOnce([{ id: "one" }]);
  const { result, rerender } = renderHook((props) => useController(props), { initialProps: { view: list } });
  expect(result.current.directory).toMatchObject({ isLoading: true, isRefreshing: false });
  await act(async () => {});
  expect(result.current.directory).toMatchObject({ isLoading: false, isRefreshing: false, [name]: [{ id: "one" }] });

  let finish;
  reads[name].mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  rerender({ view: detail });
  rerender({ view: list });
  expect(result.current.directory).toMatchObject({ isLoading: false, isRefreshing: true, [name]: [{ id: "one" }] });

  await act(async () => finish([{ id: "one" }, { id: "two" }]));
  expect(result.current.directory).toMatchObject({ isLoading: false, isRefreshing: false, [name]: [{ id: "one" }, { id: "two" }] });

  reads[name].mockRejectedValueOnce(new Error("offline"));
  rerender({ view: detail });
  rerender({ view: list });
  await act(async () => {});
  expect(result.current.directory).toMatchObject({ isLoading: false, hasError: true, [name]: [{ id: "one" }, { id: "two" }] });

  reads[name].mockResolvedValueOnce([{ id: "two" }]);
  await act(async () => result.current.directory.retry());
  expect(result.current.directory).toMatchObject({ isLoading: false, hasError: false, [name]: [{ id: "two" }] });
});
