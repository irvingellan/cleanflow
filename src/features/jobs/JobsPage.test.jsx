import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { serviceToday } from "../weekly-close/weeklyCloseModel.js";
import { applyJobFilterUpdates } from "./jobListFilters.js";
import { clearJobPhotoCountCache } from "./jobPhotoCountService.js";
import {
  createJobListFilters,
  dashboardJobListFilters,
  JobsPage,
  sortJobWorklist,
} from "./JobsPage.jsx";

const jobs = [
  {
    id: "job-active-later",
    propertyId: "property-b",
    propertyName: "Sunset House",
    clientName: "Sara",
    scheduledDate: "2026-08-28",
    scheduledStart: "12:00",
    operationalStatus: "ASSIGNED",
  },
  {
    id: "job-active-sooner",
    propertyId: "property-a",
    propertyName: "Pacific Beach Condo",
    clientName: "Carl",
    scheduledDate: "2026-08-27",
    scheduledStart: "09:00",
    operationalStatus: "UNASSIGNED",
  },
  {
    id: "job-completed-recent",
    propertyId: "property-a",
    propertyName: "Pacific Beach Condo",
    clientName: "Carl",
    scheduledDate: "2026-08-20",
    operationalStatus: "COMPLETED",
    completedAt: { toMillis: () => 200 },
  },
  {
    id: "job-completed-earlier",
    propertyId: "property-b",
    propertyName: "Sunset House",
    clientName: "Sara",
    scheduledDate: "2026-08-21",
    operationalStatus: "COMPLETED",
    completedAt: { toMillis: () => 100 },
  },
];

afterEach(() => {
  vi.restoreAllMocks();
  clearJobPhotoCountCache();
});

function JobsPageHarness({
  initialFilters = createJobListFilters(),
  loadPhotoCounts = vi.fn().mockResolvedValue({}),
  loadedJobs = jobs,
  hasMore = false,
  isRefreshing = false,
}) {
  const [filters, setFilters] = useState(initialFilters);

  return (
    <TranslationProvider>
      <JobsPage
        jobs={loadedJobs}
        isLoading={false}
        hasError={false}
        onSelect={vi.fn()}
        filters={filters}
        cleaners={[{ id: "cleaner-1", name: "Carla Perez" }]}
        properties={[
          { id: "property-a", name: "Pacific Beach Condo", clientId: "client-carl", clientName: "Carl" },
          { id: "property-b", name: "Sunset House", clientId: "client-sara", clientName: "Sara" },
        ]}
        onFiltersChange={(updates) =>
          setFilters((currentFilters) => ({ ...currentFilters, ...updates }))
        }
        onClearFilters={() => setFilters(createJobListFilters())}
        hasMore={hasMore}
        isLoadingMore={false}
        isRefreshing={isRefreshing}
        onLoadMore={vi.fn()}
        loadPhotoCounts={loadPhotoCounts}
      />
    </TranslationProvider>
  );
}

