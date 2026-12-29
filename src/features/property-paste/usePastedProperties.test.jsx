import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePastedProperties } from "./usePastedProperties.js";

const service = vi.hoisted(() => ({ getClients: vi.fn() }));
vi.mock("../clients/clientService.js", () => service);

const save = { onSaveProperty: vi.fn(), onSaveClient: vi.fn(), onArchiveProperty: vi.fn(), onArchiveClient: vi.fn() };
const list = "Property\tAddress\tClient\tPhone\nLoft\t1 Main St\tHarbor Rentals\t\nStudio\t2 Main St\tHarbor Rentals\t619 555 0142\nCedar House\t8 Cedar Ave\tAna Costa\t";

async function open(props = {}) {
  const view = renderHook((current) => usePastedProperties({ isOpen: true, properties: [], ...save, ...current }), { initialProps: props });
  await waitFor(() => expect(view.result.current.clientsStatus).not.toBe("loading"));
  return view;
}
const paste = (view, text) => act(() => view.result.current.addText(text));
const statuses = (view) => view.result.current.rows.map(({ name, status }) => `${name}: ${status}`);

beforeEach(() => {
  vi.resetAllMocks();
  service.getClients.mockResolvedValue([{ id: "harbor", name: "Harbor Rentals", phone: "old" }]);
  save.onSaveClient.mockImplementation(async (client) => ({ id: `new-${client.name}`, ...client }));
  save.onSaveProperty.mockImplementation(async (property) => ({ id: `new-${property.name}`, ...property }));
  save.onArchiveProperty.mockResolvedValue();
  save.onArchiveClient.mockResolvedValue();
});

describe("adding", () => {
  it("adds a new client once, before its properties, and uses the registered one as it is", async () => {
    service.getClients.mockResolvedValue([{ id: "ana", name: "Ana Costa" }]);
    const view = await open();
    paste(view, list);
    await act(() => view.result.current.create());
    expect(save.onSaveClient.mock.calls).toEqual([[{ name: "Harbor Rentals", phone: "619 555 0142", email: undefined, active: true }]]);
    expect(save.onSaveProperty.mock.calls.map(([{ name, clientId, clientName }]) => [name, clientId, clientName])).toEqual([
      ["Loft", "new-Harbor Rentals", "Harbor Rentals"], ["Studio", "new-Harbor Rentals", "Harbor Rentals"], ["Cedar House", "ana", "Ana Costa"],
    ]);
    expect(view.result.current.run).toMatchObject({ status: "done", failedCount: 0 });
    expect(view.result.current.run.properties).toHaveLength(3);
    expect(view.result.current.run.clients).toHaveLength(1);
  });

  it("adds only what is marked", async () => {
    const view = await open();
    paste(view, list);
    act(() => view.result.current.changeRow(view.result.current.rows[2], { isSelected: false }));
    await act(() => view.result.current.create());
    expect(save.onSaveClient).not.toHaveBeenCalled();
    expect(save.onSaveProperty).toHaveBeenCalledTimes(2);
  });

  it("does not add twice with two taps", async () => {
    const view = await open();
    paste(view, "Loft - Harbor Rentals");
    await act(() => Promise.all([view.result.current.create(), view.result.current.create()]));
    expect(save.onSaveProperty).toHaveBeenCalledTimes(1);
  });

  it("goes on with the others when one fails, keeps it marked and does not add its client again", async () => {
    save.onSaveProperty.mockRejectedValueOnce(new Error("offline"));
    service.getClients.mockResolvedValue([]);
    const view = await open();
    paste(view, list);
    await act(() => view.result.current.create());
    expect(view.result.current.run).toMatchObject({ status: "done", failedCount: 1 });
    expect(view.result.current.run.properties.map(({ name }) => name)).toEqual(["Studio", "Cedar House"]);

    view.rerender({ properties: view.result.current.run.properties });
    act(() => view.result.current.backToList());
    expect(statuses(view)).toEqual(["Loft: ready", "Studio: registered", "Cedar House: registered"]);
    expect(view.result.current.rows[0].isNewClient).toBe(false);
    await act(() => view.result.current.create());
    expect(save.onSaveClient).toHaveBeenCalledTimes(2);
  });

  it("does not add the properties of a client that could not be saved", async () => {
    save.onSaveClient.mockRejectedValue(new Error("offline"));
    service.getClients.mockResolvedValue([{ id: "ana", name: "Ana Costa" }]);
    const view = await open();
    paste(view, list);
    await act(() => view.result.current.create());
    expect(save.onSaveClient).toHaveBeenCalledTimes(1);
    expect(save.onSaveProperty.mock.calls.map(([{ name }]) => name)).toEqual(["Cedar House"]);
    expect(view.result.current.run.failedCount).toBe(2);
  });
});

describe("the clients already registered", () => {
  it("does not add anything while it cannot tell who is registered", async () => {
    service.getClients.mockRejectedValueOnce(new Error("offline"));
    const view = await open();
    paste(view, list);
    expect(view.result.current.clientsStatus).toBe("error");
    await act(() => view.result.current.create());
    expect(save.onSaveProperty).not.toHaveBeenCalled();
    await act(async () => view.result.current.retryClients());
    expect(view.result.current.clientsStatus).toBe("ready");
  });

  it("does not use a deleted client", async () => {
    service.getClients.mockResolvedValue([{ id: "harbor", name: "Harbor Rentals", archivedAt: {} }]);
    const view = await open();
    paste(view, "Loft - Harbor Rentals");
    expect(view.result.current.rows[0].isNewClient).toBe(true);
  });
});

