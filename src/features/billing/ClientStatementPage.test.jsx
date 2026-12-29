import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { getServerJobById } from "../jobs/jobService.js";
import { buildStatementDraft } from "./billingStatementModel.js";
import { ClientStatementPage } from "./ClientStatementPage.jsx";
import { loadClientStatement } from "./clientStatementService.js";
import { prepareLogo } from "./statementLogo.js";
import { addAdditionalFee, removeAdditionalFee, saveClientPaymentWeekday, saveStatementSettings } from "./statementRecords.js";

vi.mock("./clientStatementService.js", () => ({ loadClientStatement: vi.fn() }));
vi.mock("./statementLogo.js", () => ({ prepareLogo: vi.fn() }));
vi.mock("./statementRecords.js", () => ({
  addAdditionalFee: vi.fn(), removeAdditionalFee: vi.fn(), saveClientPaymentWeekday: vi.fn(), saveStatementSettings: vi.fn(),
}));
vi.mock("../jobs/jobService.js", () => ({ getServerJobById: vi.fn() }));

const period = { start: "2026-11-09", end: "2026-11-15" };
const client = { id: "client-a", name: "Example Client" };
const properties = [{ id: "lake", clientId: "client-a", name: "Lake House", address: "100 Example St" }];
const job = (overrides = {}) => ({
  id: "job-1", clientId: "client-a", propertyId: "lake", scheduledDate: "2026-11-10",
  operationalStatus: "COMPLETED", dataProvenance: "REAL", clientPrice: 180, ...overrides,
});
const logo = { data: "data:image/jpeg;base64,/9j/AA==", width: 640, height: 256 };
const settings = { companyName: "Example Cleaning", howToPay: "Zelle: 619 555 0199", logo: null };
const noSettings = { companyName: "", howToPay: "", logo: null };
const statement = (jobs = [job()], { dates = period, houses = properties, phone = "(619) 555-0100", today, ...rest } = {}) => ({
  draft: buildStatementDraft({ client, period: dates, jobs, properties: houses, today }), phone, settings, paymentWeekday: null, ...rest,
});
const mount = (props = {}) => {
  const handlers = { onBack: vi.fn(), onOpenJob: vi.fn() };
  render(<TranslationProvider><ClientStatementPage statement={{ clientId: "client-a", clientName: "Example Client", period }} {...handlers} {...props} /></TranslationProvider>);
  return handlers;
};
const sheet = () => screen.findByRole("article");
const sendingIsOff = () => ["Copy text", "Download PDF", "Send on WhatsApp"].map((name) => screen.queryByRole("button", { name })?.disabled ?? false);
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
    expect(screen.getByRole("heading", { level: 2, name: "Invoice for Example Client" })).toBeInTheDocument();
    for (const text of ["Invoice", "Example Cleaning", "Bill to", "Example Client", "Nov 17, 2026", "Nov 9 – 15, 2026", "Lake House", "100 Example St",
      "Nov 10", "1 cleaning", "How to pay", "Zelle: 619 555 0199"]) expect(within(paper).getByText(text)).toBeInTheDocument();
    expect(within(paper).queryByText("Due date")).not.toBeInTheDocument();
    expect(within(paper).getAllByText("$180.00")).toHaveLength(2);
    const link = screen.getByRole("link", { name: "Send on WhatsApp" });
    expect(link.href).toMatch(/^https:\/\/wa\.me\/16195550100\?text=/);
    expect(message()).toContain("*Lake House*\n100 Example St\nNov 10 · $180.00");
    expect(message()).toMatch(/\*How to pay\*\nZelle: 619 555 0199\n\nExample Cleaning$/);
  });

  it("changes the language of the invoice without changing the screen's own", async () => {
    mount(); await sheet();
    fireEvent.change(screen.getByLabelText("Invoice language"), { target: { value: "pt" } });
    expect(await sheet()).toHaveAttribute("lang", "pt");
    expect(within(await sheet()).getByText("Fatura")).toBeInTheDocument();
    expect(message()).toMatch(/^Olá!/);
    expect(screen.getByRole("heading", { level: 2, name: "Invoice for Example Client" })).toBeInTheDocument();
  });

  it("holds the invoice back while a job is left out, and says what each one misses", async () => {
    loadClientStatement.mockResolvedValue(statement([
      job(),
      job({ id: "no-price", scheduledDate: "2026-11-11", clientPrice: undefined }),
      job({ id: "no-hours", scheduledDate: "2026-11-12", billing: { mode: "HOURLY", hourlyRateCents: 4500 } }),
      job({ id: "forgotten", scheduledDate: "2026-11-13", operationalStatus: "ASSIGNED" }),
    ]));
    mount(); await sheet();
    const left = screen.getByRole("region", { name: "3 jobs are not in this invoice" });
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
    const missing = await screen.findByRole("button", { name: /Client price is missing/ });
    fireEvent.click(missing);
    await waitFor(() => expect(onOpenJob).toHaveBeenCalledExactlyOnceWith({ id: "job-1", full: true }, { period, language: "en", note: "", due: null }));
  });

  it("brings back what was chosen after a job was opened from here", async () => {
    mount({ statement: { clientId: "client-a", clientName: "Example Client", period, language: "es", note: "Gracias", due: { date: "2026-11-20" } } });
    const paper = await sheet();
    for (const text of ["Factura", "viernes, 20 de nov de 2026", "Gracias"]) expect(within(paper).getByText(text)).toBeInTheDocument();
  });

  it("asks about a fixed price that looks like an hourly rate, without holding the invoice back", async () => {
    loadClientStatement.mockResolvedValue(statement([job(), job({ id: "job-2", scheduledDate: "2026-11-11", clientPrice: 45 })]));
    mount(); await sheet();
    const check = screen.getByRole("region", { name: "Check 1 price before you send" });
    expect(within(check).getByRole("button", { name: /Lake House.*Nov 11, 2026.*Fixed price of \$45\.00, the same as your hourly rate/ })).toBeInTheDocument();
    expect(message()).toContain("*Total: $225.00* (2 cleanings)");
  });

  it("names what is still to happen in these dates, so the next invoice starts there", async () => {
    loadClientStatement.mockResolvedValue(statement([job(),
      job({ id: "later", scheduledDate: "2026-11-14", operationalStatus: "ASSIGNED" })], { today: "2026-11-12" }));
    mount(); await sheet();
    expect(screen.getByText("Still to happen in these dates, so for the next invoice: Lake House (Nov 14, 2026).")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /not in this invoice/ })).not.toBeInTheDocument();
  });

  it("names a house without an address but still charges it", async () => {
    loadClientStatement.mockResolvedValue(statement([job()], { houses: [{ ...properties[0], address: "" }] }));
    mount(); await sheet();
    expect(screen.getByText("No address on record: Lake House. The invoice shows only the name.")).toBeInTheDocument();
    expect(message()).toContain("*Total: $180.00*");
  });

  it("adds a note only for this invoice", async () => {
    mount(); await sheet();
    fireEvent.change(screen.getByLabelText("Note to the client"), { target: { value: "Thank you!" } });
    expect(within(await sheet()).getByText("Thank you!")).toBeInTheDocument();
    expect(message()).toMatch(/Thank you!\n\nExample Cleaning$/);
  });

  it("downloads the PDF on a computer and opens the share sheet on a phone", async () => {
    const saved = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn((file) => { saved.push(file); return "blob:statement"; }), revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    mount(); await sheet();
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    expect(click).toHaveBeenCalledOnce();
    expect(saved[0]).toMatchObject({ name: "invoice-example-client-2026-11-09.pdf", type: "application/pdf" });
    click.mockRestore();
  });

  it("shares the PDF on a phone, and closing the share sheet is not an error", async () => {
    vi.stubGlobal("matchMedia", (query) => ({ matches: query === "(pointer: coarse)", addEventListener() {}, removeEventListener() {} }));
    const share = vi.fn().mockRejectedValue(new DOMException("closed", "AbortError"));
    Object.assign(navigator, { canShare: () => true, share });
    mount(); await sheet();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send PDF" })); });
    expect(share.mock.calls[0][0].files[0].name).toBe("invoice-example-client-2026-11-09.pdf");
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
    expect(await screen.findByRole("alert")).toHaveTextContent("The invoice could not be prepared.");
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

describe("the company on the invoice", () => {
  const company = () => screen.getByRole("region", { name: "Your company" });

  it("invites the manager from the place the logo has on the sheet, and shows the invoice with it once saved", async () => {
    loadClientStatement.mockResolvedValue(statement([job()], { settings: noSettings }));
    prepareLogo.mockResolvedValue(logo);
    saveStatementSettings.mockImplementation(async (saved) => saved);
    mount();
    const paper = await sheet();
    // One invitation at a time: the card comes when there is something to fill in or to change.
    expect(screen.queryByRole("region", { name: "Your company" })).not.toBeInTheDocument();
    fireEvent.click(within(paper).getByRole("button", { name: "Add logo and name" }));
    const pick = within(company()).getByLabelText("Choose image");
    expect(pick).toHaveFocus();
    const file = new File(["x"], "logo.png", { type: "image/png" });
    fireEvent.change(pick, { target: { files: [file] } });
    expect(await within(company()).findByRole("img", { name: "Logo" })).toHaveAttribute("src", logo.data);
    fireEvent.change(within(company()).getByLabelText("Company name"), { target: { value: "Example Cleaning" } });
    fireEvent.change(within(company()).getByLabelText("How the client pays"), { target: { value: "Zelle: 619 555 0199" } });
    // The client's sheet only changes with what was saved.
    expect(within(paper).queryByRole("img")).not.toBeInTheDocument();
    fireEvent.click(within(company()).getByRole("button", { name: "Save" }));
    expect(await within(await sheet()).findByRole("img", { name: "Example Cleaning" })).toHaveAttribute("src", logo.data);
    expect(prepareLogo).toHaveBeenCalledExactlyOnceWith(file);
    expect(saveStatementSettings).toHaveBeenCalledExactlyOnceWith({ companyName: "Example Cleaning", howToPay: "Zelle: 619 555 0199", logo });
    expect(within(await sheet()).getByText("Zelle: 619 555 0199")).toBeInTheDocument();
    expect(within(await sheet()).queryByRole("button")).not.toBeInTheDocument();
    expect(within(company()).getByRole("button", { name: "Change" })).toHaveFocus();
  });

  it("goes back to the invitation on the sheet when nothing was filled in", async () => {
    loadClientStatement.mockResolvedValue(statement([job()], { settings: noSettings }));
    mount();
    fireEvent.click(within(await sheet()).getByRole("button", { name: "Add logo and name" }));
    fireEvent.click(within(company()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("region", { name: "Your company" })).not.toBeInTheDocument();
    expect(within(await sheet()).getByRole("button", { name: "Add logo and name" })).toHaveFocus();
  });

  it("says why a picture cannot be used and keeps the logo it had", async () => {
    loadClientStatement.mockResolvedValue(statement([job()], { settings: { ...settings, logo } }));
    prepareLogo.mockRejectedValueOnce(Object.assign(new Error(), { code: "logo-blank" })).mockRejectedValueOnce(new Error("other"));
    mount(); await sheet();
    fireEvent.click(within(company()).getByRole("button", { name: "Change" }));
    const pick = () => fireEvent.change(within(company()).getByLabelText("Change image"), { target: { files: [new File(["x"], "a.png")] } });
    pick();
    expect(await within(company()).findByRole("alert")).toHaveTextContent("This image does not show on white paper.");
    pick();
    await waitFor(() => expect(within(company()).getByRole("alert")).toHaveTextContent("This image could not be opened."));
    expect(within(company()).getByRole("img", { name: "Logo" })).toHaveAttribute("src", logo.data);
  });

  it("removes the logo, and keeps everything typed when saving fails", async () => {
    loadClientStatement.mockResolvedValue(statement([job()], { settings: { ...settings, logo } }));
    saveStatementSettings.mockRejectedValueOnce(new Error("offline")).mockImplementation(async (saved) => saved);
    mount(); await sheet();
    fireEvent.click(within(company()).getByRole("button", { name: "Change" }));
    fireEvent.click(within(company()).getByRole("button", { name: "Remove logo" }));
    fireEvent.change(within(company()).getByLabelText("Company name"), { target: { value: "New Name" } });
    fireEvent.click(within(company()).getByRole("button", { name: "Save" }));
    expect(await within(company()).findByRole("alert")).toHaveTextContent("Could not save.");
    expect(within(company()).getByLabelText("Company name")).toHaveValue("New Name");
    fireEvent.click(within(company()).getByRole("button", { name: "Save" }));
    expect(await within(await sheet()).findByText("New Name")).toBeInTheDocument();
    expect(saveStatementSettings).toHaveBeenLastCalledWith({ companyName: "New Name", howToPay: "Zelle: 619 555 0199", logo: null });
  });

  it("gives up the change without touching the invoice, and can be filled in before there is anything to charge", async () => {
    loadClientStatement.mockResolvedValue(statement([]));
    mount();
    await screen.findByText("No completed jobs for this client in these dates.");
    fireEvent.click(within(company()).getByRole("button", { name: "Change" }));
    fireEvent.change(within(company()).getByLabelText("Company name"), { target: { value: "Other" } });
    fireEvent.click(within(company()).getByRole("button", { name: "Cancel" }));
    expect(within(company()).getByText("Example Cleaning")).toBeInTheDocument();
    expect(saveStatementSettings).not.toHaveBeenCalled();
  });
});

describe("the day the client pays", () => {
  const day = () => screen.getByLabelText("Payment day");

  it("starts from the client's own day and keeps the one chosen now for the next invoices", async () => {
    loadClientStatement.mockResolvedValue(statement([job()], { paymentWeekday: 2 }));
    saveClientPaymentWeekday.mockResolvedValue();
    mount();
    // 2026-11-17 is a Tuesday: a client who pays on Tuesdays is due today.
    expect(within(await sheet()).getByText("Tuesday, Nov 17, 2026")).toBeInTheDocument();
    fireEvent.change(day(), { target: { value: "5" } });
    expect(within(await sheet()).getByText("Friday, Nov 20, 2026")).toBeInTheDocument();
    expect(message()).toContain("Due date: Friday, Nov 20, 2026");
    await waitFor(() => expect(saveClientPaymentWeekday).toHaveBeenCalledExactlyOnceWith("client-a", 5));
    expect(screen.getByText("Kept for this client's next invoices.")).toBeInTheDocument();
    fireEvent.change(day(), { target: { value: "" } });
    await waitFor(() => expect(saveClientPaymentWeekday).toHaveBeenLastCalledWith("client-a", null));
    expect(within(await sheet()).queryByText("Due date")).not.toBeInTheDocument();
  });

  it("uses another date only this time", async () => {
    loadClientStatement.mockResolvedValue(statement([job()], { paymentWeekday: 5 }));
    mount(); await sheet();
    fireEvent.change(day(), { target: { value: "once" } });
    expect(screen.getByLabelText("Due date")).toHaveValue("2026-11-20");
    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2026-12-01" } });
    expect(within(await sheet()).getByText("Tuesday, Dec 1, 2026")).toBeInTheDocument();
    expect(saveClientPaymentWeekday).not.toHaveBeenCalled();
  });

  it("starts another date a week from today, and sends nothing while the field has no day to pay", async () => {
    mount();
    const paper = await sheet();
    fireEvent.change(day(), { target: { value: "once" } });
    const date = screen.getByLabelText("Due date");
    expect(date).toHaveValue("2026-11-24");
    for (const value of ["", "2026-11-16", "20260-11-24"]) {
      fireEvent.change(date, { target: { value } });
      expect(screen.getByRole("alert")).toHaveTextContent("Choose today or a later date.");
      expect(within(paper).queryByText("Due date")).not.toBeInTheDocument();
      expect(screen.getByText("Check the due date")).toBeInTheDocument();
      expect(sendingIsOff()).toEqual([true, true, true]);
    }
    fireEvent.change(date, { target: { value: "2026-11-17" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(message()).toContain("Due date: Tuesday, Nov 17, 2026");
    expect(sendingIsOff()).toEqual([false, false, false]);
  });

  it("says the day is kept only once it is", async () => {
    let answer;
    saveClientPaymentWeekday.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    mount(); await sheet();
    fireEvent.change(day(), { target: { value: "5" } });
    expect(screen.getByText("Saving for the next invoices…")).toBeInTheDocument();
    expect(screen.queryByText("Kept for this client's next invoices.")).not.toBeInTheDocument();
    await waitFor(() => expect(saveClientPaymentWeekday).toHaveBeenCalledOnce());
    answer();
    expect(await screen.findByText("Kept for this client's next invoices.")).toBeInTheDocument();
  });

  it("says when the day could not be kept, and still puts it on this invoice", async () => {
    saveClientPaymentWeekday.mockRejectedValue(new Error("offline"));
    mount(); await sheet();
    fireEvent.change(day(), { target: { value: "5" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be kept for the next ones");
    expect(within(await sheet()).getByText("Friday, Nov 20, 2026")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    await waitFor(() => expect(loadClientStatement).toHaveBeenCalledTimes(2));
    await sheet();
    expect(day()).toHaveValue("5");
    expect(screen.getByRole("alert")).toHaveTextContent("could not be kept for the next ones");
  });

  it("compares the day chosen before a job was opened with the one the client has", async () => {
    loadClientStatement.mockResolvedValue(statement([job()], { paymentWeekday: 2 }));
    mount({ statement: { clientId: "client-a", clientName: "Example Client", period, due: { weekday: 5 } } });
    await sheet();
    expect(screen.queryByText("Kept for this client's next invoices.")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("could not be kept for the next ones");
  });
});

describe("an extra charge on the invoice", () => {
  const withFee = () => statement([job({ billing: { additionalFees: [{ id: "fee-1", amountCents: 4000, reason: "Extra dirty" }] } }),
    job({ id: "job-2", scheduledDate: "2026-11-12" })]);

  it("goes to the job it belongs to and appears on the sheet without the screen starting over", async () => {
    loadClientStatement.mockResolvedValueOnce(statement([job(), job({ id: "job-2", scheduledDate: "2026-11-12" })])).mockResolvedValue(withFee());
    addAdditionalFee.mockResolvedValue();
    mount(); await sheet();
    fireEvent.change(screen.getByLabelText("Note to the client"), { target: { value: "Thank you!" } });
    fireEvent.click(screen.getByRole("button", { name: "Add extra charge" }));
    fireEvent.change(screen.getByLabelText("Job"), { target: { value: "job-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add charge" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an amount above zero.");
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Reason (optional)"), { target: { value: "Extra dirty" } });
    fireEvent.click(screen.getByRole("button", { name: "Add charge" }));
    expect(await within(await sheet()).findByText("Additional Cleaning Fee: Extra dirty")).toBeInTheDocument();
    expect(addAdditionalFee).toHaveBeenCalledExactlyOnceWith("job-1", { id: expect.any(String), amountCents: 4000, reason: "Extra dirty" });
    await waitFor(() => expect(message()).toContain("*Total: $400.00*"));
    expect(within(await sheet()).getByText("Thank you!")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add charge" })).not.toBeInTheDocument();
  });

  it("is removed from here, and stays with a reason to try again when that fails", async () => {
    loadClientStatement.mockResolvedValueOnce(withFee()).mockResolvedValueOnce(withFee()).mockResolvedValue(statement());
    removeAdditionalFee.mockRejectedValueOnce(new Error("offline")).mockResolvedValue();
    mount(); await sheet();
    const remove = () => fireEvent.click(screen.getByRole("button", { name: /Remove.*\$40\.00/ }));
    remove();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save.");
    await waitFor(() => expect(screen.getByRole("button", { name: /Remove/ })).toBeEnabled());
    remove();
    await waitFor(() => expect(screen.queryByText("Additional Cleaning Fee: Extra dirty")).not.toBeInTheDocument());
    expect(removeAdditionalFee).toHaveBeenLastCalledWith("job-1", "fee-1");
  });

  it("does not call a removal that worked a failure when only its answer was lost, nor closes a charge being typed", async () => {
    loadClientStatement.mockResolvedValueOnce(withFee()).mockResolvedValue(statement());
    removeAdditionalFee.mockRejectedValue(new Error("offline"));
    mount(); await sheet();
    fireEvent.click(screen.getByRole("button", { name: "Add extra charge" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: /Remove.*\$40\.00/ }));
    await waitFor(() => expect(screen.queryByText("Additional Cleaning Fee: Extra dirty")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Add charge" })).toBeEnabled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Amount")).toHaveValue(15);
  });

  it("sends nothing while a charge is unfinished, being saved or still missing from the total", async () => {
    let saved;
    let read;
    loadClientStatement.mockResolvedValueOnce(statement()).mockReturnValue(new Promise((resolve) => { read = resolve; }));
    addAdditionalFee.mockReturnValue(new Promise((resolve) => { saved = resolve; }));
    mount(); await sheet();
    expect(sendingIsOff()).toEqual([false, false, false]);
    fireEvent.click(screen.getByRole("button", { name: "Add extra charge" }));
    expect(sendingIsOff()).toEqual([true, true, true]);
    expect(screen.getByText("Finish or cancel the extra charge")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Add charge" }));
    expect(screen.getByText("Updating the total…")).toBeInTheDocument();
    await act(async () => { saved(); });
    await waitFor(() => expect(loadClientStatement).toHaveBeenCalledTimes(2));
    expect(sendingIsOff()).toEqual([true, true, true]);
    // Other dates would bring other jobs under a charge that is still on its way.
    expect(screen.getByRole("button", { name: "Previous week" })).toBeDisabled();
    await act(async () => { read(statement([job({ billing: { additionalFees: [{ id: "fee-1", amountCents: 4000, reason: "" }] } })])); });
    expect(message()).toContain("*Total: $220.00*");
    expect(sendingIsOff()).toEqual([false, false, false]);
    expect(screen.getByRole("button", { name: "Previous week" })).toBeEnabled();
  });

  it("shows the charge that was saved when only the answer was lost, without asking for it again", async () => {
    let stored;
    addAdditionalFee.mockImplementation(async (_jobId, fee) => { stored = fee; throw new Error("offline"); });
    loadClientStatement.mockResolvedValueOnce(statement())
      .mockImplementation(async () => statement([job({ billing: { additionalFees: [stored] } })]));
    mount(); await sheet();
    fireEvent.click(screen.getByRole("button", { name: "Add extra charge" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Add charge" }));
    await waitFor(() => expect(message()).toContain("*Total: $220.00*"));
    expect(screen.queryByRole("button", { name: "Add charge" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the charge typed without a connection, and sends nothing until the jobs are read again", async () => {
    addAdditionalFee.mockRejectedValue(new Error("offline"));
    loadClientStatement.mockResolvedValueOnce(statement()).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(statement());
    mount(); await sheet();
    fireEvent.click(screen.getByRole("button", { name: "Add extra charge" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Add charge" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save.");
    expect(screen.getByLabelText("Amount")).toHaveValue(40);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Unable to refresh. This is the last information loaded.");
    expect(screen.getByRole("button", { name: "Send on WhatsApp" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(message()).toContain("*Total: $180.00*"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps what was typed when it could not be saved, and sends the same charge again", async () => {
    addAdditionalFee.mockRejectedValueOnce(new Error("offline")).mockResolvedValue();
    mount(); await sheet();
    fireEvent.click(screen.getByRole("button", { name: "Add extra charge" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "25.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Add charge" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save.");
    fireEvent.click(screen.getByRole("button", { name: "Add charge" }));
    await waitFor(() => expect(addAdditionalFee).toHaveBeenCalledTimes(2));
    const [first, second] = addAdditionalFee.mock.calls;
    expect(second).toEqual(first);
    expect(first[1]).toMatchObject({ amountCents: 2550, reason: "" });
  });
});