describe("JobsPage days", () => {
  const day = (offset) => serviceToday(new Date(Date.now() + offset * 86_400_000));
  const service = (id, offset, extra = {}) => ({
    id, propertyName: `House ${id}`, clientName: "Carl", scheduledDate: day(offset), scheduledStart: "09:00",
    operationalStatus: "ASSIGNED", ...extra,
  });
  const headings = () => screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent.replace(/\s+/g, " "));

  it("writes each day once, above its services, and leaves only the time in the rows", () => {
    render(<JobsPageHarness loadedJobs={[service("a", 0), service("b", 0, { scheduledStart: "11:30" }), service("c", 1)]} />);

    const [today, tomorrow] = headings();
    expect(today).toMatch(/^Today .*2 jobs$/);
    expect(tomorrow).toMatch(/^Tomorrow .*1 job$/);
    const section = screen.getByRole("region", { name: /^Today/ });
    expect(within(section).getAllByRole("button")).toHaveLength(2);
    const row = within(section).getByRole("button", { name: "View House b" });
    expect(row).toHaveTextContent(/11:30\sAM/);
    expect(row).not.toHaveTextContent(new RegExp(String(new Date().getFullYear())));
    // A row read on its own still says when the service is.
    expect(row).toHaveAccessibleDescription(/^Today .*11:30\sAM/);
  });

  it("says once that a service has no cleaner, and names whoever has it", () => {
    render(<JobsPageHarness loadedJobs={[
      service("a", 0, { operationalStatus: "UNASSIGNED" }), service("b", 0, { operationalStatus: "OFFERED" }),
      service("c", 0, { operationalStatus: "ASSIGNED", assignedCleanerId: "cleaner-1" }),
    ]} />);
    const row = (id) => screen.getByRole("button", { name: `View House ${id}` });
    const cleaner = (id) => row(id).querySelector(".job-card__cleaner")?.textContent;
    expect(row("a")).toHaveTextContent("Unassigned");
    expect(cleaner("a")).toBeUndefined();
    expect(row("b")).toHaveTextContent("Offered");
    expect(cleaner("b")).toBe("No cleaner yet");
    expect(cleaner("c")).toBe("Carla Perez");
  });

  it("says how long ago an open service was due, and separates finished work", () => {
    render(<JobsPageHarness initialFilters={createJobListFilters({ status: "all" })} loadedJobs={[
      service("late", -4), service("done", 0, { operationalStatus: "COMPLETED", completedAt: { toMillis: () => Date.now() } }),
      service("undated", 0, { scheduledDate: "" }),
    ]} />);

    expect(headings()).toEqual([
      expect.stringMatching(/4 days ago 1 job$/),
      "No date 1 job",
      expect.stringMatching(/^Completed · Today /),
    ]);
  });

  it("does not repeat “Completed” in the list of completed services, and names a different scheduled day", () => {
    render(<JobsPageHarness initialFilters={createJobListFilters({ status: "completed" })} loadedJobs={[
      service("done", -3, { operationalStatus: "COMPLETED", completedAt: { toMillis: () => Date.now() } }),
    ]} />);

    expect(headings()[0]).toMatch(/^Today /);
    expect(screen.getByRole("button", { name: "View House done" })).toHaveTextContent(/Scheduled for/);
  });

  it("does not count a last day that may still have services to load", () => {
    render(<JobsPageHarness hasMore loadedJobs={[service("a", 0), service("b", 1)]} />);
    const [today, tomorrow] = headings();
    expect(today).toMatch(/1 job$/);
    expect(tomorrow).not.toMatch(/service/);
  });

  it("does not count the last open day either when finished or undated services follow it", () => {
    const finished = (id, offset) => service(id, 0, {
      operationalStatus: "COMPLETED", completedAt: { toMillis: () => Date.now() + offset * 86_400_000 },
    });
    render(<JobsPageHarness hasMore initialFilters={createJobListFilters({ status: "all" })} loadedJobs={[
      service("a", 0), service("b", 1), service("undated", 0, { scheduledDate: "" }), finished("c", 0), finished("d", -1),
    ]} />);

    const [today, tomorrow, undated, finishedToday, finishedYesterday] = headings();
    expect(today).toMatch(/1 job$/);
    expect(tomorrow).not.toMatch(/service/);
    expect(undated).toBe("No date");
    expect(finishedToday).toMatch(/1 job$/);
    expect(finishedYesterday).not.toMatch(/service/);
  });

  it("keeps “Load more” in its place, waiting, while the list refreshes", () => {
    render(<JobsPageHarness hasMore isRefreshing loadedJobs={[service("a", 0)]} />);
    expect(screen.getByRole("button", { name: "Load more" })).toBeDisabled();
  });

  it("keeps the date in each row of the deleted list, which follows the deletion order", () => {
    render(<JobsPageHarness initialFilters={createJobListFilters({ status: "deleted" })} loadedJobs={[
      service("gone", 0, { archivedAt: { toMillis: () => 1 } }),
    ]} />);
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
    expect(screen.getByRole("button", { name: "View House gone" })).toHaveTextContent(new RegExp(day(0).slice(0, 4)));
  });
});

