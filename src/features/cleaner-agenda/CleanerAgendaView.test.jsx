import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { formatDateRange } from "../../lib/presentation.js";
import { buildCleanerAgenda } from "./cleanerAgendaModel.js";

const loadCleanerAgenda = vi.fn();
vi.mock("./cleanerAgendaService.js", () => ({ loadCleanerAgenda: (...args) => loadCleanerAgenda(...args) }));

const { CleanerAgendaView } = await import("./CleanerAgendaView.jsx");

const jobs = [
  { id: "j1", propertyId: "p1", scheduledDate: "2026-11-17", scheduledStart: "11:00", operationalStatus: "ASSIGNED",
    schemaVersion: 2, assignedCleanerIds: ["c1"], dataProvenance: "REAL" },
  { id: "j2", propertyId: "p1", scheduledDate: "2026-11-18", operationalStatus: "UNASSIGNED",
    schemaVersion: 2, assignedCleanerIds: [], dataProvenance: "REAL" },
  { id: "j3", propertyId: "p1", scheduledDate: "2026-11-16", operationalStatus: "COMPLETED", cleanerPayout: 90,
    schemaVersion: 2, assignedCleanerIds: ["c1"], dataProvenance: "REAL" },
];

beforeEach(() => {
  loadCleanerAgenda.mockReset();
  loadCleanerAgenda.mockImplementation(async (period) => ({
    ...buildCleanerAgenda({
      period, jobs: jobs.map((job) => ({ ...job, scheduledDate: period.start })),
      cleaners: [{ id: "c1", name: "Ana Example", phone: "+1 555 0100", preferredLanguage: "pt" }],
      properties: [{ id: "p1", name: "Lake House", address: "100 Example St" }],
    }),
    source: {
      period, jobs: jobs.map((job) => ({ ...job, scheduledDate: period.start })),
      cleaners: [{ id: "c1", name: "Ana Example", phone: "+1 555 0100", preferredLanguage: "pt" }],
      properties: [{ id: "p1", name: "Lake House", address: "100 Example St", clientId: "cl1" }],
      clients: [{ id: "cl1", name: "North Rentals" }],
    },
    coverage: { truncated: false, limit: 200 },
    jobsById: new Map(jobs.map((job) => [job.id, job])),
  }));
});

afterEach(() => localStorage.removeItem("cleanflow-language"));

