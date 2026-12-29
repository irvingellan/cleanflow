import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { PastePropertiesPage } from "./PastePropertiesPage.jsx";
import { propertyPasteLanguages } from "./propertyPasteMessages.js";
import { usePastedProperties } from "./usePastedProperties.js";

const service = vi.hoisted(() => ({ getClients: vi.fn() }));
vi.mock("../clients/clientService.js", () => service);

const save = { onSaveProperty: vi.fn(), onSaveClient: vi.fn(), onArchiveProperty: vi.fn(), onArchiveClient: vi.fn() };
const onBack = vi.fn();
const sheet = "Property\tAddress\tClient\tClient price\tLockbox\tBeds\nHarbor Loft\t123 Main St\tHarbor Rentals\t180\t0000\t2\nCedar House\t8 Cedar Ave\tAna Costa\t$45/h\t\t3";

/** The application keeps the list; the screen shows it. */
function Screen({ properties = [], ...props }) {
  const list = usePastedProperties({ isOpen: true, properties, ...save });
  return <PastePropertiesPage list={list} hasProperties={properties.length > 0} onBack={onBack} {...props} />;
}

async function open(props = {}) {
  const view = render(<TranslationProvider><Screen {...props} /></TranslationProvider>);
  await waitFor(() => expect(service.getClients).toHaveBeenCalled());
  await act(async () => {});
  return view;
}
const type = (text) => fireEvent.change(screen.getByRole("textbox", { name: "List of properties" }), { target: { value: text } });
const row = (name) => screen.getByRole("listitem", { name });
const button = (name) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.resetAllMocks();
  service.getClients.mockResolvedValue([{ id: "harbor", name: "Harbor Rentals" }]);
  save.onSaveClient.mockImplementation(async (client) => ({ id: `new-${client.name}`, ...client }));
  save.onSaveProperty.mockImplementation(async (property) => ({ id: `new-${property.name}`, ...property }));
  save.onArchiveProperty.mockResolvedValue();
  save.onArchiveClient.mockResolvedValue();
});

it("has the same texts in the three languages", () => {
  const keys = Object.keys(propertyPasteLanguages.en).sort();
  const slots = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const language of ["pt", "es"]) {
    expect(Object.keys(propertyPasteLanguages[language]).sort()).toEqual(keys);
    for (const key of keys) expect(slots(propertyPasteLanguages[language][key]), key).toEqual(slots(propertyPasteLanguages.en[key]));
  }
});

it("explains what can be pasted while the field is empty", async () => {
  await open();
  expect(screen.getByRole("heading", { name: "Paste your properties" })).toBeVisible();
  expect(screen.getByText("Rows of a spreadsheet")).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Add/ })).not.toBeInTheDocument();
  fireEvent.click(button("Back"));
  expect(onBack).toHaveBeenCalledOnce();
});