describe("JobsPage quick filters in one line", () => {
  it("brings the chosen filter into view without moving the page", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rect() {
      if (this.classList.contains("job-filter-chips")) return { left: 0, right: 390, width: 390 };
      if (this.getAttribute("aria-pressed") === "true") return { left: 520, right: 650, width: 130 };
      return { left: 0, right: 0, width: 0 };
    });
    const { container } = render(<JobsPageHarness initialFilters={createJobListFilters({ status: "completed" })} />);

    // Centred: (520 + 650) / 2 - 390 / 2.
    expect(container.querySelector(".job-filter-chips").scrollLeft).toBe(390);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe("JobsPage beside an open service", () => {
  const box = (top, height) => ({ top, bottom: top + height, height });

  function openPane({ rowTop, selectedJobId = "job-active-later" }) {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rect() {
      if ("scrollPane" in this.dataset) return box(20, 860);
      if (this.dataset.jobId === "job-active-later") return box(rowTop, 110);
      return box(100, 110);
    });
    const { container } = render(
      <TranslationProvider>
        <aside data-scroll-pane="">
          <JobsPage
            variant="pane"
            selectedJobId={selectedJobId}
            jobs={jobs}
            isLoading={false}
            hasError={false}
            onSelect={vi.fn()}
            filters={createJobListFilters()}
            cleaners={[]}
            properties={[]}
            onFiltersChange={vi.fn()}
            onClearFilters={vi.fn()}
            hasMore={false}
            isLoadingMore={false}
            onLoadMore={vi.fn()}
          />
        </aside>
      </TranslationProvider>,
    );
    expect(scrollTo).not.toHaveBeenCalled();
    return container.querySelector("aside");
  }

  it("opens with the service in view, scrolling only the list", () => {
    const pane = openPane({ rowTop: 1645 });
    // The row lands in the upper third of the 860 px pane.
    expect(pane.scrollTop).toBeGreaterThan(1645 - 20 - 860 / 2);
    expect(pane.scrollTop).toBeLessThan(1645 - 20 - 60);
  });

  it("stays where it is when the service is already in view", () => {
    expect(openPane({ rowTop: 300 }).scrollTop).toBe(0);
  });

  it("stays at the top when the open service is not in this list", () => {
    expect(openPane({ rowTop: 1645, selectedJobId: "somewhere-else" }).scrollTop).toBe(0);
  });
});

describe("JobsPage photos", () => {
  it("asks only for services that can have photos, shows the count and filters by it", async () => {
    const loadPhotoCounts = vi.fn().mockResolvedValue({ "job-completed-recent": { photoCount: 12 }, "job-completed-earlier": { photoCount: 0 } });
    const user = userEvent.setup();
    render(<JobsPageHarness loadPhotoCounts={loadPhotoCounts} />);

    expect(await screen.findByText("12 photos")).toBeInTheDocument();
    expect(loadPhotoCounts).toHaveBeenCalledTimes(1);
    expect(loadPhotoCounts.mock.calls[0][0].sort()).toEqual(["job-completed-earlier", "job-completed-recent"]);
    expect(screen.getAllByRole("button", { name: /^View / })).toHaveLength(4);

    await user.click(screen.getByRole("button", { name: "With photos" }));
    const rows = screen.getAllByRole("button", { name: /^View / });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAttribute("data-job-id", "job-completed-recent");
  });
});

describe("dashboardJobListFilters", () => {
  it("maps Dashboard metric presets to the existing Jobs filters", () => {
    expect(createJobListFilters()).toMatchObject({ status: "open", date: "" });
    // "Today" on the Dashboard counts finished work too.
    expect(dashboardJobListFilters("today")).toMatchObject({ status: "all", datePreset: "today" });
    expect(dashboardJobListFilters("needs-assignment")).toMatchObject({
      status: "needs-assignment",
    });
    expect(dashboardJobListFilters("in-progress")).toMatchObject({
      status: "in-progress",
    });
    expect(dashboardJobListFilters("completed-today")).toMatchObject({
      status: "completed",
      datePreset: "today",
    });
  });
});

describe("applyJobFilterUpdates", () => {
  const open = createJobListFilters();

  it.each([
    [{ date: "2027-01-31" }],
    [{ datePreset: "today" }],
    [{ datePreset: "past-30-days" }],
    [{ withPhotos: true }],
  ])("includes finished work when the list is narrowed by %j, and returns to open work after", (updates) => {
    const narrowed = applyJobFilterUpdates(open, updates);
    expect(narrowed).toMatchObject({ ...updates, status: "all" });
    const cleared = applyJobFilterUpdates(narrowed, { date: "", datePreset: "any", withPhotos: false });
    expect(cleared.status).toBe("open");
  });

  it("keeps a status the manager chose and does not touch it for search or cleaner", () => {
    const chosen = createJobListFilters({ status: "needs-assignment" });
    expect(applyJobFilterUpdates(chosen, { date: "2027-01-31" }).status).toBe("needs-assignment");
    expect(applyJobFilterUpdates(open, { search: "house", cleanerId: "cleaner-1" }).status).toBe("open");
    const all = createJobListFilters({ status: "all" });
    expect(applyJobFilterUpdates(all, { search: "house" }).status).toBe("all");
  });
});

describe("sortJobWorklist", () => {
  it("keeps active work in scheduled order and completed work by latest completion", () => {
    expect([...jobs].sort(sortJobWorklist).map((job) => job.id)).toEqual([
      "job-active-sooner",
      "job-active-later",
      "job-completed-recent",
      "job-completed-earlier",
    ]);
  });
});

describe("JobsPage filters", () => {
  it("opens the existing new-service flow directly from Jobs", async () => {
    const onCreate = vi.fn();
    const onPasteSchedule = vi.fn();
    render(
      <TranslationProvider>
        <JobsPage
          jobs={jobs}
          isLoading={false}
          hasError={false}
          onSelect={vi.fn()}
          onCreate={onCreate}
          onPasteSchedule={onPasteSchedule}
          filters={createJobListFilters()}
          cleaners={[]}
          properties={[]}
          onFiltersChange={vi.fn()}
          onClearFilters={vi.fn()}
          hasMore={false}
          isLoadingMore={false}
          onLoadMore={vi.fn()}
        />
      </TranslationProvider>,
    );

    await userEvent.click(screen.getByRole("button", { name: "New job" }));
    expect(onCreate).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Paste schedule" }));
    expect(onPasteSchedule).toHaveBeenCalledOnce();
  });

  it("shows the operational schedule, cleaner and lifecycle without competing financial values", () => {
    render(
      <TranslationProvider>
        <JobsPage
          jobs={[{
            id: "job-financials",
            propertyName: "Pacific Beach Condo",
            clientName: "Carl",
            scheduledDate: "2026-09-23",
            scheduledStart: "11:00",
            operationalStatus: "ASSIGNED",
            schemaVersion: 2,
            assignedCleanerIds: ["cleaner-1"],
            clientPrice: 200,
            cleanerPayout: 100,
          }]}
          isLoading={false}
          hasError={false}
          onSelect={vi.fn()}
          filters={createJobListFilters()}
          cleaners={[{ id: "cleaner-1", name: "Ana" }]}
          properties={[]}
          onFiltersChange={vi.fn()}
          onClearFilters={vi.fn()}
          hasMore={false}
          isLoadingMore={false}
          onLoadMore={vi.fn()}
        />
      </TranslationProvider>,
    );

    expect(screen.getByText("11:00")).toHaveTextContent(/^Scheduled time: 11:00\sAM$/);
    expect(screen.getByText("Ana")).toBeVisible();
    expect(screen.getByText("Assigned")).toBeVisible();
    expect(screen.queryByText(/Client price|Cleaner pay|Gross margin|\$200\.00|\$100\.00/)).not.toBeInTheDocument();
  });

  it("waits for asynchronous Jobs content, then restores the originating row", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const onScrollRestored = vi.fn();
    const restoreScroll = {
      anchorJobId: "job-active-sooner",
      anchorViewportOffset: 180,
    };
    let scrollY = 0;
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => scrollY,
    });

    const { rerender } = render(
      <TranslationProvider>
        <JobsPage
          jobs={[]}
          isLoading
          hasError={false}
          onSelect={vi.fn()}
          filters={createJobListFilters({ search: "pacific" })}
          cleaners={[]}
          properties={[]}
          onFiltersChange={vi.fn()}
          onClearFilters={vi.fn()}
          hasMore={false}
          isLoadingMore={false}
          onLoadMore={vi.fn()}
          restoreScroll={restoreScroll}
          onScrollRestored={onScrollRestored}
        />
      </TranslationProvider>,
    );

    expect(scrollTo).not.toHaveBeenCalled();
    expect(onScrollRestored).not.toHaveBeenCalled();

    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      top: 1240,
    });

    rerender(
      <TranslationProvider>
        <JobsPage
          jobs={jobs}
          isLoading={false}
          hasError={false}
          onSelect={vi.fn()}
          filters={createJobListFilters({ search: "pacific" })}
          cleaners={[]}
          properties={[]}
          onFiltersChange={vi.fn()}
          onClearFilters={vi.fn()}
          hasMore={false}
          isLoadingMore={false}
          onLoadMore={vi.fn()}
          restoreScroll={restoreScroll}
          onScrollRestored={onScrollRestored}
        />
      </TranslationProvider>,
    );

    expect(scrollTo).toHaveBeenCalledWith({ top: 1060, behavior: "auto" });
    expect(onScrollRestored).toHaveBeenCalledTimes(1);
  });

  it("does not restore stale Jobs context when no return context exists", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});

    render(
      <TranslationProvider>
        <JobsPage
          jobs={jobs}
          isLoading={false}
          hasError={false}
          onSelect={vi.fn()}
          filters={createJobListFilters()}
          cleaners={[]}
          properties={[]}
          onFiltersChange={vi.fn()}
          onClearFilters={vi.fn()}
          hasMore={false}
          isLoadingMore={false}
          onLoadMore={vi.fn()}
          restoreScroll={null}
          onScrollRestored={vi.fn()}
        />
      </TranslationProvider>,
    );

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("captures the selected Job as the restoration anchor", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      top: 160,
    });

    render(
      <TranslationProvider>
        <JobsPage
          jobs={jobs}
          isLoading={false}
          hasError={false}
          onSelect={onSelect}
          filters={createJobListFilters()}
          cleaners={[]}
          properties={[]}
          onFiltersChange={vi.fn()}
          onClearFilters={vi.fn()}
          hasMore={false}
          isLoadingMore={false}
          onLoadMore={vi.fn()}
          restoreScroll={null}
          onScrollRestored={vi.fn()}
        />
      </TranslationProvider>,
    );

    await user.click(document.querySelector('[data-job-id="job-active-sooner"]'));

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "job-active-sooner" }),
      {
        anchorJobId: "job-active-sooner",
        anchorViewportOffset: 160,
      },
    );
  });
  it("applies a Client context through canonical Property relationships for legacy Jobs", () => {
    render(
      <JobsPageHarness
        initialFilters={createJobListFilters({
          clientId: "client-carl",
          clientName: "Carl",
        })}
      />
    );

    expect(screen.getByText("Client: Carl")).toBeVisible();
    expect(screen.getAllByText("Pacific Beach Condo")).toHaveLength(2);
    expect(screen.queryByText("Sunset House")).not.toBeInTheDocument();
  });

  it("filters by client from the advanced filters", async () => {
    const user = userEvent.setup();
    render(<JobsPageHarness />);

    await user.click(screen.getByRole("button", { name: /^filters$/i }));
    const client = screen.getByLabelText("Client");
    expect([...client.options].map((option) => option.textContent)).toEqual(["Any client", "Carl", "Sara"]);
    await user.selectOptions(client, "client-sara");

    const listed = (name) => screen.queryAllByText(name).filter((element) => element.tagName !== "OPTION");
    expect(listed("Pacific Beach Condo")).toHaveLength(0);
    expect(listed("Sunset House").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: /clear filters/i }));
    expect(screen.getByLabelText("Client")).toHaveValue("");
  });

  it("offers a historical client from a loaded Job even when the property now belongs to someone else", async () => {
    const user = userEvent.setup();
    render(<JobsPageHarness loadedJobs={[
      { ...jobs[0], clientId: "client-previous", clientName: "Previous client" },
      jobs[1],
    ]} />);

    await user.click(screen.getByRole("button", { name: /^filters$/i }));
    const client = screen.getByLabelText("Client");
    expect(screen.getByRole("option", { name: "Previous client" })).toHaveValue("client-previous");
    await user.selectOptions(client, "client-previous");
    const rows = screen.getAllByRole("button", { name: /^View / });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAttribute("data-job-id", jobs[0].id);
  });

  it("keeps the selected client visible when no loaded Job or Property supplies its label", async () => {
    const user = userEvent.setup();
    render(<JobsPageHarness initialFilters={createJobListFilters({
      clientId: "client-context",
      clientName: "Context client",
    })} />);

    await user.click(screen.getByRole("button", { name: /^filters/i }));
    expect(screen.getByLabelText("Client")).toHaveValue("client-context");
    expect(screen.getByRole("option", { name: "Context client" })).toBeInTheDocument();
  });

  it("toggles quick filters using the existing filter state", async () => {
    const user = userEvent.setup();
    render(<JobsPageHarness />);

    const today = screen.getByRole("button", { name: /today/i });
    const needsAssignment = screen.getByRole("button", {
      name: /needs a cleaner/i,
    });
    const inProgress = screen.getByRole("button", { name: /in progress/i });
    const completed = screen.getByRole("button", { name: /^completed$/i });

    await user.click(today);
    await user.click(needsAssignment);
    await user.click(inProgress);
    await user.click(completed);

    expect(today).toHaveAttribute("aria-pressed", "true");
    expect(needsAssignment).toHaveAttribute("aria-pressed", "false");
    expect(inProgress).toHaveAttribute("aria-pressed", "false");
    expect(completed).toHaveAttribute("aria-pressed", "true");

    await user.click(completed);
    expect(completed).toHaveAttribute("aria-pressed", "false");
  });

  it("finds one day: shows everything on it and returns to open work when cleared", async () => {
    const user = userEvent.setup();
    render(<JobsPageHarness />);

    const day = screen.getByLabelText("Choose a day");
    expect(day).toHaveValue("");
    await user.click(screen.getByRole("button", { name: /^filters$/i }));
    expect(screen.getByLabelText("Status")).toHaveValue("open");

    fireEvent.change(day, { target: { value: "2027-01-31" } });

    expect(day).toHaveValue("2027-01-31");
    expect(screen.getByLabelText("Status")).toHaveValue("all");
    expect(screen.getByLabelText("Date")).toHaveValue("any");
    // The chip names the chosen day; an empty Safari date field would show today.
    expect(day.closest(".job-filter-day")).toHaveTextContent(/2027/);
    expect(screen.queryAllByRole("button", { name: /^view /i })).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Clear day" }));

    expect(day).toHaveValue("");
    expect(screen.getByLabelText("Status")).toHaveValue("open");
    expect(screen.queryByRole("button", { name: "Clear day" })).not.toBeInTheDocument();
  });

  it("keeps a status the manager chose when a day is picked, and a period replaces the day", async () => {
    const user = userEvent.setup();
    render(<JobsPageHarness initialFilters={createJobListFilters({ status: "needs-assignment" })} />);

    const day = screen.getByLabelText("Choose a day");
    fireEvent.change(day, { target: { value: "2027-01-31" } });
    await user.click(screen.getByRole("button", { name: /^filters$/i }));
    expect(screen.getByLabelText("Status")).toHaveValue("needs-assignment");

    await user.selectOptions(screen.getByLabelText("Date"), "next-7-days");
    expect(day).toHaveValue("");
  });

  it("applies advanced filters and search, then clears them", async () => {
    const user = userEvent.setup();
    render(<JobsPageHarness />);

    await user.type(screen.getByRole("searchbox", { name: /search/i }), "pacific");
    await user.click(screen.getByRole("button", { name: /^filters$/i }));
    await user.selectOptions(screen.getByLabelText("Cleaner"), "cleaner-1");
    await user.selectOptions(screen.getByLabelText("Property"), "property-a");
    await user.selectOptions(screen.getByLabelText("Date"), "past-7-days");

    expect(screen.getByRole("button", { name: /filters \(3\)/i })).toBeVisible();
    expect(screen.getByRole("button", { name: /clear filters/i })).toBeVisible();

    await user.click(screen.getByRole("button", { name: /clear filters/i }));

    expect(screen.getByRole("searchbox", { name: /search/i })).toHaveValue("");
    expect(screen.getByLabelText("Cleaner")).toHaveValue("");
    expect(screen.getByLabelText("Property")).toHaveValue("");
    expect(screen.getByLabelText("Date")).toHaveValue("any");
  });
});

