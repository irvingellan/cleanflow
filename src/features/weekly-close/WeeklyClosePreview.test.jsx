import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { WeeklyClosePreview } from "./WeeklyClosePreview.jsx";
import { buildWeeklyClose } from "./weeklyCloseModel.js";
import { loadWeeklyClose } from "./weeklyCloseService.js";

vi.mock("./weeklyCloseService.js", () => ({ loadWeeklyClose: vi.fn() }));
const weekStart = "2026-09-21";
const originalPeriod = { start: weekStart, end: "2026-09-27" };
const result = () => buildWeeklyClose({ weekStart, jobs: [{
  id: "fixture-job", organizationId: "cleanflow-demo", dataProvenance: "REAL",
  operationalStatus: "COMPLETED", scheduledDate: "2026-09-22", clientId: "client",
  clientName: "Example Client", propertyName: "Example Property",
  assignedCleanerId: "cleaner", assignedCleanerName: "Example Cleaner",
  clientPrice: 200, cleanerPayout: 100, legacyPayoutEligible: true,
  notes: "PRIVATE_NOTE", keyCodeInfo: "PRIVATE_ACCESS",
}] });
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const mount = () => render(<TranslationProvider><WeeklyClosePreview onBack={vi.fn()} /></TranslationProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
  window.localStorage.setItem("cleanflow-language", "en");
  loadWeeklyClose.mockResolvedValue(result());
});
afterEach(() => { vi.useRealTimers(); });