describe("checking the list", () => {
  it("shows each property with its address, client and prices, and never the code", async () => {
    await open();
    type(sheet);
    const loft = row("Harbor Loft");
    expect(loft).toHaveTextContent("123 Main St");
    expect(loft).toHaveTextContent("Harbor Rentals");
    expect(loft).not.toHaveTextContent("new client");
    expect(loft).toHaveTextContent("Client $180.00 · Cleaner not set");
    expect(loft).toHaveTextContent("Also saved: key or code");
    expect(loft).not.toHaveTextContent("0000");
    const cedar = row("Cedar House");
    expect(cedar).toHaveTextContent("new client");
    expect(cedar).toHaveTextContent("An amount was left out");
    expect(screen.getByRole("heading", { name: "2 properties in the list" })).toBeVisible();
    expect(button("Add 2 properties")).toBeEnabled();
    expect(screen.getByText("1 new client is added too.")).toBeVisible();
  });

  it("says what each column is and lets her change it", async () => {
    await open();
    type(sheet);
    fireEvent.click(screen.getByText("Columns"));
    const beds = screen.getByRole("combobox", { name: "Beds" });
    expect(beds).toHaveDisplayValue("Not used");
    expect(screen.getByRole("combobox", { name: "Client price" })).toHaveDisplayValue("Client price");
    fireEvent.change(beds, { target: { value: "notes" } });
    expect(row("Harbor Loft")).toHaveTextContent("Also saved: key or code, notes");
  });

  it("asks once whose the properties without a client are", async () => {
    await open();
    type("Harbor Loft\nCedar House, 8 Cedar Ave");
    expect(screen.getByRole("heading", { name: "2 properties have no client in the list" })).toBeVisible();
    expect(row("Harbor Loft")).toHaveTextContent("Needs your answer");
    expect(button("Mark what to add")).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox", { name: "Who is the client?" }), { target: { value: "new" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Client's name" }), { target: { value: "Ana Costa" } });
    fireEvent.click(button("Use for all of them"));
    expect(row("Harbor Loft")).toHaveTextContent("Ana Costa");
    expect(button("Add 2 properties")).toBeEnabled();
    fireEvent.click(button("Change"));
    fireEvent.change(screen.getByRole("combobox", { name: "Who is the client?" }), { target: { value: "harbor" } });
    fireEvent.click(button("Use for all of them"));
    expect(row("Harbor Loft")).toHaveTextContent("Harbor Rentals");
  });

  it("only asks for a name when no client is registered yet", async () => {
    service.getClients.mockResolvedValue([]);
    await open();
    type("Harbor Loft");
    expect(screen.queryByRole("combobox", { name: "Who is the client?" })).not.toBeInTheDocument();
    expect(button("Use for this one")).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Client's name" }), { target: { value: "Ana Costa" } });
    fireEvent.click(button("Use for this one"));
    expect(button("Add 1 property")).toBeEnabled();
  });

  it("does not offer a property that is already registered, and points to the one that looks the same", async () => {
    await open({ properties: [{ id: "loft", name: "Harbor Loft", address: "123 Main Street", clientName: "Harbor Rentals" }, { id: "old", name: "Old Cedar", address: "8 Cedar Ave" }] });
    type(sheet);
    expect(within(row("Harbor Loft")).getByText("Already added")).toBeVisible();
    expect(within(row("Harbor Loft")).getByRole("checkbox")).toBeDisabled();
    expect(row("Cedar House")).toHaveTextContent("“Old Cedar” is already added at this address.");
    expect(button("Mark what to add")).toBeDisabled();
    fireEvent.click(within(row("Cedar House")).getByRole("checkbox"));
    expect(button("Add 1 property")).toBeEnabled();
  });

  it("corrects a row in place", async () => {
    await open();
    type(sheet);
    fireEvent.click(button("Edit Cedar House"));
    const cedar = row("Cedar House");
    fireEvent.change(within(cedar).getByRole("spinbutton", { name: "Client price" }), { target: { value: "150" } });
    fireEvent.change(within(cedar).getByRole("combobox", { name: "Client" }), { target: { value: "Harbor Rentals" } });
    fireEvent.change(within(cedar).getByRole("textbox", { name: "Property" }), { target: { value: "Cedar Cottage" } });
    expect(row("Cedar Cottage")).toHaveTextContent("Client $150.00");
    expect(row("Cedar Cottage")).not.toHaveTextContent("new client");
    expect(row("Cedar Cottage")).not.toHaveTextContent("An amount was left out");
  });

  it("says what was not used and when nothing was found", async () => {
    await open();
    type("Harbor Loft - Harbor Rentals\n----\nThanks!");
    fireEvent.click(screen.getByText("2 lines not used"));
    expect(screen.getByText("Thanks!")).toBeVisible();
    type("Beds\tPhone\n2\t619 555 0142");
    expect(screen.getByText("Say below which column is the property, the address or the client.")).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Beds" })).toBeVisible();
  });
});

describe("the registered properties", () => {
  it("adds nothing while it cannot tell what is already registered", async () => {
    const onRetryProperties = vi.fn();
    await open({ hasPropertyError: true, onRetryProperties });
    type(sheet);
    expect(screen.getByRole("alert")).toHaveTextContent("Unable to load properties.");
    expect(screen.queryByRole("button", { name: /^Add / })).not.toBeInTheDocument();
    fireEvent.click(button("Retry"));
    expect(onRetryProperties).toHaveBeenCalledOnce();
  });

  it("waits for them", async () => {
    await open({ isLoadingProperties: true });
    type(sheet);
    expect(screen.queryByRole("listitem", { name: "Harbor Loft" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Add / })).not.toBeInTheDocument();
  });
});

describe("adding", () => {
  it("adds them, says what was added and leads to the list", async () => {
    const onSeeProperties = vi.fn();
    await open({ onSeeProperties });
    type(sheet);
    fireEvent.click(button("Add 2 properties"));
    const heading = await screen.findByRole("heading", { name: "2 properties added" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByText("1 new client was added too.")).toBeVisible();
    expect(save.onSaveProperty).toHaveBeenCalledWith(expect.objectContaining({ name: "Harbor Loft", clientId: "harbor", defaultClientPrice: 180, keyCodeInfo: "0000" }));
    fireEvent.click(button("See the properties"));
    expect(onSeeProperties).toHaveBeenCalledOnce();
  });

  it("undoes everything from the same place", async () => {
    await open();
    type(sheet);
    fireEvent.click(button("Add 2 properties"));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone. They left your properties and clients.")).toBeVisible();
    expect(save.onArchiveProperty).toHaveBeenCalledTimes(2);
    expect(row("Harbor Loft")).toBeVisible();
  });

  it("says which new client stayed when it could not be undone", async () => {
    save.onArchiveClient.mockRejectedValueOnce(new Error("offline"));
    await open();
    type(sheet);
    fireEvent.click(button("Add 2 properties"));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The properties left, but a new client is still in your list: Ana Costa. Open it to delete it.");
    expect(screen.queryByText(/^Undone\./)).not.toBeInTheDocument();
  });

  it("waits for the clients, and says when they could not be read", async () => {
    service.getClients.mockRejectedValue(new Error("offline"));
    await open();
    type(sheet);
    expect(screen.getByRole("alert")).toHaveTextContent("Your clients could not be checked");
    expect(screen.queryByRole("button", { name: /^Add 2/ })).not.toBeInTheDocument();
    service.getClients.mockResolvedValue([]);
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("button", { name: "Add 2 properties" })).toBeEnabled();
  });
});