describe("undoing", () => {
  it("takes the properties away and then the clients added with them", async () => {
    service.getClients.mockResolvedValue([]);
    const view = await open();
    paste(view, list);
    await act(() => view.result.current.create());
    await act(() => view.result.current.undo());
    expect(save.onArchiveProperty.mock.calls.map(([{ id }]) => id)).toEqual(["new-Loft", "new-Studio", "new-Cedar House"]);
    expect(save.onArchiveClient.mock.calls.map(([{ id }]) => id)).toEqual(["new-Harbor Rentals", "new-Ana Costa"]);
    expect(view.result.current.run.status).toBe("undone");
    expect(view.result.current.rows.every(({ isNewClient, status }) => isNewClient && status === "ready")).toBe(true);
  });

  it("keeps the client of a property that could not be taken away", async () => {
    service.getClients.mockResolvedValue([]);
    save.onArchiveProperty.mockRejectedValueOnce(new Error("offline"));
    const view = await open();
    paste(view, list);
    await act(() => view.result.current.create());
    await act(() => view.result.current.undo());
    expect(save.onArchiveClient.mock.calls.map(([{ name }]) => name)).toEqual(["Ana Costa"]);
    expect(view.result.current.run).toMatchObject({ status: "done", undoFailed: true });
    expect(view.result.current.run.properties.map(({ name }) => name)).toEqual(["Loft"]);
  });

  it("says which client stayed when only that could not be taken away", async () => {
    service.getClients.mockResolvedValue([]);
    save.onArchiveClient.mockRejectedValueOnce(new Error("offline"));
    const view = await open();
    paste(view, list);
    await act(() => view.result.current.create());
    await act(() => view.result.current.undo());
    expect(view.result.current.run).toMatchObject({ status: "undone", properties: [] });
    expect(view.result.current.run.clients.map(({ name }) => name)).toEqual(["Harbor Rentals"]);
  });
});

describe("the text", () => {
  it("puts a second list below, keeps what was corrected and forgets the columns when they are others", async () => {
    const view = await open();
    paste(view, "Property\tContact\nLoft\tHarbor Rentals");
    act(() => view.result.current.chooseColumn(1, "client"));
    act(() => view.result.current.changeRow(view.result.current.rows[0], { address: "1 Main St" }));
    paste(view, "Studio\tHarbor Rentals");
    expect(view.result.current.rows.map(({ name, clientName, address }) => [name, clientName, address])).toEqual([["Loft", "Harbor Rentals", "1 Main St"], ["Studio", "Harbor Rentals", ""]]);
    act(() => view.result.current.setText("Address\tPhone\n8 Cedar Ave\t619 555 0142"));
    expect(view.result.current.columns.map(({ role }) => role)).toEqual(["address", "phone"]);
  });

  it("keeps an unfinished list for the way back, and not a finished one", async () => {
    const view = await open();
    paste(view, list);
    act(() => view.result.current.setOwnerName("Ana Costa"));
    view.rerender({ isOpen: false });
    await act(async () => view.rerender({ isOpen: true }));
    expect(service.getClients).toHaveBeenCalledTimes(2);
    expect(view.result.current.rows).toHaveLength(3);
    expect(view.result.current.ownerName).toBe("Ana Costa");
    await act(() => view.result.current.create());
    const properties = view.result.current.run.properties;
    view.rerender({ properties });
    expect(view.result.current.run.status).toBe("done");
    view.rerender({ properties, isOpen: false });
    await act(async () => view.rerender({ properties, isOpen: true }));
    expect(view.result.current.text).toBe("");
    expect(view.result.current.run.status).toBe("idle");
  });
});

describe("leaving while it adds", () => {
  it("goes on, and the way back shows where it is without adding twice", async () => {
    const answers = [];
    save.onSaveProperty.mockImplementation((property) => new Promise((resolve) => { answers.push(() => resolve({ id: `new-${property.name}`, ...property })); }));
    service.getClients.mockResolvedValue([]);
    const view = await open();
    paste(view, list);
    let adding;
    await act(async () => { adding = view.result.current.create(); });
    view.rerender({ isOpen: false });
    await act(async () => answers.shift()());
    // The client added meanwhile is already in the second reading.
    service.getClients.mockResolvedValue([{ id: "new-Harbor Rentals", name: "Harbor Rentals" }]);
    await act(async () => view.rerender({ isOpen: true }));
    expect(view.result.current.run).toMatchObject({ status: "creating", done: 2, total: 3 });
    await act(async () => { await view.result.current.create(); });
    await act(async () => answers.shift()());
    await act(async () => { answers.shift()(); await adding; });
    expect(save.onSaveProperty).toHaveBeenCalledTimes(3);
    expect(view.result.current.run).toMatchObject({ status: "done", failedCount: 0 });
    expect(view.result.current.clients.map(({ id }) => id)).toEqual(["new-Harbor Rentals", "new-Ana Costa"]);
  });

  it("does not read the clients before the screen opens", async () => {
    const view = renderHook((props) => usePastedProperties({ properties: [], ...save, ...props }), { initialProps: { isOpen: false } });
    expect(service.getClients).not.toHaveBeenCalled();
    await act(async () => view.rerender({ isOpen: true }));
    expect(service.getClients).toHaveBeenCalledOnce();
  });
});
