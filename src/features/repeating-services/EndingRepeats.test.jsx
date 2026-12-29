import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { EndingRepeats } from "./EndingRepeats.jsx";
import { getEndingRepeats } from "./repeatService.js";
import { useEndingRepeats } from "./useEndingRepeats.js";

vi.mock("./repeatService.js", () => ({ getEndingRepeats: vi.fn() }));

const last = (id, endsOn, extra = {}) => ({
  id, propertyName: `House ${id}`, scheduledDate: endsOn, repeat: { seriesId: id, frequency: "WEEKLY", weekdays: [2], endsOn }, ...extra,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-13T18:00:00Z") });
  vi.clearAllMocks();
});
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

describe("repetitions about to end, on Home", () => {
  const show = (services, onOpen = vi.fn()) => {
    render(<TranslationProvider><EndingRepeats services={services} onOpen={onOpen} /></TranslationProvider>);
    return onOpen;
  };

  it("takes no room when nothing is ending", () => {
    const { container } = render(<TranslationProvider><EndingRepeats services={[]} onOpen={() => {}} /></TranslationProvider>);
    expect(container).toBeEmptyDOMElement();
  });

  it("says which house, until when, and opens the service where the next dates are created", () => {
    const service = last("a", "2027-01-19");
    const onOpen = show([service, last("b", "2027-01-05")]);
    expect(screen.getByRole("heading", { name: "Repetitions ending" })).toBeVisible();
    const [past, soon] = screen.getAllByRole("button");
    expect(past).toHaveTextContent(/Ended on Jan 5, 2027.*House b.*Every Tuesday.*Create more dates/);
    expect(soon).toHaveTextContent(/Ends on Jan 19, 2027.*House a/);
    fireEvent.click(soon);
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(service, "repeat");
  });

  it("shows the three nearest ones, and all of them on request", () => {
    show(["2027-01-21", "2027-01-15", "2027-01-19", "2027-01-17"].map((day, index) => last(String(index), day)));
    expect(screen.getAllByRole("button", { name: /House/ }).map((row) => /House \d/.exec(row.textContent)[0])).toEqual(["House 1", "House 3", "House 2"]);
    fireEvent.click(screen.getByRole("button", { name: "See all 4" }));
    expect(screen.getAllByRole("button", { name: /House/ })).toHaveLength(4);
    expect(screen.queryByRole("button", { name: /See all/ })).not.toBeInTheDocument();
  });

  it("speaks Portuguese and Spanish", () => {
    for (const [language, texts] of Object.entries({
      pt: ["Repetições terminando", "Termina em 19 de jan. de 2027", "Criar mais datas"], es: ["Repeticiones por terminar", "Termina el 19 ene 2027", "Crear más fechas"],
    })) {
      localStorage.setItem("cleanflow-language", language);
      show([last("a", "2027-01-19")]);
      for (const text of texts) expect(screen.getByText(text)).toBeInTheDocument();
      cleanup();
    }
  });
});

describe("reading them", () => {
  it("asks for the two weeks behind and ahead, only while Home is open", async () => {
    getEndingRepeats.mockResolvedValue([last("a", "2027-01-19")]);
    const { result, rerender } = renderHook((props) => useEndingRepeats(props), { initialProps: { enabled: false } });
    expect(getEndingRepeats).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await waitFor(() => expect(result.current.services).toHaveLength(1));
    expect(getEndingRepeats).toHaveBeenCalledExactlyOnceWith({ start: "2026-12-30", end: "2027-01-27" });
  });

  it("reads again on the way back to Home and keeps the old answer when the new one fails", async () => {
    getEndingRepeats.mockResolvedValueOnce([last("a", "2027-01-19")]).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    const { result, rerender } = renderHook((props) => useEndingRepeats(props), { initialProps: { enabled: true } });
    await waitFor(() => expect(result.current.services).toHaveLength(1));
    rerender({ enabled: false });
    await act(async () => rerender({ enabled: true }));
    expect(getEndingRepeats).toHaveBeenCalledTimes(2);
    expect(result.current.services).toHaveLength(1);
    await act(async () => result.current.reload());
    expect(result.current.services).toEqual([]);
  });
});
