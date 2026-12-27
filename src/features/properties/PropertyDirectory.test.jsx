import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { PropertyDirectory } from "./PropertyDirectory.jsx";

const properties = [
  { id: "property-a", name: "Pacific Beach Condo", address: "Ocean Boulevard" },
  { id: "property-b", name: "Sunset House", address: "Hill Street" },
];

describe("PropertyDirectory search", () => {
  it("filters the loaded list by name or address without changing source order", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <TranslationProvider>
        <PropertyDirectory
          properties={properties}
          isLoading={false}
          hasError={false}
          onSelect={onSelect}
          onCreate={vi.fn()}
        />
      </TranslationProvider>,
    );

    const search = screen.getByRole("searchbox", { name: "Search properties" });
    expect(screen.getAllByRole("button", { name: /^View / }).map((button) => button.textContent)).toEqual([
      expect.stringContaining("Pacific Beach Condo"),
      expect.stringContaining("Sunset House"),
    ]);

    await user.type(search, "OCEAN");
    expect(screen.getByRole("button", { name: "View Pacific Beach Condo" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "View Sunset House" })).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "sunSET");
    await user.click(screen.getByRole("button", { name: "View Sunset House" }));
    expect(onSelect).toHaveBeenCalledWith(properties[1]);
  });

  it("leads to a pasted list, also before the first property", async () => {
    const onPasteList = vi.fn();
    const directory = (list) => <TranslationProvider><PropertyDirectory properties={list} isLoading={false} hasError={false} onSelect={vi.fn()} onCreate={vi.fn()} onPasteList={onPasteList} /></TranslationProvider>;
    const { rerender } = render(directory([]));
    await userEvent.click(screen.getByRole("button", { name: "Paste list" }));
    rerender(directory(properties));
    await userEvent.click(screen.getByRole("button", { name: "Paste list" }));
    expect(onPasteList).toHaveBeenCalledTimes(2);
  });

  it("shows a local no-results message without mutating Properties", async () => {
    render(
      <TranslationProvider>
        <PropertyDirectory
          properties={properties}
          isLoading={false}
          hasError={false}
          onSelect={vi.fn()}
          onCreate={vi.fn()}
        />
      </TranslationProvider>,
    );

    await userEvent.type(screen.getByRole("searchbox", { name: "Search properties" }), "not present");
    expect(screen.getByText("No properties match this search.")).toBeVisible();
    expect(properties).toHaveLength(2);
  });
});

describe("PropertyDirectory services", () => {
  const open = (id, propertyId, more) => ({ id, propertyId, scheduledDate: "2026-12-05", scheduledStart: "09:00", operationalStatus: "ASSIGNED", schemaVersion: 2, assignedCleanerIds: ["ana"], ...more });
  const renderServices = (services) => render(
    <TranslationProvider>
      <PropertyDirectory properties={[...properties, { id: "property-c", name: "Quiet House", address: "" }]} isLoading={false} hasError={false}
        onSelect={vi.fn()} onCreate={vi.fn()} services={services} />
    </TranslationProvider>,
  );
  const row = (name) => screen.getByRole("button", { name: `View ${name}` });

  it("says when each house is next served and by whom, or when it last was", () => {
    renderServices({
      today: "2026-12-04", isPastComplete: true, cleanerNames: { ana: "Ana" },
      jobs: [
        open("next", "property-a"),
        open("done", "property-b", { scheduledDate: "2026-11-24", operationalStatus: "COMPLETED" }),
      ],
    });
    expect(row("Pacific Beach Condo")).toHaveAccessibleDescription("Next: Tomorrow · 9:00\u00a0AM · Ana");
    expect(row("Sunset House")).toHaveAccessibleDescription("Last: Nov 24");
    expect(row("Quiet House")).toHaveAccessibleDescription("No jobs in the last 2 months");
  });

  it("points out a next service that has no cleaner", () => {
    renderServices({ today: "2026-12-04", isPastComplete: true, cleanerNames: {}, jobs: [open("next", "property-a", { operationalStatus: "UNASSIGNED", assignedCleanerIds: [] })] });
    expect(within(row("Pacific Beach Condo")).getByText("No cleaner yet")).toBeVisible();
  });

  it("claims nothing while loading, after a failure or when the past was cut", () => {
    const { rerender } = renderServices({ loading: true });
    const withServices = (services) => rerender(
      <TranslationProvider>
        <PropertyDirectory properties={properties} isLoading={false} hasError={false} onSelect={vi.fn()} onCreate={vi.fn()} services={services} />
      </TranslationProvider>,
    );
    expect(row("Sunset House")).not.toHaveTextContent(/Next|Last|No services/);
    withServices(null);
    expect(row("Sunset House")).not.toHaveTextContent(/Next|Last|No services/);
    withServices({ today: "2026-12-04", isPastComplete: false, cleanerNames: {}, jobs: [] });
    expect(row("Sunset House")).not.toHaveTextContent(/Next|Last|No services/);
  });
});
