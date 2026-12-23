import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { houses } from "./scheduleFixtures.js";
import { PasteSchedulePage } from "./PasteSchedulePage.jsx";
import { schedulePasteLanguages, schedulePasteMessage } from "./schedulePasteMessages.js";

const service = vi.hoisted(() => ({ archiveJob: vi.fn(), createJob: vi.fn(), getServicePeriodJobs: vi.fn() }));
vi.mock("../jobs/jobService.js", () => service);

const agenda = (jobs = []) => ({ jobs, coverage: { truncated: false } });
const callbacks = { onBack: vi.fn(), onOpenJob: vi.fn() };
const priced = houses.map((house) => (house.id === "beach" ? { ...house, defaultClientPrice: 150, defaultCleanerPrice: 90 } : house));

function open(props = {}) {
  return render(<TranslationProvider><PasteSchedulePage properties={priced} actorUid="manager-1" {...callbacks} {...props} /></TranslationProvider>);
}
const field = () => screen.getByRole("textbox", { name: "Message or list" });
const type = (text) => fireEvent.change(field(), { target: { value: text } });
const row = (name) => screen.getByRole("listitem", { name: new RegExp(name) });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 22, 9) });
  vi.clearAllMocks();
  service.getServicePeriodJobs.mockResolvedValue(agenda());
  service.createJob.mockImplementation(async (job) => ({ ...job, id: `new-${job.propertyId}`, operationalStatus: "UNASSIGNED" }));
  service.archiveJob.mockResolvedValue({});
  return () => vi.useRealTimers();
});

it("has the same texts in the three languages", () => {
  const keys = Object.keys(schedulePasteLanguages.en).sort();
  for (const language of ["pt", "es"]) {
    expect(Object.keys(schedulePasteLanguages[language]).sort()).toEqual(keys);
    for (const key of keys) {
      const slots = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
      expect(slots(schedulePasteLanguages[language][key]), key).toEqual(slots(schedulePasteLanguages.en[key]));
    }
  }
});

