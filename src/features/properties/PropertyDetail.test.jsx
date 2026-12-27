import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { getCleanerNamesById } from "../cleaners/cleanerService.js";
import { getPropertyJobHistory } from "../jobs/jobService.js";
import { PropertyDetail } from "./PropertyDetail.jsx";

vi.mock("../cleaners/cleanerService.js", () => ({ getCleanerNamesById: vi.fn(async () => ({})) }));

vi.mock("../jobs/jobService.js", () => ({
  getPropertyJobHistory: vi.fn(),
}));

const upcomingJobs = [
  { id: "job-1", scheduledDate: "2026-09-01", scheduledStart: "09:00", operationalStatus: "UNASSIGNED" },
  { id: "job-2", scheduledDate: "2026-09-01", scheduledStart: "11:00", operationalStatus: "ASSIGNED" },
  { id: "job-3", scheduledDate: "2026-09-02", scheduledStart: "09:00", operationalStatus: "OFFERED" },
  { id: "job-4", scheduledDate: "2026-09-03", scheduledStart: "09:00", operationalStatus: "UNASSIGNED" },
];

describe("PropertyDetail upcoming services", () => {
  it("shows saved operational Property details while keeping archive controls intact", async () => {
    getPropertyJobHistory.mockResolvedValue({ upcomingJobs: [], recentJobs: [] });

    render(
      <TranslationProvider>
        <PropertyDetail
          property={{
            id: "property-1",
            name: "Pacific Beach Condo",
            clientId: "client-1",
            clientName: "Carl",
            address: "123 Ocean Blvd",
            garageParking: "Garage 4",
            cleanerInstructions: "Use side entrance",
            additionalNotes: "Gate is blue",
            keyCodeInfo: "Lockbox at entry",
            accessInstructions: "Enter via the side gate",
            active: true,
          }}
          onBack={vi.fn()}
          onCreateCleaning={vi.fn()}
          onEdit={vi.fn()}
          onOpenJob={vi.fn()}
          onLinkClient={vi.fn()}
          onViewAllUpcoming={vi.fn()}
        />
      </TranslationProvider>,
    );

    expect(screen.getByText("123 Ocean Blvd")).toBeVisible();
    expect(screen.getByText("Use side entrance")).toBeVisible();
    expect(screen.getByText("Gate is blue")).toBeVisible();
    expect(screen.getByText("Key / Code Info")).toBeVisible();
    expect(screen.getByText("Lockbox at entry")).toBeVisible();
    expect(screen.getByText("Access instructions")).toBeVisible();
    expect(screen.getByText("Enter via the side gate")).toBeVisible();
  });

  it("exposes edit and safe client-reassociation actions", async () => {
    const onEdit = vi.fn();
    const onLinkClient = vi.fn();
    getPropertyJobHistory.mockResolvedValue({ upcomingJobs: [], recentJobs: [] });

    render(
      <TranslationProvider>
        <PropertyDetail
          property={{ id: "property-1", name: "Pacific Beach Condo", clientId: "client-1", clientName: "Carl", active: true }}
          onBack={vi.fn()}
          onCreateCleaning={vi.fn()}
          onEdit={onEdit}
          onOpenJob={vi.fn()}
          onLinkClient={onLinkClient}
          onViewAllUpcoming={vi.fn()}
        />
      </TranslationProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit Pacific Beach Condo" }));
    fireEvent.click(screen.getByRole("button", { name: "Change client" }));
    expect(screen.getByRole("button", { name: "Edit Pacific Beach Condo" }).parentElement)
      .toHaveClass("record-page__actions");
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onLinkClient).toHaveBeenCalledTimes(1);
  });

  it("shows every upcoming Job it receives and routes View all through its callback", async () => {
    const onViewAllUpcoming = vi.fn();
    getPropertyJobHistory.mockResolvedValue({
      upcomingJobs,
      hasMoreUpcoming: true,
      recentJobs: [],
    });

    render(
      <TranslationProvider>
        <PropertyDetail
          property={{ id: "property-1", name: "Pacific Beach Condo", clientName: "Carl", active: true }}
          onBack={vi.fn()}
          onCreateCleaning={vi.fn()}
          onEdit={vi.fn()}
          onOpenJob={vi.fn()}
          onLinkClient={vi.fn()}
          onViewAllUpcoming={onViewAllUpcoming}
        />
      </TranslationProvider>,
    );

    const upcoming = await screen.findByRole("region", { name: "Upcoming jobs" });
    await waitFor(() => expect(upcoming.querySelectorAll(".record-service")).toHaveLength(upcomingJobs.length));
    expect(screen.getByRole("button", { name: "View all upcoming jobs" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "View all upcoming jobs" }));
    expect(onViewAllUpcoming).toHaveBeenCalledTimes(1);
  });

  const visited = [{
    id: "past", scheduledDate: "2026-08-20", scheduledStart: "10:00", operationalStatus: "COMPLETED",
    schemaVersion: 2, assignedCleanerIds: ["ana", "bia"], cleanerPayout: 110,
  }];
  const showHistory = async (history) => {
    getPropertyJobHistory.mockResolvedValue({ upcomingJobs: [], recentJobs: [], ...history });
    render(
      <TranslationProvider>
        <PropertyDetail
          property={{ id: "property-1", name: "Pacific Beach Condo", clientName: "Carl", active: true }}
          onBack={vi.fn()} onCreateCleaning={vi.fn()} onEdit={vi.fn()} onOpenJob={vi.fn()} onLinkClient={vi.fn()} onViewAllUpcoming={vi.fn()}
        />
      </TranslationProvider>,
    );
    const region = screen.getByRole("region", { name: "Cleaning history" });
    await waitFor(() => expect(region.querySelector(".record-service")).not.toBeNull());
    return region;
  };

  it("says once how the house repeats, whichever of its services come next", async () => {
    const weekly = { seriesId: "a", frequency: "WEEKLY", weekdays: [2] };
    const monthly = { seriesId: "b", frequency: "MONTHLY", weekdays: [5], weekOfMonth: 1 };
    await showHistory({ recentJobs: visited, upcomingJobs: [weekly, weekly, monthly, null].map((repeat, index) => ({ ...upcomingJobs[index], repeat })) });
    const upcoming = screen.getByRole("region", { name: "Upcoming jobs" });
    expect([...upcoming.querySelectorAll(".property-history-state")].map(({ textContent }) => textContent))
      .toEqual(["Repeats: every Tuesday", "Repeats: once a month · 1st Friday"]);
  });

  it("names who cleaned the house, without repeating that a past service is completed", async () => {
    getCleanerNamesById.mockResolvedValueOnce({ ana: "Ana Souza", bia: "Beatriz Lima" });
    const region = await showHistory({ recentJobs: visited });

    await waitFor(() => expect(region).toHaveTextContent("Ana Souza · Beatriz Lima"));
    expect(region).toHaveTextContent("Cleaner pay: $110.00");
    expect(region).not.toHaveTextContent("Completed");
  });

  it("still says how many cleaners there were when their names cannot be read", async () => {
    getCleanerNamesById.mockRejectedValueOnce(new Error("offline"));
    const region = await showHistory({ recentJobs: visited });

    await waitFor(() => expect(region).toHaveTextContent("2 cleaners assigned"));
  });
});
