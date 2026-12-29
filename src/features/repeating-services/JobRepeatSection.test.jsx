import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { JobRepeatSection } from "./JobRepeatSection.jsx";
import {
  archiveRepeatedJobs, assignCleanerToRepeat, createRepeatedJobs, endRepeat, getCleanerDaysFrom, getPropertyJobsFrom,
} from "./repeatService.js";

vi.mock("./repeatService.js", () => ({
  archiveRepeatedJobs: vi.fn(), assignCleanerToRepeat: vi.fn(), createRepeatedJobs: vi.fn(), endRepeat: vi.fn(),
  getCleanerDaysFrom: vi.fn(), getPropertyJobsFrom: vi.fn(),
}));
vi.mock("../cleaners/cleanerService.js", () => ({ getCleanerNamesById: vi.fn(async (ids) => Object.fromEntries(ids.map((id) => [id, id === "ana" ? "Ana Sample" : "Bia Sample"]))) }));

const rule = { frequency: "WEEKLY", weekdays: [2] };
const service = (id, scheduledDate, extra = {}) => ({
  id, scheduledDate, scheduledStart: "11:00", propertyId: "house", propertyName: "Sample house", clientName: "Sample client", serviceType: "STANDARD",
  clientPrice: 180, cleanerPayout: 90, notes: "Keys at the door", schemaVersion: 2, operationalStatus: "UNASSIGNED", assignedCleanerIds: [],
  repeat: { ...rule, seriesId: "w1" }, ...extra,
});
const taken = (...assignedCleanerIds) => ({ operationalStatus: "ASSIGNED", assignedCleanerIds });
const ana = { id: "ana", name: "Ana Sample" };
const settle = () => act(() => vi.advanceTimersByTimeAsync(400));
const press = async (name) => { fireEvent.click(screen.getByRole("button", { name })); await settle(); };
const group = (name) => screen.getByRole("group", { name });
let house;

function show(job = house[0], props = {}) {
  const onChange = vi.fn();
  const onOpenJob = vi.fn();
  const section = (changes = {}) => <TranslationProvider><JobRepeatSection job={job} cleaners={[]} currentUid="manager" onOpenJob={onOpenJob} onChange={onChange} {...props} {...changes} /></TranslationProvider>;
  const view = render(section());
  return { onChange, onOpenJob, update: async (changes) => { view.rerender(section(changes)); await settle(); } };
}
const open = async (...args) => { const view = show(...args); await settle(); fireEvent.click(screen.getByText("Repeats", { selector: "summary > *" })); return view; };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-26T18:00:00Z"));
  vi.clearAllMocks();
  house = [
    service("w1", "2026-12-29"), service("w2", "2027-01-05"), service("w3", "2027-01-12"), service("w4", "2027-01-19"),
    service("w5", "2027-01-26", { repeat: { ...rule, seriesId: "w1", endsOn: "2027-01-26" } }), service("other", "2027-02-02", { repeat: null }),
  ];
  getPropertyJobsFrom.mockImplementation(async () => ({ jobs: house, isPartial: false }));
  getCleanerDaysFrom.mockResolvedValue({ blocks: [], jobs: [], isPartial: false });
  createRepeatedJobs.mockImplementation(async (_input, { dates }) => dates.map((scheduledDate) => ({ id: scheduledDate, scheduledDate })));
  assignCleanerToRepeat.mockImplementation(async (_id, ids) => ids);
});
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

