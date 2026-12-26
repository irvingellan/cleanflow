import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { getCleanerNamesById } from "../cleaners/cleanerService.js";
import { ClientDetail } from "./ClientDetail.jsx";

vi.mock("../cleaners/cleanerService.js", () => ({ getCleanerNamesById: vi.fn(async () => ({})) }));

const upcomingJobs = [
  { id: "job-1", propertyName: "First Property", scheduledDate: "2026-09-01", scheduledStart: "09:00", operationalStatus: "UNASSIGNED", clientPrice: 200 },
  { id: "job-2", propertyName: "Second Property", scheduledDate: "2026-09-01", scheduledStart: "11:00", operationalStatus: "ASSIGNED", clientPrice: 220 },
  { id: "job-3", propertyName: "Third Property", scheduledDate: "2026-09-02", scheduledStart: "09:00", operationalStatus: "OFFERED", clientPrice: 240 },
  { id: "job-4", propertyName: "Hidden Fourth Property", scheduledDate: "2026-09-03", scheduledStart: "09:00", operationalStatus: "UNASSIGNED", clientPrice: 260 },
];

function renderDetail(history, onViewAllUpcoming = vi.fn(), onEdit = vi.fn(), { properties = [], onOpenProperty = vi.fn() } = {}) {
  return render(
    <TranslationProvider>
      <ClientDetail
        client={{ id: "client-1", name: "Client One", active: true }}
        properties={properties}
        isLoadingProperties={false}
        hasPropertiesError={false}
        jobHistory={history}
        hasJobHistoryError={false}
        onBack={vi.fn()}
        onOpenProperty={onOpenProperty}
        onCreateProperty={vi.fn()}
        onEdit={onEdit}
        onOpenJob={vi.fn()}
        onViewAllUpcoming={onViewAllUpcoming}
      />
    </TranslationProvider>,
  );
}

describe("ClientDetail upcoming services", () => {
  it("shows saved contact details without changing archive controls", () => {
    render(
      <TranslationProvider>
        <ClientDetail
          client={{
            id: "client-1",
            name: "Client One",
            email: "client@example.com",
            phone: "555-0100",
            whatsapp: "+15551234567",
            preferredCommunicationChannel: "WHATSAPP",
            notes: "Send the report after cleaning.",
            active: true,
          }}
          properties={[]}
          isLoadingProperties={false}
          hasPropertiesError={false}
          jobHistory={{ upcomingJobs: [], hasMoreUpcoming: false, recentJobs: [] }}
          hasJobHistoryError={false}
          onBack={vi.fn()}
          onOpenProperty={vi.fn()}
          onCreateProperty={vi.fn()}
          onEdit={vi.fn()}
          onOpenJob={vi.fn()}
          onViewAllUpcoming={vi.fn()}
        />
      </TranslationProvider>,
    );

    expect(screen.getByText("client@example.com")).toBeVisible();
    expect(screen.getByText("client@example.com").closest("div")).toHaveClass("detail-list__wide"); // an address never shares its line
    expect(screen.getByText("+15551234567")).toBeVisible();
    expect(screen.getByText("Send the report after cleaning.")).toBeVisible();
  });

  it("opens the basic Client edit flow", () => {
    const onEdit = vi.fn();
    renderDetail({ upcomingJobs: [], hasMoreUpcoming: false, recentJobs: [] }, vi.fn(), onEdit);

    fireEvent.click(screen.getByRole("button", { name: "Edit Client One" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it("shows the next three chronological Jobs and provides View all only when more exist", () => {
    const onViewAllUpcoming = vi.fn();
    renderDetail({ upcomingJobs, hasMoreUpcoming: true, recentJobs: [] }, onViewAllUpcoming);

    const visibleProperties = screen
      .getAllByText(/First Property|Second Property|Third Property/)
      .map((element) => element.textContent.split(" · ")[0]);
    expect(visibleProperties).toEqual(["First Property", "Second Property", "Third Property"]);
    expect(screen.queryByText("Hidden Fourth Property")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "View all upcoming jobs" }));
    expect(onViewAllUpcoming).toHaveBeenCalledTimes(1);
  });

  it("prepares the client's statement from the top of the page", () => {
    const onOpenStatement = vi.fn();
    render(
      <TranslationProvider>
        <ClientDetail client={{ id: "client-1", name: "Client One", active: true }} properties={[]} onBack={vi.fn()} onOpenStatement={onOpenStatement} />
      </TranslationProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Prepare statement" }));
    expect(onOpenStatement).toHaveBeenCalledOnce();
  });

  it("does not show View all when the three-item summary is complete", () => {
    renderDetail({ upcomingJobs: upcomingJobs.slice(0, 3), hasMoreUpcoming: false, recentJobs: [] });

    expect(screen.queryByRole("button", { name: "View all upcoming jobs" })).not.toBeInTheDocument();
  });

  it("names the house and who cleaned it in each service", async () => {
    getCleanerNamesById.mockResolvedValueOnce({ ana: "Ana Souza" });
    renderDetail({ upcomingJobs: [], hasMoreUpcoming: false, recentJobs: [{
      id: "past", propertyName: "First Property", scheduledDate: "2026-08-20", scheduledStart: "10:00", operationalStatus: "COMPLETED",
      schemaVersion: 2, assignedCleanerIds: ["ana"], clientPrice: 210,
    }] });

    const region = screen.getByRole("region", { name: "Recent history" });
    await waitFor(() => expect(region).toHaveTextContent("First Property · Ana Souza"));
    expect(region).toHaveTextContent("$210.00");
    expect(region).not.toHaveTextContent("Completed");
  });

  it("opens a house from its whole card and marks only the ones that are not active", () => {
    const onOpenProperty = vi.fn();
    const properties = [
      { id: "a", name: "Cedar Cottage", active: true, defaultClientPrice: 210, defaultCleanerPrice: 110 },
      { id: "b", name: "Dune Cabin", active: false },
    ];
    renderDetail({ upcomingJobs: [], recentJobs: [] }, vi.fn(), vi.fn(), { properties, onOpenProperty });

    const house = screen.getByRole("button", { name: /^Cedar Cottage/ });
    expect(house).toHaveTextContent("Client price: $210.00");
    expect(house).toHaveTextContent("Cleaner pay: $110.00");
    expect(house).not.toHaveTextContent("Active");
    expect(screen.getByRole("button", { name: /^Dune Cabin/ })).toHaveTextContent("Inactive");
    fireEvent.click(house);
    expect(onOpenProperty).toHaveBeenCalledWith(properties[0]);
  });

  it("shows the price that applies to the standard service, not the default it replaced", () => {
    const rates = { STANDARD: { client: { mode: "HOURLY", amountCents: 4500 }, cleaner: { mode: "HOURLY", amountCents: 2500 } } };
    renderDetail({ upcomingJobs: [], recentJobs: [] }, vi.fn(), vi.fn(), { properties: [
      { id: "a", name: "Cedar Cottage", active: true, defaultClientPrice: 210, defaultCleanerPrice: 110, serviceRates: rates },
    ] });

    const house = screen.getByRole("button", { name: /^Cedar Cottage/ });
    expect(house).toHaveTextContent("Client price: $45.00 per hour");
    expect(house).toHaveTextContent("Cleaner pay: $25.00 per hour per cleaner");
    expect(house).not.toHaveTextContent("210");
  });
});