it("shows why an excluded service was deleted, in the same row", () => {
  render(<TranslationProvider><JobsPage
    jobs={[{
      id: "deleted", propertyName: "Example house", operationalStatus: "UNASSIGNED", scheduledDate: "2026-12-20",
      archivedAt: true, archivedBy: "manager-a", archiveReason: "CLIENT_CANCELLED",
    }]}
    isLoading={false} hasError={false} onSelect={vi.fn()} onCreate={vi.fn()}
    filters={createJobListFilters()} cleaners={[]} properties={[]}
    onFiltersChange={vi.fn()} onClearFilters={vi.fn()} currentUid="manager-a" canManageExcluded showExcluded
  /></TranslationProvider>);
  expect(screen.getByText("Deleted by you — The client cancelled").closest("button"))
    .toContainElement(screen.getByText("Example house"));
});

it("offers deleted services to every manager, most recently deleted first", () => {
  const onFiltersChange = vi.fn();
  const deletedAt = (millis) => ({ toMillis: () => millis, toDate: () => new Date(millis) });
  render(<TranslationProvider><JobsPage
    jobs={[
      { id: "older", propertyName: "First house", operationalStatus: "ASSIGNED", scheduledDate: "2026-12-01",
        archivedAt: deletedAt(1000), archiveReason: "CLIENT_CANCELLED" },
      { id: "newer", propertyName: "Second house", operationalStatus: "UNASSIGNED", scheduledDate: "2026-12-20",
        archivedAt: deletedAt(2000), archiveReason: "MISTAKE_OR_DUPLICATE" },
    ]}
    isLoading={false} hasError={false} onSelect={vi.fn()} onCreate={vi.fn()}
    filters={createJobListFilters({ status: "deleted" })} cleaners={[]} properties={[]}
    onFiltersChange={onFiltersChange} onClearFilters={vi.fn()} currentUid="manager-a"
  /></TranslationProvider>);

  const rows = screen.getAllByRole("button", { name: /^View / });
  expect(rows[0]).toHaveTextContent("Second house");
  expect(rows[1]).toHaveTextContent("First house");
  expect(rows[1]).toHaveTextContent("The client cancelled");
  // The developer-only switch stays hidden; the list itself is a normal status.
  expect(screen.queryByRole("button", { name: "Show deleted" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
  expect(screen.getByLabelText("Status")).toHaveValue("deleted");
  expect(within(screen.getByLabelText("Status")).getByRole("option", { name: "Deleted" })).toBeInTheDocument();
});
