import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { CreateCleaningForm } from "../jobs/JobForm.jsx";
import { createJob } from "../jobs/jobService.js";
import { createRepeatedJobs, getPropertyJobsFrom } from "./repeatService.js";

vi.mock("../jobs/jobService.js", () => ({ createJob: vi.fn(), getJobs: vi.fn(async () => ({ jobs: [], hasMore: false })) }));
vi.mock("./repeatService.js", () => ({ createRepeatedJobs: vi.fn(), getPropertyJobsFrom: vi.fn() }));

const house = { id: "house", name: "Sample house", clientName: "Sample client", defaultClientPrice: 180, defaultCleanerPrice: 90 };
const tuesday = "2027-01-05";
const agenda = (jobs = [], isPartial = false) => ({ jobs, isPartial });
const weekly = ["2027-01-05", "2027-01-12", "2027-01-19", "2027-01-26", "2027-02-02", "2027-02-09", "2027-02-16", "2027-02-23", "2027-03-02"];

function openForm(props = {}) {
  const onCreated = vi.fn();
  render(<TranslationProvider><CreateCleaningForm property={house} onBack={vi.fn()} onCreated={onCreated} {...props} /></TranslationProvider>);
  return { onCreated };
}
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const settle = () => act(() => vi.advanceTimersByTimeAsync(400));
async function repeat(frequency = "WEEKLY", date = tuesday) {
  if (date) change("Date", date);
  change("Repeat", frequency);
  await settle();
}
const days = () => screen.getByRole("group", { name: "Days of the repetition" });
const day = (name) => within(days()).getByRole("button", { name });
const press = async (name) => { fireEvent.click(screen.getByRole("button", { name })); await settle(); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-26T18:00:00Z"));
  vi.clearAllMocks();
  getPropertyJobsFrom.mockResolvedValue(agenda());
  createRepeatedJobs.mockImplementation(async (_input, { dates }) => dates.map((scheduledDate) => ({ id: scheduledDate, scheduledDate })));
});
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