describe("CleanerAgendaView", () => {
  it("shows each cleaner's week with a WhatsApp message and opens a service", async () => {
    const onOpenJob = vi.fn();
    render(<TranslationProvider><CleanerAgendaView onBack={() => {}} onOpenJob={onOpenJob} /></TranslationProvider>);
    const group = await screen.findByRole("article", { name: "Ana Example" });
    expect(within(group).getAllByText("100 Example St")).toHaveLength(2);
    const link = within(group).getByRole("link");
    expect(link.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/15550100\?text=/);
    expect(decodeURIComponent(link.getAttribute("href"))).toContain("Lake House — 100 Example St");
    fireEvent.click(within(group).getAllByRole("button", { name: /Lake House/ })[0]);
    expect(onOpenJob).toHaveBeenCalledWith(expect.objectContaining({ id: expect.stringMatching(/^j[13]$/) }));
  });

  it("writes its dates once, and speaks of services everywhere on the page", async () => {
    localStorage.setItem("cleanflow-language", "pt");
    const { container } = render(<TranslationProvider><CleanerAgendaView onBack={() => {}} onOpenJob={vi.fn()} /></TranslationProvider>);
    await screen.findByRole("article", { name: "Ana Example" });
    const [{ start, end }] = loadCleanerAgenda.mock.calls[0];
    expect(container.querySelector(".period-page__dates strong")).toHaveTextContent(formatDateRange(start, end, "pt").replace(/\s/g, " "));
    expect(screen.getByRole("button", { name: /^Concluídos \(pagamento\)/ })).toBeVisible();
  });

  it("labels the actual receipt separately from the other cleaner's current share", async () => {
    loadCleanerAgenda.mockImplementationOnce(async period => {
      const source = { period, jobs: [{ id: "shared", operationalStatus: "COMPLETED", schemaVersion: 2,
        assignedCleanerIds: ["first", "second"], cleanerPayout: 90, propertyName: "Example",
        scheduledDate: period.start, payoutIdsByCleaner: { first: "receipt" } }],
        cleaners: [{ id: "first", name: "Example First" }, { id: "second", name: "Example Second" }],
        receiptAmounts: new Map([[JSON.stringify(["first", "shared"]), 7219]]), properties: [], clients: [] };
      return { ...buildCleanerAgenda(source), source, coverage: {}, jobsById: new Map() };
    });
    render(<TranslationProvider><CleanerAgendaView onBack={() => {}} onOpenJob={() => {}} /></TranslationProvider>);
    await screen.findByRole("article", { name: "Example First" });
    fireEvent.click(screen.getByRole("button", { name: /completed|concluídas/i }));
    expect(within(screen.getByRole("article", { name: "Example First" })).getByText(/(?:Paid|Pago).*72[.,]19/i)).toBeVisible();
    expect(within(screen.getByRole("article", { name: "Example Second" })).queryByText(/(?:Paid|Pago)/i)).toBeNull();
  });

  it("lists services without a cleaner and completed services with payouts", async () => {
    render(<TranslationProvider><CleanerAgendaView onBack={() => {}} onOpenJob={() => {}} /></TranslationProvider>);
    await screen.findByRole("article", { name: "Ana Example" });
    fireEvent.click(screen.getByRole("button", { name: /without cleaner|sem cleaner/i }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /completed|concluídas/i }));
    const group = screen.getByRole("article", { name: "Ana Example" });
    expect(within(group).getAllByText(/90/).length).toBeGreaterThan(0);
  });
});

