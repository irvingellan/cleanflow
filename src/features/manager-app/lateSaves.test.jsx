import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

// A save can answer after the manager opened another record. The answer belongs to
// the saved record, in the list; the record on screen stays the one that was opened.
const answers = vi.hoisted(() => ({ list: [{ id: "one", name: "One" }, { id: "two", name: "Two" }], save: vi.fn() }));
const save = vi.hoisted(() => (...args) => answers.save(...args));

vi.mock("../clients/clientService.js", () => ({
  getClients: async () => answers.list, updateClient: save, updateClientDataProvenance: save, restoreClient: save,
}));
vi.mock("../cleaners/cleanerService.js", () => ({
  getAllCleaners: async () => answers.list, updateCleaner: save, updateCleanerDataProvenance: save, restoreCleaner: save,
}));
vi.mock("../properties/propertyService.js", () => ({
  getProperties: async () => answers.list, getPropertiesForClient: async () => [],
  updateProperty: save, linkPropertyToClient: save, updatePropertyDataProvenance: save,
  updatePropertyChecklistSettings: save, updatePropertyCleanerAccess: save, restoreProperty: save,
}));

import { useCleanersController } from "../cleaners/useCleanersController.js";
import { useClientsController } from "../clients/useClientsController.js";
import { usePropertiesController } from "../properties/usePropertiesController.js";

const clients = [useClientsController, "client-list", (hook) => ({
  list: hook.directory.clients, open: hook.detail.openClient, close: hook.detail.clearClient, shown: hook.detail.selectedClient,
})];
const cleaners = [useCleanersController, "cleaner-list", (hook) => ({
  list: hook.directory.cleaners, open: hook.profile.openCleaner, close: hook.profile.clearCleaner, shown: hook.profile.selectedCleaner,
})];
const houses = [usePropertiesController, "property-list", (hook) => ({
  list: hook.directory.properties, open: hook.selection.openProperty, close: hook.selection.clearProperty,
  shown: hook.selection.selectedProperty,
})];

beforeEach(() => answers.save.mockReset());

it.each([
  ["a client's details", ...clients, (hook, client) => hook.saveClientEdit(client, {})],
  ["a client's origin", ...clients, (hook, client) => hook.saveDataProvenance(client, "REAL")],
  ["a restored client", ...clients, (hook, client) => hook.restore(client)],
  ["a cleaner's details", ...cleaners, (hook, cleaner) => hook.profile.saveCleaner(cleaner, {})],
  ["a cleaner's origin", ...cleaners, (hook, cleaner) => hook.profile.saveDataProvenance(cleaner, "REAL")],
  ["a restored cleaner", ...cleaners, (hook, cleaner) => hook.profile.restore(cleaner)],
  ["a house's details", ...houses, (hook, house) => hook.savePropertyEdit(house, {})],
  ["a house's client", ...houses, (hook, house) => hook.linkClient(house, { id: "client-1" })],
  ["a house's origin", ...houses, (hook, house) => hook.saveDataProvenance(house, "REAL")],
  ["a house's checklist", ...houses, (hook, house) => hook.saveChecklistSettings(house, {})],
  ["a house's access", ...houses, (hook, house) => hook.saveCleanerAccess(house, {})],
  ["a restored house", ...houses, (hook, house) => hook.restore(house)],
])("keeps the open record when the save ends late: %s", async (_what, useController, view, read, saveLate) => {
  const { result } = renderHook(() => useController({ view, actorUid: "manager" }));
  await act(async () => {});
  const [one, two] = answers.list;

  async function saveOne(meanwhile) {
    let answer;
    answers.save.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    act(() => read(result.current).open(one));
    let ended;
    act(() => { ended = saveLate(result.current, one); });
    act(meanwhile);
    await act(async () => { answer({ saved: true }); await ended; });
  }

  await saveOne(() => {});
  expect(read(result.current).shown).toMatchObject({ id: "one" });
  expect(read(result.current).shown).not.toBe(one);
  expect(read(result.current).list[0]).toEqual(read(result.current).shown);

  await saveOne(() => read(result.current).open(two));
  expect(read(result.current).shown).toBe(two);
  expect(read(result.current).list.map(({ id }) => id)).toEqual(["one", "two"]);

  await saveOne(() => read(result.current).close());
  expect(read(result.current).shown).toBeNull();
});