describe("reading", () => {
  it("explains what can be pasted while the field is empty", () => {
    open();
    expect(screen.getByRole("heading", { name: "Paste schedule" })).toBeVisible();
    expect(screen.getByText("A WhatsApp message")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Create/ })).not.toBeInTheDocument();
  });

  it("shows house, day with weekday, time, type, team and prices of each service", async () => {
    open();
    type("Beach House 28/12, 2 cleaners\nCasa Verde Dec 29 9am deep clean");
    const beach = row("Beach House");
    expect(beach).toHaveTextContent("Mon, Dec 28");
    expect(beach).toHaveTextContent("11:00 AM (suggested)");
    expect(beach).toHaveTextContent("2 cleaners");
    expect(beach).toHaveTextContent("Client $150.00 · Cleaner $90.00");
    expect(row("Casa Verde")).toHaveTextContent("Deep cleaning");
    // A price nobody saved is never shown as zero.
    expect(row("Casa Verde")).toHaveTextContent("Client not set · Cleaner not set");
    expect(await screen.findByRole("button", { name: "Create 2 services" })).toBeEnabled();
  });

  it("does not end a sentence twice after an abbreviated month", () => {
    expect(schedulePasteMessage("pt", "nextDay", { date: "seg, 28 de dez." })).toBe("Esta casa também tem serviço em seg, 28 de dez.");
    expect(schedulePasteMessage("pt", "checking")).toBe("Conferindo a agenda…");
  });

  it("brings the fields into view when they open behind the create bar", () => {
    Element.prototype.scrollIntoView = vi.fn();
    try {
      open();
      type("Beach House 28/12 11h");
      fireEvent.click(screen.getByRole("button", { name: "Edit Beach House" }));
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it("says when nothing was found and how to write it", () => {
    open();
    type("bom dia!");
    expect(screen.getByText("No service was found in this text.")).toBeVisible();
  });

  it("lists the lines it did not use", () => {
    open();
    type("Hi Gabi!\nBeach House 28/12");
    fireEvent.click(screen.getByText("1 line not used"));
    expect(screen.getByText("Hi Gabi!")).toBeVisible();
  });

  it("does not offer to create before the schedule was checked", async () => {
    let answer;
    service.getServicePeriodJobs.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    open();
    type("Beach House 28/12");
    expect(screen.getByRole("button", { name: "Checking the schedule…" })).toBeDisabled();
    await waitFor(() => expect(service.getServicePeriodJobs).toHaveBeenCalled());
    await act(async () => answer(agenda()));
    expect(screen.getByRole("button", { name: "Create 1 service" })).toBeEnabled();
  });
});

describe("answering", () => {
  it("offers the possible houses as buttons and uses the answer", async () => {
    open();
    type("Loft 28/12");
    fireEvent.click(within(row("Loft")).getByRole("button", { name: "Loft 2" }));
    expect(row("Loft 2")).toBeVisible();
    expect(await screen.findByRole("button", { name: "Create 1 service" })).toBeEnabled();
  });

  it("lets her pick an unknown house from the list", () => {
    open();
    type("Chalé azul 28/12");
    const unknown = row("Chalé azul");
    expect(unknown).toHaveTextContent("Which house is “Chalé azul”?");
    fireEvent.change(within(unknown).getByRole("combobox"), { target: { value: "sunset" } });
    expect(row("Sunset Villa")).toBeVisible();
  });

  it("asks once what 05/01 means", () => {
    open();
    type("Beach House 05/01\nCasa Verde 06/01");
    fireEvent.click(within(row("Beach House")).getByRole("button", { name: /Jan 5/ }));
    expect(row("Beach House")).toHaveTextContent("Tue, Jan 5, 2027");
    expect(row("Casa Verde")).toHaveTextContent("Wed, Jan 6, 2027");
  });

  it("offers both days of next Friday and a field when there is no day", () => {
    open();
    type("Beach House next Friday\nCasa Verde 11am");
    fireEvent.click(within(row("Beach House")).getByRole("button", { name: /Jan 1/ }));
    expect(row("Beach House")).toHaveTextContent("Fri, Jan 1, 2027");
    fireEvent.change(within(row("Casa Verde")).getByLabelText("Which day?"), { target: { value: "2026-12-30" } });
    expect(row("Casa Verde")).toHaveTextContent("Wed, Dec 30");
  });

  it("corrects a row in place", async () => {
    open();
    type("Beach House 28/12");
    fireEvent.click(within(row("Beach House")).getByRole("button", { name: "Edit Beach House" }));
    fireEvent.change(within(row("Beach House")).getByLabelText("Scheduled time"), { target: { value: "09:30" } });
    expect(row("Beach House")).toHaveTextContent("9:30 AM");
    fireEvent.click(await screen.findByRole("button", { name: "Create 1 service" }));
    await waitFor(() => expect(service.createJob).toHaveBeenCalledWith(expect.objectContaining({ propertyId: "beach", scheduledStart: "09:30", notes: "" })));
  });
});

describe("what is already scheduled", () => {
  const existing = { id: "job-9", propertyId: "beach", scheduledDate: "2026-12-28", scheduledStart: "09:00", operationalStatus: "ASSIGNED" };

  it("is left out, with a way to open it", async () => {
    service.getServicePeriodJobs.mockResolvedValue(agenda([existing]));
    open();
    type("Beach House 28/12 11am");
    expect(await within(row("Beach House")).findByText("Already scheduled")).toBeVisible();
    expect(row("Beach House")).toHaveTextContent("It is scheduled for 9:00 AM.");
    expect(within(row("Beach House")).getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Mark what to create" })).toBeDisabled();
    fireEvent.click(within(row("Beach House")).getByRole("button", { name: "Open service" }));
    expect(callbacks.onOpenJob).toHaveBeenCalledExactlyOnceWith(existing);
  });

  it("is not guessed when the schedule cannot be read", async () => {
    service.getServicePeriodJobs.mockRejectedValue(new Error("offline"));
    open();
    type("Beach House 28/12");
    expect(await screen.findByText(/could not be checked/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Create/ })).not.toBeInTheDocument();
    service.getServicePeriodJobs.mockResolvedValue(agenda());
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Create 1 service" })).toBeEnabled();
  });
});

describe("creating", () => {
  it("creates, says nobody was notified, and leads to the next step", async () => {
    open();
    type("Beach House 28/12\nLoft 2 29/12");
    fireEvent.click(await screen.findByRole("button", { name: "Create 2 services" }));
    expect(await screen.findByRole("heading", { name: "2 services created" })).toBeVisible();
    expect(screen.getByText("No cleaner was notified. 2 services still need a cleaner.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Open Loft 2" }));
    expect(callbacks.onOpenJob).toHaveBeenLastCalledWith(expect.objectContaining({ id: "new-loft2" }));
    fireEvent.click(screen.getByRole("button", { name: "Choose cleaners" }));
    expect(callbacks.onOpenJob).toHaveBeenLastCalledWith(expect.objectContaining({ id: "new-beach" }));
  });

  it("shows the result from the top, also when the list was scrolled", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    try {
      open();
      type("Beach House 28/12");
      fireEvent.click(await screen.findByRole("button", { name: "Create 1 service" }));
      const title = await screen.findByRole("heading", { name: "1 service created" });
      expect(title).toHaveFocus();
      expect(Element.prototype.scrollIntoView.mock.contexts).toContain(title);
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it("keeps the created services for the way back and leads to the next one without a cleaner", async () => {
    const draft = { current: null };
    const first = open({ draft });
    type("Beach House 28/12\nLoft 2 29/12");
    fireEvent.click(await screen.findByRole("button", { name: "Create 2 services" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Beach House" }));
    first.unmount();

    const [beach, loft] = await Promise.all(service.createJob.mock.results.map(({ value }) => value));
    service.getServicePeriodJobs.mockResolvedValue(agenda([{ ...beach, operationalStatus: "ASSIGNED" }, loft]));
    open({ draft });
    expect(screen.getByRole("heading", { name: "2 services created" })).toBeVisible();
    expect(await screen.findByText("Assigned")).toBeVisible();
    expect(screen.getByText("1 service still needs a cleaner.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    callbacks.onOpenJob.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Choose cleaners" }));
    expect(callbacks.onOpenJob).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "new-loft2" }));
  });

  it("starts another text after everything was created", async () => {
    open();
    type("Beach House 28/12");
    fireEvent.click(await screen.findByRole("button", { name: "Create 1 service" }));
    fireEvent.click(await screen.findByRole("button", { name: "Paste another text" }));
    expect(field()).toHaveValue("");
  });

  it("can be undone at once", async () => {
    open();
    type("Beach House 28/12");
    fireEvent.click(await screen.findByRole("button", { name: "Create 1 service" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone. The services left the schedule.")).toBeVisible();
    expect(service.archiveJob).toHaveBeenCalledExactlyOnceWith("new-beach", "manager-1", { reason: "MISTAKE_OR_DUPLICATE" });
    expect(row("Beach House")).toBeVisible();
  });

  it("goes back to what still needs attention", async () => {
    open();
    type("Beach House 28/12\nLoft 29/12");
    fireEvent.click(await screen.findByRole("button", { name: "Create 1 service" }));
    expect(await screen.findByText("1 other in the text was not created.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Back to the list" }));
    expect(within(row("Beach House")).getByText("Already scheduled")).toBeVisible();
    expect(within(row("Loft")).getByRole("button", { name: "Loft 1" })).toBeVisible();
  });
});

describe("pasting", () => {
  const paste = (target, plain, html = "") => fireEvent.paste(target, { clipboardData: { getData: (kind) => (kind === "text/html" ? html : plain) } });

  it("accepts Cmd+V anywhere on the screen, but leaves other fields alone", () => {
    open();
    paste(document.body, "Beach House 28/12");
    expect(field()).toHaveValue("Beach House 28/12");
    fireEvent.click(within(row("Beach House")).getByRole("button", { name: "Edit Beach House" }));
    paste(within(row("Beach House")).getByLabelText("Scheduled time"), "Loft 2 29/12");
    expect(field()).toHaveValue("Beach House 28/12");
  });

  it("adds a second paste below the first", () => {
    open();
    paste(document.body, "Beach House 28/12");
    paste(document.body, "Loft 2 29/12");
    expect(field()).toHaveValue("Beach House 28/12\nLoft 2 29/12");
  });

  it("pastes from the button, or says how to do it when the browser refuses", async () => {
    const readText = vi.fn().mockResolvedValue("Beach House 28/12");
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { readText } }));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Paste" }));
    await waitFor(() => expect(field()).toHaveValue("Beach House 28/12"));
    readText.mockRejectedValue(new Error("denied"));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(screen.getByRole("button", { name: "Paste" }));
    expect(await screen.findByText(/Tap the field and paste there/)).toBeVisible();
    vi.unstubAllGlobals();
  });
});