describe("Weekly Close manager preview", () => {
  it("does not expire a completed load when the browser resumes after its deadline", async () => {
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    vi.setSystemTime(new Date("2026-10-01T12:00:16Z"));
    fireEvent(window, new Event("pageshow"));
    fireEvent(window, new Event("online"));
    expect(screen.getByText("Example Client", { selector: "strong" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("shows one missing margin service while general readiness has two attention services", async () => {
    const base = {
      dataProvenance: "REAL", operationalStatus: "COMPLETED", scheduledDate: "2026-09-22",
      clientId: "client", clientName: "Example Client", assignedCleanerId: "cleaner",
      assignedCleanerName: "Example Cleaner", cleanerPayout: 100, legacyPayoutEligible: true,
    };
    const model = buildWeeklyClose({ weekStart, jobs: [
      { ...base, id: "missing-charge" },
      // A legacy "paid" mark on a team Job without a recorded payout keeps its payment unknown.
      { ...base, id: "unknown-payment", schemaVersion: 2, assignedCleanerIds: ["cleaner"], clientPrice: 200,
        payoutPaidAt: new Date("2026-09-23T12:00:00Z") },
    ], cleanerNamesById: { cleaner: "Example Cleaner" } });
    expect(model.overall).toMatchObject({ attentionCount: 2, missingGrossMarginCount: 1 });
    loadWeeklyClose.mockResolvedValueOnce(model);
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    const margin = within(document.querySelector(".weekly-close-metrics"))
      .getByText("Gross margin").parentElement;
    expect(margin).toHaveTextContent("1 job missing data");
    expect(margin).not.toHaveTextContent("2 jobs missing data");
    // The payment of the second service is unknown although its amount is on record.
    expect(within(document.querySelector(".weekly-close-metrics")).getByText("Already paid").parentElement)
      .toHaveTextContent("1 job missing data");
    expect(document.querySelector(".weekly-close-attention")).toHaveTextContent("2 jobs need attention");
    const client = document.querySelector(".weekly-close-client summary");
    expect(client).toHaveTextContent("2 jobs · 2 need attention");
    expect(client).not.toHaveTextContent("missing data");
  });
  it("says once how many services hold the cleaners' part back", async () => {
    loadWeeklyClose.mockResolvedValueOnce(buildWeeklyClose({ weekStart, jobs: [{
      id: "no-pay", dataProvenance: "REAL", operationalStatus: "COMPLETED", scheduledDate: "2026-09-22",
      clientId: "client", clientName: "Example Client", assignedCleanerId: "cleaner", clientPrice: 200,
    }], cleanerNamesById: { cleaner: "Example Cleaner" } }));
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    const row = (name) => within(document.querySelector(".weekly-close-metrics")).getByText(name).parentElement;
    expect(row("Cleaner pay")).toHaveTextContent("1 job missing data");
    for (const name of ["Already paid", "Still to pay"]) {
      expect(row(name)).toHaveTextContent("Incomplete");
      expect(row(name)).not.toHaveTextContent("missing data");
    }
  });
  it("lists a service with pending hours once, in the card that opens it", async () => {
    const model = buildWeeklyClose({ weekStart, cleanerNamesById: { cleaner: "Example Cleaner" }, jobs: [{
      id: "hours", dataProvenance: "REAL", operationalStatus: "COMPLETED", scheduledDate: "2026-09-22",
      clientId: "client", clientName: "Example Client", propertyName: "Example House", schemaVersion: 2,
      assignedCleanerIds: ["cleaner"], clientPrice: 200, pay: { mode: "HOURLY", rateCents: 2500 },
    }] });
    loadWeeklyClose.mockResolvedValueOnce(model);
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    const review = document.querySelector(".sort-out");
    expect(within(review).getAllByRole("listitem")).toHaveLength(1);
    expect(within(review).getByRole("button", { name: /Example House/ })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Hours to approve" })).not.toBeInTheDocument();
  });

  it("shows known client subtotals without presenting incomplete totals as complete", async () => {
    const model = result();
    model.clients[0].clientCharges = null;
    loadWeeklyClose.mockResolvedValueOnce(model);
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    const summary = document.querySelector(".weekly-close-client summary");
    expect(summary.textContent).toContain("Incomplete");
    expect(summary.textContent).not.toContain("Unknown");
    expect(summary.textContent).toContain("200");
  });
  it.each([
    ["en", "Incomplete", "Not confirmed", "1 job missing data", "in this selection"],
    ["pt", "Incompleto", "Não confirmado", "1 serviço com dados pendentes", "nesta seleção"],
    ["es", "Incompleto", "Sin confirmar", "1 servicio con datos pendientes", "en esta selección"],
  ])("separates incomplete aggregates from factual unknown rows in %s", async (language, incomplete, unknown, pending, readiness) => {
    window.localStorage.setItem("cleanflow-language", language);
    const model = buildWeeklyClose({ weekStart, jobs: [{
      id: "incomplete", dataProvenance: "REAL", operationalStatus: "COMPLETED",
      scheduledDate: "2026-09-22", clientId: "client", clientName: "Example Client",
      clientPrice: undefined, cleanerPayout: 100, schemaVersion: 2,
    }] });
    loadWeeklyClose.mockResolvedValueOnce(model);
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    const metrics = document.querySelector(".weekly-close-metrics");
    expect(metrics.textContent).toContain(incomplete);
    expect(metrics.textContent).not.toContain(unknown);
    expect(metrics.textContent).toContain(pending);
    expect(document.querySelector(".weekly-close-client summary").textContent).toContain(incomplete);
    expect(document.querySelector(".weekly-close-status").textContent).toBe(unknown);
    expect(document.querySelector(".weekly-close-attention").textContent).toContain(readiness);
    expect(document.querySelector(".weekly-close-preview").textContent).not.toContain("weeklyClose.");
  });
  it.each([
    ["en", "All amounts are filled in."],
    ["pt", "Todos os valores estão preenchidos."],
    ["es", "Todos los importes están completos."],
  ])("zero attention communicates complete view data only in %s", async (language, copy) => {
    window.localStorage.setItem("cleanflow-language", language);
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    expect(screen.getByText(copy)).toBeInTheDocument();
    expect(screen.getByText(copy).textContent).not.toMatch(/paid|invoice|week closed/i);
  });
  it("resume checks the absolute deadline without renewing a suspended load", async () => {
    const pending = deferred(); loadWeeklyClose.mockReturnValueOnce(pending.promise);
    mount(); vi.setSystemTime(new Date("2026-10-01T12:00:16Z"));
    fireEvent(window, new Event("pageshow"));
    expect(screen.getByRole("alert")).toHaveTextContent("could not be verified");
    await act(async () => pending.resolve(result()));
    expect(document.querySelector(".weekly-close-metrics")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await screen.findByText("Example Client", { selector: "strong" });
  });
  it("unmount invalidates a pending week response", async () => {
    const pending = deferred(); loadWeeklyClose.mockReturnValueOnce(pending.promise);
    const view = mount(); view.unmount();
    await act(async () => pending.resolve(result()));
    expect(document.querySelector(".weekly-close-preview")).toBeNull();
  });
  it("opens the previous LA service week with reconciled read-only client rows", async () => {
    mount();
    await screen.findByText("Example Client", { selector: "strong" });
    expect(loadWeeklyClose).toHaveBeenCalledExactlyOnceWith(originalPeriod, { signal: expect.any(AbortSignal) });
    expect(screen.getByLabelText("Jobs from")).toHaveValue(weekStart);
    const group = document.querySelector(".weekly-close-client");
    fireEvent.click(within(group).getByText("Example Client", { selector: "strong" }));
    expect(group.querySelector(".weekly-close-job").textContent).toContain("Example Cleaner");
    expect(group.querySelector(".weekly-close-job").textContent).toContain("To pay");
    expect(document.querySelector(".weekly-close-preview").textContent).not.toMatch(/PRIVATE_|fixture-job/);
    expect(screen.queryByRole("button", { name: /invoice|mark paid|record payment/i })).not.toBeInTheDocument();
  });

  it("applies explicit inclusive dates and keeps quick weeks and manual refresh", async () => {
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    fireEvent.change(screen.getByLabelText("Jobs from"), { target: { value: "2026-09-24" } });
    expect(loadWeeklyClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
    await screen.findByText("Example Client", { selector: "strong" });
    expect(loadWeeklyClose).toHaveBeenLastCalledWith({ start: "2026-09-24", end: "2026-09-27" }, { signal: expect.any(AbortSignal) });
    fireEvent.click(screen.getByRole("button", { name: "This week" }));
    await screen.findByText("Example Client", { selector: "strong" });
    expect(loadWeeklyClose).toHaveBeenLastCalledWith({ start: "2026-09-28", end: "2026-10-04" }, { signal: expect.any(AbortSignal) });
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    await screen.findByText("Example Client", { selector: "strong" });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await screen.findByText("Example Client", { selector: "strong" });
    expect(loadWeeklyClose).toHaveBeenCalledTimes(5);
  });

  it("names the period and steps week by week, never past the current one", async () => {
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    const shown = document.querySelector(".weekly-close-period__range");
    const [back, thisWeek, next] = ["Previous week", "This week", "Next week"].map((name) => screen.getByRole("button", { name }));
    expect(shown).toHaveTextContent("Last week");
    expect(shown).toHaveTextContent("Sep 21 – 27, 2026");
    expect(thisWeek).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(next);
    expect(shown).toHaveTextContent("This week");
    expect(shown).toHaveTextContent("Sep 28 – Oct 4, 2026");
    expect(thisWeek).toHaveAttribute("aria-pressed", "true");
    expect(next).toBeDisabled();

    fireEvent.click(back); fireEvent.click(back);
    await screen.findByText("Example Client", { selector: "strong" });
    expect(shown).toHaveTextContent(/^Sep 14 – 20, 2026$/);
    expect(next).toBeEnabled();
    expect(loadWeeklyClose).toHaveBeenLastCalledWith({ start: "2026-09-14", end: "2026-09-20" }, { signal: expect.any(AbortSignal) });
  });

  it("steps out of a month to the weeks around it", async () => {
    vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
    render(<TranslationProvider><WeeklyClosePreview onBack={vi.fn()} initialSelection={{ period: { start: "2026-09-01", end: "2026-09-30" } }} /></TranslationProvider>);
    await screen.findByText("Example Client", { selector: "strong" });
    const shown = document.querySelector(".weekly-close-period__range");
    expect(shown).toHaveTextContent(/^Sep 1 – 30, 2026$/);
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(shown).toHaveTextContent(/^Oct 5 – 11, 2026$/);
    await screen.findByText("Example Client", { selector: "strong" });
  });

  it("calls the running month by its name", async () => {
    render(<TranslationProvider><WeeklyClosePreview onBack={vi.fn()} initialSelection={{ period: { start: "2026-10-01", end: "2026-10-31" } }} /></TranslationProvider>);
    await screen.findByText("Example Client", { selector: "strong" });
    expect(document.querySelector(".weekly-close-period__range")).toHaveTextContent("This month");
    expect(screen.getByRole("button", { name: "Next week" })).toBeDisabled();
  });

  it("keeps the two dates behind one button on every screen", async () => {
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    const choose = screen.getByRole("button", { name: "Choose dates" });
    expect(choose).toHaveAttribute("aria-expanded", "false");
    expect(choose).toHaveClass("phone-fold__toggle--always");
    fireEvent.click(choose);
    expect(choose).toHaveAttribute("aria-expanded", "true");
  });

  it("keeps the client menu in place while the services load, and only then lets it be used", async () => {
    const pending = deferred(); loadWeeklyClose.mockReturnValueOnce(pending.promise);
    mount();
    expect(screen.getByLabelText("Client")).toBeDisabled();
    await act(async () => pending.resolve(result()));
    expect(screen.getByLabelText("Client")).toBeEnabled();
    expect(screen.getByRole("option", { name: "Example Client" })).toBeInTheDocument();
  });

  it("draws how the clients' total splits, in the same proportion as the amounts", async () => {
    const base = {
      organizationId: "cleanflow-demo", dataProvenance: "REAL", operationalStatus: "COMPLETED", scheduledDate: "2026-09-22",
      clientId: "client", clientName: "Example Client", propertyName: "Example Property",
      assignedCleanerId: "cleaner", assignedCleanerName: "Example Cleaner", legacyPayoutEligible: true,
    };
    loadWeeklyClose.mockResolvedValueOnce(buildWeeklyClose({ weekStart, jobs: [
      { ...base, id: "paid", clientPrice: 200, cleanerPayout: 100, payoutId: "receipt" },
      { ...base, id: "due", clientPrice: 100, cleanerPayout: 50 },
    ], payouts: [{ id: "receipt", organizationId: "cleanflow-demo", cleanerId: "cleaner", status: "PAID", jobIds: ["paid"], amount: 100, paidAt: new Date("2026-09-25T12:00:00Z") }] }));
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    const bar = document.querySelector(".weekly-close-split");
    expect(bar).toHaveAttribute("aria-hidden", "true");
    expect(bar.textContent).toBe("");
    expect([...bar.children].map((part) => [part.dataset.part, part.style.flexGrow])).toEqual([["paid", "100"], ["due", "50"], ["company", "150"]]);
    const metrics = within(document.querySelector(".weekly-close-metrics"));
    for (const [label, amount] of [["Client charges", "$300.00"], ["Cleaner pay", "$150.00"], ["Already paid", "$100.00"], ["Still to pay", "$50.00"], ["Gross margin", "$150.00"]]) {
      expect(metrics.getByText(label).parentElement.querySelector("dd")).toHaveTextContent(amount);
    }
  });

  it("draws nothing while an amount is missing", async () => {
    const model = buildWeeklyClose({ weekStart, jobs: [{
      id: "incomplete", dataProvenance: "REAL", operationalStatus: "COMPLETED", scheduledDate: "2026-09-22",
      clientId: "client", clientName: "Example Client", cleanerPayout: 100, legacyPayoutEligible: true,
    }] });
    loadWeeklyClose.mockResolvedValueOnce(model);
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    expect(document.querySelector(".weekly-close-split")).toBeNull();
  });

  it("keeps the explanation of the totals folded, with everything it needs to say", async () => {
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    const how = screen.getByText("How these totals are calculated").closest("details");
    expect(how).not.toHaveAttribute("open");
    expect(how).toHaveTextContent("Completed jobs count on the day of the job.");
    expect(how).toHaveTextContent("Gross margin is what stays with the company");
    expect(how).toHaveTextContent("CleanFlow does not record invoices");
  });

  it.each(["en", "pt", "es"])("says nothing in programmer's words in %s", async (language) => {
    window.localStorage.setItem("cleanflow-language", language);
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    expect(document.querySelector(".weekly-close-preview").textContent)
      .not.toMatch(/\bREAL\b|REAIS|REALES|reconcil|concilia|verified|verificado|quote|operational|operacional|operativ|preview|prévia|vista previa/i);
  });

  it("rejects invalid bounds without querying an unbounded period", async () => {
    mount(); await screen.findByText("Example Client", { selector: "strong" });
    fireEvent.change(screen.getByLabelText("Jobs through"), { target: { value: "2026-10-22" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
    expect(screen.getByRole("alert")).toHaveTextContent("up to 31 days");
    expect(screen.getByLabelText("Jobs through")).toHaveAttribute("aria-invalid", "true");
    expect(loadWeeklyClose).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Example Client", { selector: "strong" })).toBeInTheDocument();
  });

  it("filters loaded rows and totals by canonical client ID without changing the query coverage", async () => {
    const row = { dataProvenance: "REAL", operationalStatus: "COMPLETED", scheduledDate: "2026-09-22",
      clientName: "Same Name", cleanerPayout: 60, assignedCleanerId: "cleaner", legacyPayoutEligible: true };
    const partial = buildWeeklyClose({ period: originalPeriod, coverage: { limit: 200, scanned: 200, truncated: true }, jobs: [
      { ...row, id: "a", clientId: "client-a", clientPrice: 100, propertyName: "First Property" },
      { ...row, id: "b", clientId: "client-b", clientPrice: 250, propertyName: "Second Property" },
    ], cleanerNamesById: { cleaner: "Example Cleaner" } });
    loadWeeklyClose.mockResolvedValueOnce(partial);
    mount();
    const selector = await screen.findByLabelText("Client");
    expect(await within(selector).findAllByRole("option", { name: "Same Name" })).toHaveLength(2);
    fireEvent.change(selector, { target: { value: "id:client-b" } });
    expect(screen.getByText("Second Property")).toBeInTheDocument();
    expect(screen.queryByText("First Property")).not.toBeInTheDocument();
    const metrics = document.querySelector(".weekly-close-metrics");
    expect(within(metrics).getByText("Completed jobs loaded").parentElement).toHaveTextContent("1");
    expect(within(metrics).getByText("Client charges").parentElement).toHaveTextContent(/Incomplete.*So far:.*250/);
    expect(screen.getByText(/Partial results.*Choose shorter date ranges/)).toBeInTheDocument();
    expect(screen.queryByText("All amounts are filled in.")).not.toBeInTheDocument();
    expect(loadWeeklyClose).toHaveBeenCalledTimes(1);
  });

  it("prepares a client's statement for the dates on screen, only for a client that has a record", async () => {
    const onOpenStatement = vi.fn();
    const row = { dataProvenance: "REAL", operationalStatus: "COMPLETED", scheduledDate: "2026-09-22", clientPrice: 100, cleanerPayout: 60, assignedCleanerId: "cleaner", legacyPayoutEligible: true };
    loadWeeklyClose.mockResolvedValueOnce(buildWeeklyClose({ period: originalPeriod, jobs: [
      { ...row, id: "a", clientId: "client-a", clientName: "Client A" }, { ...row, id: "b", clientName: "Only a name" },
    ] }));
    render(<TranslationProvider><WeeklyClosePreview onBack={vi.fn()} onOpenStatement={onOpenStatement} /></TranslationProvider>);
    await screen.findByText("Only a name", { selector: "strong" });
    fireEvent.click(screen.getByRole("button", { name: "Prepare statement", hidden: true }));
    expect(onOpenStatement).toHaveBeenCalledExactlyOnceWith(
      { clientId: "client-a", clientName: "Client A", period: originalPeriod }, { period: originalPeriod, selectedClient: "" });
  });

  it("does not call an empty truncated range empty of services", async () => {
    loadWeeklyClose.mockResolvedValueOnce(buildWeeklyClose({
      period: originalPeriod, coverage: { limit: 200, scanned: 200, truncated: true },
    }));
    mount(); await screen.findByText(/No eligible jobs in the loaded records/);
    expect(screen.queryByText(/No completed jobs in these dates/)).not.toBeInTheDocument();
  });

  it("ignores a stale response after the selected week changes", async () => {
    const old = deferred(); loadWeeklyClose.mockReturnValueOnce(old.promise);
    mount(); fireEvent.click(screen.getByRole("button", { name: "This week" }));
    await screen.findByText("Example Client", { selector: "strong" });
    await act(async () => { old.resolve({ ...result(), clients: [] }); });
    expect(screen.getByText("Example Client", { selector: "strong" })).toBeInTheDocument();
  });

  it("settles a stalled read in 15 seconds without fabricated totals and permits retry", async () => {
    vi.useFakeTimers();
    loadWeeklyClose.mockReturnValueOnce(new Promise(() => {})); mount();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByRole("alert")).toHaveTextContent("could not be verified");
    expect(document.querySelector(".weekly-close-metrics")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText("Example Client", { selector: "strong" })).toBeInTheDocument();
  });

  it.each([["pt", "Fechamento semanal", "Data inicial do serviço"], ["es", "Cierre semanal", "Fecha inicial del servicio"]])("renders %s without untranslated keys", async (language, title, label) => {
    window.localStorage.setItem("cleanflow-language", language); mount();
    await screen.findByText("Example Client", { selector: "strong" });
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.getByLabelText(label)).toBeInTheDocument();
    expect(document.querySelector(".weekly-close-preview").textContent).not.toContain("weeklyClose.");
  });
});

it("names hours that wait for approval with the words Payouts uses", async () => {
  loadWeeklyClose.mockResolvedValue(buildWeeklyClose({ weekStart, jobs: [{
    id: "hourly", dataProvenance: "REAL", operationalStatus: "COMPLETED",
    scheduledDate: "2026-09-22", propertyName: "Sample hourly property",
    pay: { mode: "HOURLY", rateCents: 2500 }, clientPrice: 100,
  }] }));
  mount();
  expect(await screen.findAllByText("Hours to approve")).toHaveLength(2); // The card to sort out and the client's list.
  expect(screen.queryByText(/Needs review/)).toBeNull();
  expect(screen.queryByText(/\$0\.00/)).toBeNull();
});

it("shows the roster shares with their house total in the weekly job breakdown", async () => {
  loadWeeklyClose.mockResolvedValueOnce(buildWeeklyClose({ weekStart, jobs: [{
    id: "team", schemaVersion: 2, assignedCleanerIds: ["z", "b", "a"], dataProvenance: "REAL",
    propertyName: "Example Property", clientId: "client", clientName: "Example Client", scheduledDate: "2026-09-22",
    operationalStatus: "COMPLETED", cleanerPayout: 100, clientPrice: 220,
  }], cleanerNamesById: { z: "Example First", b: "Example Second", a: "Example Third" } }));
  mount();
  await screen.findByText("Example Client", { selector: "strong" });
  expect(screen.getByText(/Example First · \$33\.34/)).toBeInTheDocument();
  expect(screen.getByText(/Example Second · \$33\.33/)).toBeInTheDocument();
  expect(screen.getByText(/Example Third · \$33\.33/)).toBeInTheDocument();
});
