import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { getServerJobById } from "../jobs/jobService.js";
import { buildStatementDraft } from "./billingStatementModel.js";
import { ClientStatementPage } from "./ClientStatementPage.jsx";
import { loadClientStatement } from "./clientStatementService.js";

vi.mock("./clientStatementService.js", async () => ({
  loadClientStatement: vi.fn(),
  readStatementCompany: () => window.localStorage.getItem("company") ?? "",
  saveStatementCompany: (name) => window.localStorage.setItem("company", name),
}));
vi.mock("../jobs/jobService.js", () => ({ getServerJobById: vi.fn() }));

const period = { start: "2026-11-09", end: "2026-11-15" };
const client = { id: "client-a", name: "Example Client" };
const properties = [{ id: "lake", clientId: "client-a", name: "Lake House", address: "100 Example St" }];
const job = (overrides = {}) => ({
  id: "job-1", clientId: "client-a", propertyId: "lake", scheduledDate: "2026-11-10",
  operationalStatus: "COMPLETED", dataProvenance: "REAL", clientPrice: 180, ...overrides,
});
const statement = (jobs = [job()], { dates = period, houses = properties, phone = "(619) 555-0100" } = {}) =>
  ({ draft: buildStatementDraft({ client, period: dates, jobs, properties: houses }), phone });