describe("CleanerAgendaView period", () => {
  it("marks the week on screen, and no week once other dates are chosen", async () => {
    render(<TranslationProvider><CleanerAgendaView onBack={() => {}} onOpenJob={() => {}} /></TranslationProvider>);
    await screen.findByRole("article", { name: "Ana Example" });
    const week = (name) => within(screen.getByRole("group", { name: "Week" })).getByRole("button", { name });
    expect(week("This week")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(week("Next week"));
    expect(week("Next week")).toHaveAttribute("aria-pressed", "true");
    expect(week("This week")).toHaveAttribute("aria-pressed", "false");

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-11-02" } });
    fireEvent.change(screen.getByLabelText("Through"), { target: { value: "2026-11-05" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
    for (const name of ["Last week", "This week", "Next week"]) expect(week(name)).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(week("This week"));
    await screen.findByRole("article", { name: "Ana Example" });
  });
});

describe("CleanerAgendaView house and client filters", () => {
  it("narrows the agenda to one house or one client and clears back", async () => {
    const two = [
      { id: "h1", propertyId: "p1", operationalStatus: "ASSIGNED", schemaVersion: 2, assignedCleanerIds: ["c1"], dataProvenance: "REAL" },
      { id: "h2", propertyId: "p2", operationalStatus: "ASSIGNED", schemaVersion: 2, assignedCleanerIds: ["c1"], dataProvenance: "REAL" },
    ];
    loadCleanerAgenda.mockImplementation(async (period) => {
      const source = {
        period, jobs: two.map((job) => ({ ...job, scheduledDate: period.start })),
        cleaners: [{ id: "c1", name: "Ana Example", phone: "+1 555 0100", preferredLanguage: "pt" }],
        properties: [
          { id: "p1", name: "Lake House", address: "100 Example St", clientId: "cl1" },
          { id: "p2", name: "Garden Studio", address: "22 Sample Ave", clientId: "cl2" },
        ],
        clients: [{ id: "cl1", name: "North Rentals" }, { id: "cl2", name: "South Stays" }],
      };
      return { ...buildCleanerAgenda(source), source, coverage: { truncated: false, limit: 200 }, jobsById: new Map() };
    });
    render(<TranslationProvider><CleanerAgendaView onBack={() => {}} onOpenJob={() => {}} /></TranslationProvider>);
    // The view remembers the last tab for the page session; start on the schedule.
    fireEvent.click(await screen.findByRole("button", { name: /^(by cleaner|por cleaner)/i }));
    let group = await screen.findByRole("article", { name: "Ana Example" });
    expect(within(group).getAllByRole("listitem")).toHaveLength(2);

    const filters = screen.getByRole("button", { name: "Filters" });
    expect(filters).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(filters);
    expect(filters).toHaveAttribute("aria-expanded", "true");
    fireEvent.change(screen.getByLabelText(/^(House|Casa)$/), { target: { value: "p2" } });
    expect(screen.getByRole("button", { name: "Filters (1)" })).toBeVisible();
    group = screen.getByRole("article", { name: "Ana Example" });
    expect(within(group).getAllByRole("listitem")).toHaveLength(1);
    expect(within(group).getByText("Garden Studio")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /clear filters|limpar filtros/i }));
    fireEvent.change(screen.getByLabelText(/^(Client|Cliente)$/), { target: { value: "cl1" } });
    group = screen.getByRole("article", { name: "Ana Example" });
    expect(within(group).getAllByRole("listitem")).toHaveLength(1);
    expect(within(group).getByText("Lake House")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /clear filters|limpar filtros/i }));
  });

  it("counts the cleaner filter only where it narrows the list", async () => {
    loadCleanerAgenda.mockImplementation(async (period) => {
      const source = {
        period,
        jobs: [
          { id: "h1", propertyId: "p1", operationalStatus: "ASSIGNED", schemaVersion: 2, assignedCleanerIds: ["c1"], dataProvenance: "REAL" },
          { id: "h2", propertyId: "p2", operationalStatus: "ASSIGNED", schemaVersion: 2, assignedCleanerIds: ["c2"], dataProvenance: "REAL" },
          { id: "h3", propertyId: "p2", operationalStatus: "UNASSIGNED", schemaVersion: 2, assignedCleanerIds: [], dataProvenance: "REAL" },
        ].map((job) => ({ ...job, scheduledDate: period.start })),
        cleaners: [{ id: "c1", name: "Ana Example" }, { id: "c2", name: "Bia Example" }],
        properties: [{ id: "p1", name: "Lake House" }, { id: "p2", name: "Garden Studio" }],
        clients: [],
      };
      return { ...buildCleanerAgenda(source), source, coverage: { truncated: false, limit: 200 }, jobsById: new Map() };
    });
    render(<TranslationProvider><CleanerAgendaView onBack={() => {}} onOpenJob={() => {}} /></TranslationProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^by cleaner/i }));
    fireEvent.change(await screen.findByLabelText("Cleaner"), { target: { value: "c1" } });
    expect(screen.getByRole("button", { name: "Filters (1)" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /^without cleaner/i }));
    expect(screen.getByRole("button", { name: "Filters" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /clear filters/i })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^by cleaner/i }));
    expect(screen.getByRole("button", { name: "Filters (1)" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /clear filters/i }));
  });
});

describe("CleanerAgendaView load deadline", () => {
  it("shows the error instead of loading forever when a read never answers", async () => {
    vi.useFakeTimers();
    try {
      loadCleanerAgenda.mockImplementation(() => new Promise(() => {}));
      render(<TranslationProvider><CleanerAgendaView onBack={() => {}} onOpenJob={() => {}} /></TranslationProvider>);
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
      expect(screen.getByText(/could not be loaded|não foi possível carregar/i)).toBeTruthy();
      expect(screen.queryByText(/loading these dates|carregando essas datas/i)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