describe("a new service that repeats", () => {
  it("stays a single service unless she asks for more", async () => {
    createJob.mockResolvedValue({ id: "one" });
    const { onCreated } = openForm();
    change("Date", tuesday);
    expect(screen.getByLabelText("Repeat")).toHaveValue("");
    await press("Create job");
    expect(createJob).toHaveBeenCalledOnce();
    expect(onCreated).toHaveBeenCalledWith({ id: "one" });
    expect(getPropertyJobsFrom).not.toHaveBeenCalled();
    expect(createRepeatedJobs).not.toHaveBeenCalled();
  });

  it("shows every day before creating, and creates them all at once", async () => {
    const { onCreated } = openForm();
    await repeat();
    expect(within(days()).getAllByRole("button", { pressed: true })).toHaveLength(9);
    expect(within(days()).getByText("9 jobs, until Mar 2, 2027")).toBeVisible();
    expect(getPropertyJobsFrom).toHaveBeenCalledWith("house", tuesday);
    await press("Create 9 jobs");
    expect(createRepeatedJobs).toHaveBeenCalledWith(
      expect.objectContaining({ propertyId: "house", scheduledStart: "11:00", clientPrice: 180, cleanerPayout: 90 }),
      { rule: { frequency: "WEEKLY", weekdays: [2] }, dates: weekly },
    );
    expect(createJob).not.toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith({ id: tuesday, scheduledDate: tuesday });
  });

  it("leaves out a day she taps, and adds another weekday", async () => {
    openForm();
    await repeat();
    fireEvent.click(day("Tuesday, January 12, 2027"));
    expect(day("Tuesday, January 12, 2027")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Create 8 jobs" })).toBeVisible();
    const weekdays = screen.getByRole("group", { name: "Days of the week" });
    expect(within(weekdays).getByRole("button", { name: "Tuesday, the day of the first job" })).toBeDisabled();
    fireEvent.click(within(weekdays).getByRole("button", { name: "Friday" }));
    await settle();
    expect(day("Friday, January 8, 2027")).toHaveAttribute("aria-pressed", "true");
    expect(day("Tuesday, January 12, 2027")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(within(weekdays).getByRole("button", { name: "Friday" }));
    expect(within(days()).queryByRole("button", { name: "Friday, January 8, 2027" })).not.toBeInTheDocument();
  });

  it("goes as far as she asks", async () => {
    openForm();
    await repeat();
    expect(within(screen.getByLabelText("Create jobs until")).getAllByRole("option").map(({ textContent }) => textContent))
      .toEqual(["Feb 5, 2027 (1 month)", "Mar 5, 2027 (2 months)", "Apr 5, 2027 (3 months)", "Jul 5, 2027 (6 months)"]);
    change("Create jobs until", "1");
    expect(screen.getByRole("button", { name: "Create 5 jobs" })).toBeVisible();
    change("Repeat", "MONTHLY");
    expect(screen.queryByRole("group", { name: "Days of the week" })).not.toBeInTheDocument();
    expect(screen.getByText("Once a month · 1st Tuesday")).toBeVisible();
  });

  it("asks for the date first", async () => {
    openForm();
    await repeat("WEEKLY", null);
    expect(screen.getByText("Choose the date of the first job to see the days.")).toBeVisible();
    await press("Create job");
    expect(screen.getByRole("alert")).toHaveTextContent("Choose the cleaning date.");
    expect(createRepeatedJobs).not.toHaveBeenCalled();
  });

  it("leaves out the days this house already has a service on, unless she wants both", async () => {
    getPropertyJobsFrom.mockResolvedValue(agenda([
      { id: "a", scheduledDate: "2027-01-12", operationalStatus: "ASSIGNED" },
      { id: "b", scheduledDate: "2027-01-19", operationalStatus: "UNASSIGNED", archivedAt: true },
    ]));
    openForm();
    await repeat();
    expect(screen.getByText(/This house already has a job on one of these days, so it is left out/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Create 8 jobs" })).toBeVisible();
    expect(day("Tuesday, January 19, 2027")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(day("Tuesday, January 12, 2027, already has a job"));
    expect(screen.queryByText(/This house already has a job/)).not.toBeInTheDocument();
    await press("Create 9 jobs");
    expect(createRepeatedJobs.mock.calls[0][1].dates).toEqual(weekly);
  });

  it("creates nothing when the schedule changed meanwhile, and shows what changed", async () => {
    openForm();
    await repeat();
    getPropertyJobsFrom.mockResolvedValue(agenda([{ id: "a", scheduledDate: "2027-01-12", operationalStatus: "UNASSIGNED" }]));
    await press("Create 9 jobs");
    expect(createRepeatedJobs).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("The schedule changed while you were here.");
    await press("Create 8 jobs");
    expect(createRepeatedJobs.mock.calls[0][1].dates).not.toContain("2027-01-12");
  });

  it("creates nothing without checking the schedule", async () => {
    getPropertyJobsFrom.mockRejectedValue(new Error("offline"));
    openForm();
    await repeat();
    expect(screen.getByText(/could not be checked, so a repeated job/)).toBeVisible();
    await press("Create 9 jobs");
    expect(createRepeatedJobs).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing was created.");
  });

  it("does not create from an empty list, and says when creating failed", async () => {
    openForm();
    await repeat("MONTHLY");
    change("Create jobs until", "1");
    for (const name of ["Tuesday, January 5, 2027", "Tuesday, February 2, 2027"]) fireEvent.click(day(name));
    expect(within(days()).getByText("No day is marked.")).toBeVisible();
    await press("Create job");
    expect(screen.getByRole("alert")).toHaveTextContent("Mark at least one day.");
    createRepeatedJobs.mockRejectedValue(new Error("unavailable"));
    fireEvent.click(day("Tuesday, January 5, 2027"));
    await press("Create 1 job");
    expect(screen.getByRole("alert")).toHaveTextContent("could not be confirmed");
    expect(screen.getByRole("button", { name: "Create 1 job" })).toBeEnabled();
  });

  it("keeps the guest's name for the first service only, and says so", async () => {
    openForm();
    expect(screen.queryByText("Goes only on the first job.")).not.toBeInTheDocument();
    await repeat();
    expect(screen.getByText("Goes only on the first job.")).toBeVisible();
  });

  it("speaks Portuguese and Spanish", async () => {
    for (const [language, labels] of Object.entries({
      pt: ["Data", "Repetir", "Criar 9 serviços", "9 serviços, até 2 de mar. de 2027"],
      es: ["Fecha", "Repetir", "Crear 9 servicios", "9 servicios, hasta el 2 mar 2027"],
    })) {
      localStorage.setItem("cleanflow-language", language);
      openForm();
      change(labels[0], tuesday);
      change(labels[1], "WEEKLY");
      await settle();
      expect(screen.getByRole("button", { name: labels[2] })).toBeVisible();
      expect(screen.getByText(labels[3])).toBeVisible();
      cleanup();
    }
  });
});