describe("a service that does not repeat yet", () => {
  const single = () => service("one", "2026-12-29", { ...taken("ana"), repeat: undefined });
  beforeEach(() => { house = [single()]; });

  it("stays closed and reads nothing", async () => {
    show(single());
    await settle();
    expect(screen.getByRole("group", { name: "" })).not.toHaveAttribute("open");
    expect(screen.getByText("Does not repeat", { selector: "summary > *" })).toBeInTheDocument();
    expect(getPropertyJobsFrom).not.toHaveBeenCalled();
  });

  it("becomes the first of a repetition: the next ones copy it, without its cleaner", async () => {
    const { onChange } = await open(single());
    fireEvent.change(screen.getByLabelText("Repeat"), { target: { value: "WEEKLY" } });
    await settle();
    expect(screen.getByText(/New jobs copy this one/)).toBeVisible();
    expect(within(group("Days of the repetition")).queryByRole("button", { name: "Tuesday, December 29, 2026" })).not.toBeInTheDocument();
    await press("Create 8 jobs");
    const [input, options] = createRepeatedJobs.mock.calls[0];
    expect(input).toMatchObject({ propertyId: "house", scheduledStart: "11:00", clientPrice: 180, cleanerPayout: 90, notes: "Keys at the door" });
    expect(input).not.toHaveProperty("assignedCleanerIds");
    expect(options).toMatchObject({ rule, start: { id: "one" } });
    expect(options.dates[0]).toBe("2027-01-05");
    expect(onChange).toHaveBeenCalledWith({ deletedIds: [] });
    expect(screen.getByRole("status")).toHaveTextContent("8 jobs created.");
  });

  it("offers nothing on a deleted one", () => {
    show({ ...single(), archivedAt: "x" });
    expect(screen.queryByText("Repeats")).not.toBeInTheDocument();
  });
});

describe("a service of a repetition", () => {
  it("says the rule at a glance, and inside how far it goes and what comes next", async () => {
    const { onOpenJob } = await open();
    expect(getPropertyJobsFrom).toHaveBeenCalledWith("house", "2026-12-26");
    expect(screen.getByText("Every Tuesday", { selector: "summary > *" })).toBeVisible();
    expect(screen.getByText("This repetition goes until Jan 26, 2027.")).toBeVisible();
    const next = () => screen.getAllByRole("button", { name: /Jan \d+/ });
    expect(next()).toHaveLength(3);
    await press("See all 4");
    expect(next()).toHaveLength(4);
    fireEvent.click(next()[0]);
    expect(onOpenJob).toHaveBeenCalledWith(house[1]);
  });

  it("asks for more dates near the end, without being opened", async () => {
    vi.setSystemTime(new Date("2027-01-13T18:00:00Z"));
    show();
    await settle();
    expect(screen.getByText("This repetition ends on Jan 26, 2027. Create more dates or stop repeating.")).toBeVisible();
    expect(screen.getByRole("group", { name: "" })).toHaveAttribute("open");
  });

  it("comes into view when Home sent her here, and only then", async () => {
    const scrolled = Element.prototype.scrollIntoView = vi.fn(); // jsdom has none
    show();
    await settle();
    expect(scrolled).not.toHaveBeenCalled();
    cleanup();
    show(house[0], { isRequested: true });
    await settle();
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "start" });
    expect(screen.getByRole("group", { name: "" })).toHaveAttribute("open");
    delete Element.prototype.scrollIntoView;
  });

  it("continues where it stops, with the last service as the model", async () => {
    house[4] = { ...house[4], scheduledStart: "09:00", clientPrice: 200 };
    const { onChange } = await open();
    await press("Create more dates");
    expect(screen.getByRole("heading", { name: "Create more dates" })).toBeVisible();
    expect(screen.getByText(/New jobs copy the last one/)).toBeVisible();
    // The house already has a service on February 2.
    expect(within(group("Days of the repetition")).getByRole("button", { name: "Tuesday, February 2, 2027, already has a job" })).toHaveAttribute("aria-pressed", "false");
    await press("Create 7 jobs");
    const [input, options] = createRepeatedJobs.mock.calls[0];
    expect(input).toMatchObject({ scheduledStart: "09:00", clientPrice: 200 });
    expect(options).toMatchObject({ rule, end: { seriesId: "w1", ids: ["w5"] } });
    expect(options.rule).not.toHaveProperty("endsOn");
    expect(options.dates[0]).toBe("2027-02-09");
    expect(onChange).toHaveBeenCalledWith({ deletedIds: [] });
    expect(getPropertyJobsFrom.mock.calls.at(-1)).toEqual(["house", "2026-12-26"]);
    expect(screen.queryByRole("group", { name: "Days of the repetition" })).not.toBeInTheDocument();
  });

  it("reads it again when another screen was faster", async () => {
    await open();
    await press("Create more dates");
    createRepeatedJobs.mockRejectedValue({ code: "repeat-changed" });
    const reads = getPropertyJobsFrom.mock.calls.length;
    await press("Create 7 jobs");
    expect(screen.getByRole("alert")).toHaveTextContent("The schedule changed while you were here.");
    expect(getPropertyJobsFrom.mock.calls.length).toBeGreaterThan(reads + 1);
    await press("Cancel");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create more dates" })).toBeVisible();
  });

  it("says that a stopped one was stopped, and can start it again", async () => {
    house[4] = service("w5", "2027-01-26");
    await open();
    expect(screen.getByText("This repetition was stopped. The app no longer asks for more dates.")).toBeVisible();
    await press("Repeat again");
    expect(screen.getByRole("heading", { name: "Repeat again" })).toBeVisible();
    await press("Create 7 jobs");
    expect(createRepeatedJobs.mock.calls[0][1].end).toEqual({ seriesId: "w1", ids: [] });
  });

  it("offers to read again when the dates could not be read", async () => {
    getPropertyJobsFrom.mockRejectedValueOnce(new Error("offline"));
    await open();
    expect(screen.getByRole("alert")).toHaveTextContent("The other dates could not be read.");
    expect(screen.queryByRole("button", { name: "Stop repeating" })).not.toBeInTheDocument();
    await press("Retry");
    expect(screen.getByRole("button", { name: "Stop repeating" })).toBeVisible();
  });
});