const mount = (props = {}) => {
  const handlers = { onBack: vi.fn(), onOpenJob: vi.fn() };
  render(<TranslationProvider><ClientStatementPage statement={{ clientId: "client-a", clientName: "Example Client", period }} {...handlers} {...props} /></TranslationProvider>);
  return handlers;
};
const sheet = () => screen.findByRole("article");
const message = () => new URL(screen.getByRole("link", { name: "Send on WhatsApp" }).href).searchParams.get("text");

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-17T18:00:00Z"));
  window.localStorage.clear();
  window.localStorage.setItem("cleanflow-language", "en");
  loadClientStatement.mockResolvedValue(statement());
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("client statement page", () => {
  it("shows what the client will read and opens their WhatsApp with the same words", async () => {
    mount();
    const paper = await sheet();
    expect(screen.getByRole("heading", { level: 2, name: "Statement for Example Client" })).toBeInTheDocument();
    for (const text of ["Cleaning statement", "Lake House", "100 Example St", "Nov 10", "1 cleaning"]) expect(within(paper).getByText(text)).toBeInTheDocument();
    expect(within(paper).getAllByText("$180.00")).toHaveLength(2);
    const link = screen.getByRole("link", { name: "Send on WhatsApp" });
    expect(link.href).toMatch(/^https:\/\/wa\.me\/16195550100\?text=/);
    expect(message()).toContain("*Lake House*\n100 Example St\nNov 10 · $180.00");
  });

  it("changes the language of the statement without changing the screen's own", async () => {
    mount(); await sheet();
    fireEvent.change(screen.getByLabelText("Statement language"), { target: { value: "pt" } });
    expect(await sheet()).toHaveAttribute("lang", "pt");
    expect(within(await sheet()).getByText("Demonstrativo de limpezas")).toBeInTheDocument();
    expect(message()).toMatch(/^Olá!/);
    expect(screen.getByRole("heading", { level: 2, name: "Statement for Example Client" })).toBeInTheDocument();
  });

  it("holds the statement back while a job is left out, and says what each one misses", async () => {
    loadClientStatement.mockResolvedValue(statement([
      job(),
      job({ id: "no-price", scheduledDate: "2026-11-11", clientPrice: undefined }),
      job({ id: "no-hours", scheduledDate: "2026-11-12", billing: { mode: "HOURLY", hourlyRateCents: 4500 } }),
      job({ id: "forgotten", scheduledDate: "2026-11-13", operationalStatus: "ASSIGNED" }),
    ]));
    mount(); await sheet();
    const left = screen.getByRole("region", { name: "3 jobs are not in this statement" });
    expect(within(left).getByRole("button", { name: /Nov 11, 2026.*Client price is missing/ })).toBeInTheDocument();
    expect(within(left).getByRole("button", { name: /Nov 12, 2026.*Hours to approve/ })).toBeInTheDocument();
    expect(within(left).getByRole("button", { name: /Nov 13, 2026.*Not marked as completed/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Send on WhatsApp" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send on WhatsApp" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Continue without them" }));
    expect(message()).toContain("*Total: $180.00* (1 cleaning)");
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeEnabled();
  });

  it("opens a job that is missing something and brings the choices back with it", async () => {
    loadClientStatement.mockResolvedValue(statement([job({ clientPrice: undefined })]));
    getServerJobById.mockResolvedValue({ id: "job-1", full: true });
    const { onOpenJob } = mount();
    fireEvent.click(await screen.findByRole("button", { name: /Client price is missing/ }));
    await waitFor(() => expect(onOpenJob).toHaveBeenCalledExactlyOnceWith({ id: "job-1", full: true }, { period, language: "en", note: "" }));
  });

  it("names a house without an address but still charges it", async () => {
    loadClientStatement.mockResolvedValue(statement([job()], { houses: [{ ...properties[0], address: "" }] }));
    mount(); await sheet();
    expect(screen.getByText("No address on record: Lake House. The statement shows only the name.")).toBeInTheDocument();
    expect(message()).toContain("*Total: $180.00*");
  });

  it("adds the company, remembered for the next statement, and a note only for this one", async () => {
    mount(); await sheet();
    fireEvent.change(screen.getByLabelText("Your company's name"), { target: { value: "Example Cleaning" } });
    fireEvent.change(screen.getByLabelText("Note to the client"), { target: { value: "Thank you!" } });
    expect(within(await sheet()).getByText("Example Cleaning")).toBeInTheDocument();
    expect(message()).toMatch(/Thank you!\n\nExample Cleaning$/);
    expect(window.localStorage.getItem("company")).toBe("Example Cleaning");
  });

  it("downloads the PDF on a computer and opens the share sheet on a phone", async () => {
    const saved = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn((file) => { saved.push(file); return "blob:statement"; }), revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    mount(); await sheet();
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    expect(click).toHaveBeenCalledOnce();
    expect(saved[0]).toMatchObject({ name: "statement-example-client-2026-11-09.pdf", type: "application/pdf" });
    click.mockRestore();
  });

  it("shares the PDF on a phone, and closing the share sheet is not an error", async () => {
    vi.stubGlobal("matchMedia", (query) => ({ matches: query === "(pointer: coarse)", addEventListener() {}, removeEventListener() {} }));
    const share = vi.fn().mockRejectedValue(new DOMException("closed", "AbortError"));
    Object.assign(navigator, { canShare: () => true, share });
    mount(); await sheet();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send PDF" })); });
    expect(share.mock.calls[0][0].files[0].name).toBe("statement-example-client-2026-11-09.pdf");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    delete navigator.canShare; delete navigator.share;
  });

  it("copies the text, and says so when the browser refuses", async () => {
    const writeText = vi.fn().mockResolvedValueOnce().mockRejectedValueOnce(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    mount(); await sheet();
    fireEvent.click(screen.getByRole("button", { name: "Copy text" }));
    expect(await screen.findByRole("button", { name: "Text copied" })).toBeInTheDocument();
    expect(writeText.mock.calls[0][0]).toBe(message());
    fireEvent.click(screen.getByRole("button", { name: "Text copied" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That did not work. Try again.");
  });

  it("offers a retry when the reading fails", async () => {
    loadClientStatement.mockRejectedValueOnce(new Error("offline"));
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("The statement could not be prepared.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await sheet()).toHaveTextContent("$180.00");
  });

  it("says when there is nothing to charge in these dates, and offers nothing to send", async () => {
    loadClientStatement.mockResolvedValue(statement([]));
    mount();
    expect(await screen.findByText("No completed jobs for this client in these dates.")).toBeInTheDocument();
    expect(screen.queryByText("Send on WhatsApp")).not.toBeInTheDocument();
  });

  it("never shows the week that was left when its answer arrives late", async () => {
    let answerFirst;
    loadClientStatement.mockReset()
      .mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve; }))
      .mockResolvedValueOnce(statement([job({ scheduledDate: "2026-11-03", clientPrice: 55 })], { dates: { start: "2026-11-02", end: "2026-11-08" } }));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    expect(await sheet()).toHaveTextContent("$55.00");
    await act(async () => { answerFirst(statement()); });
    expect(await sheet()).toHaveTextContent("$55.00");
    expect(loadClientStatement.mock.lastCall[1]).toEqual({ start: "2026-11-02", end: "2026-11-08" });
  });
});
