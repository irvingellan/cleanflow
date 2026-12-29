import { describe, expect, it } from "vitest";
import { newClientsOf, reviewProperties, toPropertyInput } from "./propertyListReview.js";

const row = (name, fields = {}) => ({
  key: name, source: name, name, address: "", client: "Harbor Rentals", phone: "", email: "", clientPrice: "", cleanerPrice: "", hasUnreadPrice: false, code: "", notes: "", ...fields,
});
const review = (rows, options = {}) => reviewProperties({ rows, properties: [], clients: [], edits: {}, ownerName: "", ...options });
const statuses = (rows) => rows.map(({ status }) => status);

describe("whose property it is", () => {
  const clients = [{ id: "harbor", name: "Harbor Rentals" }];

  it("knows a registered client, however the name is written, and marks a new one", () => {
    const [known, fresh] = review([row("Loft", { client: "HARBOR  rentals." }), row("Cedar House", { client: "Ana Costa" })], { clients });
    expect(known).toMatchObject({ clientId: "harbor", clientName: "Harbor Rentals", isNewClient: false, status: "ready", isSelected: true });
    expect(fresh).toMatchObject({ clientId: null, clientName: "Ana Costa", isNewClient: true, status: "ready", isSelected: true });
  });

  it("asks when the list does not say it, and one answer counts for all of them", () => {
    const rows = [row("Loft", { client: "" }), row("Cedar House", { client: "Ana Costa" }), row("Casa Azul", { client: "" })];
    expect(review(rows).map(({ status, isSelected }) => [status, isSelected])).toEqual([["question", false], ["ready", true], ["question", false]]);
    expect(review(rows, { clients, ownerName: "harbor rentals" }).map(({ clientName, status }) => [clientName, status]))
      .toEqual([["Harbor Rentals", "ready"], ["Ana Costa", "ready"], ["Harbor Rentals", "ready"]]);
  });

  it("creates each new client once, with the first phone and e-mail found", () => {
    const rows = review([
      row("Loft", { client: "Ana Costa" }), row("Casa Azul", { client: "ana costa", phone: "619 555 0142" }), row("Cedar House", { client: "Ana Costa", phone: "619 555 0199", email: "ana@example.com" }),
      row("Studio"),
    ], { clients });
    expect(newClientsOf(rows)).toEqual([{ key: "ana costa", name: "Ana Costa", phone: "619 555 0142", email: "ana@example.com" }]);
  });

  it("does not take names in other alphabets for the same one", () => {
    expect(newClientsOf(review([row("Loft", { client: "Мария" }), row("Studio", { client: "王芳" })]))).toHaveLength(2);
  });
});

describe("a property that may exist already", () => {
  const registered = { id: "loft", name: "Harbor Loft", address: "123 Main Street, San Diego", clientId: "harbor", clientName: "Harbor Rentals" };
  const against = (fields, property = {}) => review([row("harbor loft", fields)], { properties: [{ ...registered, ...property }] })[0];

  it("does not create the same name and address again", () => {
    expect(against({ address: "123 Main St" })).toMatchObject({ status: "registered", canCreate: false, isSelected: false, existing: { id: "loft" } });
    expect(against({})).toMatchObject({ status: "registered" });
    expect(against({ client: "" })).toMatchObject({ status: "registered" });
  });

  it("asks for a look when only the name or only the address is the same", () => {
    expect(against({ address: "8 Cedar Ave" })).toMatchObject({ status: "check", hints: ["sameName"], canCreate: true, isSelected: false });
    expect(against({ client: "Ana Costa" })).toMatchObject({ status: "check", hints: ["sameName"] });
    expect(review([row("Studio", { address: "123 Main St, San Diego" })], { properties: [registered] })[0])
      .toMatchObject({ status: "check", hints: ["sameAddress"], existing: { name: "Harbor Loft" } });
  });

  it("lets two units of one building in", () => {
    const properties = [{ ...registered, name: "Unit 2", address: "123 Main St, Unit 2, San Diego" }];
    expect(review([row("Unit 3", { address: "123 Main St, Unit 3, San Diego" })], { properties })[0]).toMatchObject({ status: "ready" });
  });

  it("marks the second of two equal rows in the list", () => {
    expect(review([row("Loft"), { ...row("Loft"), key: "Loft#2" }, row("Studio")]).map(({ status, hints }) => [status, hints]))
      .toEqual([["ready", []], ["check", ["repeated"]], ["ready", []]]);
  });

  it("ignores a deleted property", () => {
    expect(against({}, { archivedAt: {} })).toMatchObject({ status: "ready" });
  });
});

describe("what the manager corrects", () => {
  it("replaces what was read, and a mark is hers to change", () => {
    const [changed] = review([row("Loft")], { edits: { Loft: { name: "Harbor Loft 2", address: "9 Main St", client: "Ana Costa", clientPrice: "200", isSelected: false } } });
    expect(changed).toMatchObject({ name: "Harbor Loft 2", address: "9 Main St", clientName: "Ana Costa", clientPrice: "200", isSelected: false, status: "ready" });
  });

  it("cannot mark what still needs an answer", () => {
    expect(review([row("Loft", { client: "" })], { edits: { Loft: { isSelected: true } } })[0]).toMatchObject({ status: "question", question: "client", isSelected: false });
    expect(review([row("Loft")], { edits: { Loft: { name: " " } } })[0]).toMatchObject({ status: "question", question: "name", isSelected: false });
    expect(review([row("Loft")], { edits: { Loft: { cleanerPrice: "-5" } } })[0]).toMatchObject({ status: "question", question: "price", isSelected: false });
  });
});

it("says that an amount was left out", () => {
  expect(review([row("Loft", { hasUnreadPrice: true })])[0]).toMatchObject({ status: "ready", isSelected: true, hints: ["unreadPrice"] });
  expect(review([row("Loft", { hasUnreadPrice: true })], { edits: { Loft: { clientPrice: "180" } } })[0]).toMatchObject({ hints: [] });
});

it("writes the property as the form does, without empty fields", () => {
  const [ready] = review([row("Loft", { address: "123 Main St", clientPrice: "180", cleanerPrice: "", code: "0000", notes: "Two cats" })]);
  expect(toPropertyInput(ready, { id: "harbor", name: "Harbor Rentals" })).toEqual({
    name: "Loft", clientId: "harbor", clientName: "Harbor Rentals", address: "123 Main St", defaultClientPrice: 180, defaultCleanerPrice: undefined,
    keyCodeInfo: "0000", additionalNotes: "Two cats", active: true,
  });
  expect(statuses([ready])).toEqual(["ready"]);
});