describe("the same cleaner on the next ones", () => {
  beforeEach(() => {
    house[0] = service("w1", "2026-12-29", taken("ana"));
    house[2] = service("w3", "2027-01-12", taken("bia"));
  });

  it("comes up right after she is assigned, only for the services that still need one", async () => {
    const { update } = show(service("w1", "2026-12-29"));
    await settle();
    expect(screen.queryByRole("button", { name: /Put/ })).not.toBeInTheDocument();
    await update({ job: house[0], cleaners: [ana] });
    expect(screen.getByRole("group", { name: "" })).toHaveAttribute("open");
    expect(screen.getByText("3 of the next jobs still need a cleaner.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Put Ana Sample on them too" })).toBeVisible();
  });

  it("leaves out her days off, warns about other services, and assigns the marked ones together", async () => {
    getCleanerDaysFrom.mockResolvedValue({
      blocks: [{ cleanerId: "ana", startDate: "2027-01-18", endDate: "2027-01-20" }], isPartial: false,
      jobs: [service("elsewhere", "2027-01-26", taken("ana"))],
    });
    const { onChange } = show(house[0], { cleaners: [ana] });
    await settle();
    await press("Put Ana Sample on them too");
    expect(getCleanerDaysFrom).toHaveBeenCalledWith("ana", "2027-01-05");
    expect(screen.getByRole("heading", { name: "Ana Sample on the next jobs" })).toBeVisible();
    const days = within(group("Days for Ana Sample"));
    expect(days.getByRole("button", { name: "Tuesday, January 19, 2027, unavailable" })).toHaveAttribute("aria-pressed", "false");
    expect(days.getByRole("button", { name: "Tuesday, January 26, 2027, has another job" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Ana Sample is unavailable on one of these days, so it is left out.")).toBeVisible();
    expect(screen.getByText("Ana Sample has another job on one of these days. Check the time.")).toBeVisible();
    await press("Assign Ana Sample to 2 jobs");
    expect(assignCleanerToRepeat).toHaveBeenCalledExactlyOnceWith("ana", ["w2", "w5"]);
    expect(onChange).toHaveBeenCalledWith({ deletedIds: [] });
    expect(screen.getByRole("status")).toHaveTextContent("Ana Sample is now on 2 more jobs.");
  });

  it("lets her choose the days even when the schedule could not be checked", async () => {
    getCleanerDaysFrom.mockRejectedValue(new Error("offline"));
    show(house[0], { cleaners: [ana] });
    await settle();
    await press("Put Ana Sample on them too");
    expect(screen.getByText(/Ana Sample's schedule could not be checked/)).toBeVisible();
    fireEvent.click(within(group("Days for Ana Sample")).getByRole("button", { name: "Tuesday, January 5, 2027" }));
    expect(screen.getByRole("button", { name: "Assign Ana Sample to 2 jobs" })).toBeEnabled();
  });

  it("assigns nobody when something changed, and shows the services as they are now", async () => {
    show(house[0], { cleaners: [ana] });
    await settle();
    await press("Put Ana Sample on them too");
    assignCleanerToRepeat.mockRejectedValue({ code: "repeat-changed" });
    house[1] = service("w2", "2027-01-05", taken("bia"));
    await press("Assign Ana Sample to 3 jobs");
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing was assigned.");
    expect(within(group("Days for Ana Sample")).queryByRole("button", { name: "Tuesday, January 5, 2027" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Assign Ana Sample to 2 jobs" })).toBeEnabled();
  });

  it("asks nothing when everyone is in place", async () => {
    house = house.map((job) => ({ ...job, ...taken("ana") }));
    show(house[0], { cleaners: [ana] });
    await settle();
    expect(screen.queryByText(/still need/)).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "" })).not.toHaveAttribute("open");
  });
});

describe("stopping", () => {
  it("deletes the next ones with one reason, keeps the days she takes out, and leaves this one alone", async () => {
    house[3] = service("w4", "2027-01-19", { operationalStatus: "IN_PROGRESS", assignedCleanerIds: ["ana"] });
    const { onChange } = await open();
    await press("Stop repeating");
    expect(screen.getByRole("heading", { name: "Stop repeating" })).toBeVisible();
    const days = within(group("Jobs to delete"));
    expect(days.getAllByRole("button", { pressed: true })).toHaveLength(3); // the one that already started stays
    fireEvent.click(days.getByRole("button", { name: "Tuesday, January 5, 2027" }));
    expect(days.getByText("2 jobs will be deleted.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete 2 jobs and stop" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "The client cancelled" }));
    await press("Delete 2 jobs and stop");
    expect(archiveRepeatedJobs).toHaveBeenCalledExactlyOnceWith(["w3", "w5"], {
      seriesId: "w1", endIds: ["w5"], actorUid: "manager", archiveReason: { reason: "CLIENT_CANCELLED", note: "" },
    });
    expect(onChange).toHaveBeenCalledWith({ deletedIds: ["w3", "w5"] });
    expect(screen.getByRole("status")).toHaveTextContent("Repetition stopped. 2 jobs deleted.");
  });

  it("can take this one along", async () => {
    await open();
    await press("Stop repeating");
    fireEvent.click(screen.getByRole("checkbox", { name: "Delete this one too, on Dec 29, 2026" }));
    fireEvent.click(screen.getByRole("radio", { name: "The client cancelled" }));
    await press("Delete 5 jobs and stop");
    expect(archiveRepeatedJobs.mock.calls[0][0]).toEqual(["w1", "w2", "w3", "w4", "w5"]);
  });

  it("can stop without deleting anything, and then needs no reason", async () => {
    const { onChange } = await open();
    await press("Stop repeating");
    for (const button of within(group("Jobs to delete")).getAllByRole("button")) fireEvent.click(button);
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await press("Stop without deleting");
    expect(endRepeat).toHaveBeenCalledExactlyOnceWith({ seriesId: "w1", endIds: ["w5"] });
    expect(archiveRepeatedJobs).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith({ deletedIds: [] });
    expect(screen.getByRole("status")).toHaveTextContent("Repetition stopped. No job was deleted.");
  });

  it("deletes nothing when one of them changed", async () => {
    await open();
    await press("Stop repeating");
    fireEvent.click(screen.getByRole("radio", { name: "The client cancelled" }));
    archiveRepeatedJobs.mockRejectedValue({ code: "repeat-changed" });
    await press("Delete 4 jobs and stop");
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing was deleted.");
  });
});

it("speaks Portuguese and Spanish", async () => {
  for (const [language, texts] of Object.entries({
    pt: ["Repetição", "Toda terça-feira", "A repetição vai até 26 de jan. de 2027.", "Criar mais datas", "Parar de repetir"],
    es: ["Repetición", "Todos los martes", "La repetición va hasta el 26 ene 2027.", "Crear más fechas", "Dejar de repetir"],
  })) {
    localStorage.setItem("cleanflow-language", language);
    show();
    await settle();
    for (const text of texts) expect(screen.getByText(text)).toBeInTheDocument();
    cleanup();
  }
});
