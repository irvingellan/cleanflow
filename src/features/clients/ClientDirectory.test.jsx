import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { ClientDirectory } from "./ClientDirectory.jsx";

it("shows a client's state only when it is not the usual one", () => {
  render(
    <TranslationProvider>
      <ClientDirectory
        clients={[{ id: "a", name: "Example Rentals", active: true }, { id: "b", name: "Sample Stays", active: false }]}
        isLoading={false}
        error=""
        onCreate={vi.fn()}
        onSelect={vi.fn()}
      />
    </TranslationProvider>,
  );

  expect(screen.getByRole("button", { name: /Example Rentals/ })).not.toHaveTextContent("Active");
  expect(screen.getByRole("button", { name: /Sample Stays/ })).toHaveTextContent("Inactive");
});

describe("ClientDirectory rows", () => {
  const clients = [{ id: "a", name: "Example Rentals" }, { id: "b", name: "Sample Stays" }, { id: "c", name: "Zélia Prado" }];
  const properties = [
    { id: "p1", clientId: "a", name: "Beach House" }, { id: "p2", clientId: "a", name: "Hill House" },
    { id: "p3", clientId: "b", name: "Loft" }, { id: "p4", clientId: "b", name: "Closed House", archivedAt: { seconds: 1 } },
  ];
  const job = (id, propertyId, scheduledDate, operationalStatus, more) => ({ id, propertyId, scheduledDate, operationalStatus, ...more });
  const services = {
    today: "2026-12-04", isPastComplete: true, cleanerNames: {},
    jobs: [
      job("next", "p2", "2026-12-05", "ASSIGNED", { scheduledStart: "09:00", propertyName: "Hill House" }),
      job("done", "gone", "2026-11-24", "COMPLETED", { clientId: "b", propertyName: "Old Loft" }),
    ],
  };
  const show = (props) => render(
    <TranslationProvider>
      <ClientDirectory clients={clients} isLoading={false} onCreate={vi.fn()} onSelect={vi.fn()} {...props} />
    </TranslationProvider>,
  );
  const row = (name) => screen.getByRole("button", { name: `View ${name}` });

  it("counts each client's houses and says which one is served next, or was last", () => {
    show({ properties, services });
    expect(row("Example Rentals")).toHaveAccessibleDescription("2 properties Next: Tomorrow · 9:00\u00a0AM · Hill House");
    expect(row("Sample Stays")).toHaveAccessibleDescription("1 property Last: Nov 24 · Old Loft");
    expect(row("Zélia Prado")).toHaveAccessibleDescription("No properties yet No jobs in the last 2 months");
  });

  it("counts a house that changed hands for its client of today only", () => {
    show({ properties, services: { ...services, jobs: [job("moved", "p2", "2026-12-05", "ASSIGNED", { clientId: "b", propertyName: "Hill House" })] } });
    expect(row("Example Rentals")).toHaveTextContent("Next: Tomorrow · Hill House");
    expect(row("Sample Stays")).not.toHaveTextContent("Hill House");
  });

  it("does not count houses it could not read", () => {
    show({ properties: null, services: null });
    expect(row("Zélia Prado")).not.toHaveTextContent(/propert/);
  });

  it("finds a client by name, with or without accents", async () => {
    show({ properties, services });
    await userEvent.type(screen.getByRole("searchbox", { name: "Search clients" }), "zelia");
    expect(screen.getAllByRole("button", { name: /^View / })).toEqual([row("Zélia Prado")]);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search clients" }), "x");
    expect(screen.getByText("No clients match this search.")).toBeVisible();
  });
});
