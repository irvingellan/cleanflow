import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { resetCurrentOrganizationId, setCurrentOrganizationId } from "../../services/organization/currentOrganization.js";
import { DashboardEarnings } from "./DashboardEarnings.jsx";
import { clearDashboardEarningsCache, useDashboardEarnings } from "./useDashboardEarnings.js";

const overall = (values = {}) => ({
  completedServiceCount: 3, clientCharges: 555, cleanerPayoutTotal: 330, grossOperationalMargin: 225,
  knownClientCharges: 555, knownCleanerPayoutTotal: 330, knownGrossOperationalMargin: 225, ...values,
});
const week = { period: { start: "2026-11-30", end: "2026-12-06" }, overall: overall() };
const month = { period: { start: "2026-12-01", end: "2026-12-31" }, overall: overall({
  completedServiceCount: 1, grossOperationalMargin: null, clientCharges: null, knownGrossOperationalMargin: 75, knownClientCharges: 185,
}), pending: { hours: 1, price: 0 } };

beforeEach(() => {
  localStorage.setItem("cleanflow-language", "en");
  clearDashboardEarningsCache();
});

afterEach(resetCurrentOrganizationId);

describe("DashboardEarnings", () => {
  it("shows week and month totals; a service without an amount yields the known amount, a partial tag and one note", () => {
    const onOpen = vi.fn();
    render(<TranslationProvider><DashboardEarnings placement="end" onOpen={onOpen}
      earnings={{ status: "ready", week, month, reload: vi.fn() }} /></TranslationProvider>);
    expect(screen.getByRole("heading", { name: "Earnings" })).toBeInTheDocument();
    expect(screen.getByText("$225.00")).toBeInTheDocument();
    expect(screen.getByText("$555.00")).toBeInTheDocument();
    expect(screen.getByText("3 completed jobs")).toBeInTheDocument();
    expect(screen.getByText("1 completed job")).toBeInTheDocument();
    expect(screen.getByText("$75.00")).toBeInTheDocument();
    expect(screen.getAllByText("partial")).toHaveLength(1);
    expect(screen.getByText("1 job still without an amount: hours to approve")).toBeInTheDocument();
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /See details for This month/ }));
    expect(onOpen).toHaveBeenCalledWith(month.period);
  });

  it("writes the month of a period once", () => {
    render(<TranslationProvider><DashboardEarnings placement="end" onOpen={vi.fn()}
      earnings={{ status: "ready", week, month, reload: vi.fn() }} /></TranslationProvider>);
    const plain = (_text, element) => element.children.length === 0 && element.textContent.replace(/\s/g, " ");
    expect(screen.getByText((...args) => plain(...args) === "Nov 30 – Dec 6")).toBeInTheDocument();
    expect(screen.getByText((...args) => plain(...args) === "Dec 1 – 31")).toBeInTheDocument();
  });

  it.each(["en", "pt", "es"])("writes dollars the same way in %s", (language) => {
    localStorage.setItem("cleanflow-language", language);
    render(<TranslationProvider><DashboardEarnings placement="end" onOpen={vi.fn()}
      earnings={{ status: "ready", week: { ...week, overall: overall({ clientCharges: 1555.5 }) }, month, reload: vi.fn() }} /></TranslationProvider>);
    expect(screen.getByText("$225.00")).toBeInTheDocument();
    expect(screen.getByText("$1,555.50")).toBeInTheDocument();
  });

  it("shows loading and a retry on error, and nothing before the first read", () => {
    const reload = vi.fn();
    const { rerender, container } = render(<TranslationProvider><DashboardEarnings placement="end" earnings={{ status: "idle", reload }} /></TranslationProvider>);
    expect(container).toBeEmptyDOMElement();
    rerender(<TranslationProvider><DashboardEarnings placement="end" earnings={{ status: "loading", reload }} /></TranslationProvider>);
    expect(screen.getByRole("status")).toHaveTextContent("Loading earnings");
    rerender(<TranslationProvider><DashboardEarnings placement="end" earnings={{ status: "error", reload }} /></TranslationProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe("useDashboardEarnings", () => {
  const clock = () => new Date("2026-12-02T20:00:00Z");

  it("reads the current Pacific week and month once, reuses the read, and rereads on reload", async () => {
    const load = vi.fn(async (period) => ({ period, overall: overall() }));
    const first = renderHook(() => useDashboardEarnings({ enabled: true, load, clock }));
    await waitFor(() => expect(first.result.current.status).toBe("ready"));
    expect(load.mock.calls.map(([period]) => period)).toEqual([
      { start: "2026-11-30", end: "2026-12-06" }, { start: "2026-12-01", end: "2026-12-31" },
    ]);
    first.unmount();

    const second = renderHook(() => useDashboardEarnings({ enabled: true, load, clock }));
    await waitFor(() => expect(second.result.current.status).toBe("ready"));
    expect(load).toHaveBeenCalledTimes(2);

    await act(async () => { await second.result.current.reload(); });
    expect(load).toHaveBeenCalledTimes(4);
  });

  it("never shows one company's recent earnings to the next company opened in the same tab", async () => {
    setCurrentOrganizationId("company-one");
    const loadOne = vi.fn(async (period) => ({ period, overall: overall({ clientCharges: 111 }) }));
    const first = renderHook(() => useDashboardEarnings({ enabled: true, clock, load: loadOne }));
    await waitFor(() => expect(first.result.current.status).toBe("ready"));
    first.unmount();

    setCurrentOrganizationId("company-two");
    const seen = [];
    const load = vi.fn(async (period) => ({ period, overall: overall({ clientCharges: 222 }) }));
    const second = renderHook(() => {
      const earnings = useDashboardEarnings({ enabled: true, clock, load });
      if (earnings.week) seen.push(earnings.week.overall.clientCharges);
      return earnings;
    });
    await waitFor(() => expect(second.result.current.status).toBe("ready"));
    expect(load).toHaveBeenCalledTimes(2);
    expect(new Set(seen)).toEqual(new Set([222]));
  });

  it("does not read while Home is closed and reports a failed read", async () => {
    const load = vi.fn(async () => { throw new Error("offline"); });
    const { result, rerender } = renderHook(({ enabled }) => useDashboardEarnings({ enabled, load, clock }), { initialProps: { enabled: false } });
    expect(load).not.toHaveBeenCalled();
    expect(result.current.status).toBe("idle");
    rerender({ enabled: true });
    await waitFor(() => expect(result.current.status).toBe("error"));
  });
});
