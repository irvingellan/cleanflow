import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { TranslationProvider, translateInLanguage } from "../../i18n/translations.js";
import { adjustCleanerPay } from "./cleanerPayService.js";
import { JobCleanerPay } from "./JobCleanerPay.jsx";

vi.mock("./cleanerPayService.js", () => ({ adjustCleanerPay: vi.fn() }));

const roster = ["first", "second"];
const baseJob = { id: "job", schemaVersion: 2, operationalStatus: "COMPLETED", clientPrice: 200, cleanerPayout: 100, assignedCleanerIds: roster };

function setup({ job = {}, first = {}, offers = [], language = "en", ...props } = {}) {
  const onRefresh = vi.fn().mockResolvedValue();
  const view = render(<TranslationProvider><JobCleanerPay job={{ ...baseJob, ...job }} roster={roster} names={["Example One", "Example Two"]}
    assignments={[{ id: "a1", cleanerId: "first", source: "MANAGER_DIRECT", ...first },
      { id: "a2", cleanerId: "second", source: "MANAGER_DIRECT" }]} offers={offers}
    language={language} translate={(key, values) => translateInLanguage(language, key, values)} onRefresh={onRefresh} {...props} /></TranslationProvider>);
  const row = (name) => within(screen.getByText(name).closest("li"));
  return { ...view, onRefresh, row };
}

beforeEach(() => {
  vi.clearAllMocks();
  adjustCleanerPay.mockResolvedValue({ unchanged: false });
});

it("shows each amount and saves one cleaner's new amount with a required reason", async () => {
  const { row, onRefresh } = setup({ offers: [], job: { cleanerPayout: 101.01 } });
  expect(row("Example One").getByText("$50.51")).toBeVisible();
  expect(row("Example Two").getByText("$50.50")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Adjust amount: Example One" }));
  const form = within(screen.getByRole("form", { name: "Adjust amount: Example One" }));
  expect(form.getByLabelText("New amount")).toHaveValue(50.51);
  expect(form.getByText(/The client price stays the same.*without a notification/)).toBeVisible();
  const save = () => fireEvent.click(form.getByRole("button", { name: "Save amount" }));

  for (const amount of ["0", "", "-5"]) {
    fireEvent.change(form.getByLabelText("New amount"), { target: { value: amount } });
    save();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an amount above zero.");
  }
  fireEvent.change(form.getByLabelText("New amount"), { target: { value: "75.25" } });
  fireEvent.change(form.getByLabelText("Reason"), { target: { value: "  x " } });
  save();
  expect(screen.getByRole("alert")).toHaveTextContent("3 to 200 characters");
  expect(adjustCleanerPay).not.toHaveBeenCalled();

  fireEvent.change(form.getByLabelText("Reason"), { target: { value: "  Much dirtier this week  " } });
  save();
  await waitFor(() => expect(adjustCleanerPay).toHaveBeenCalledExactlyOnceWith({
    jobId: "job", assignmentId: "a1", amountCents: 7525, reason: "Much dirtier this week",
  }));
  expect(await screen.findByText("Amount saved.")).toBeVisible();
  expect(onRefresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

it("labels an adjusted amount, keeps the calculated one in view and can return to it", async () => {
  const { row } = setup({ first: { payAdjustment: { amountCents: 9000 } } });
  expect(row("Example One").getByText("$90.00")).toBeVisible();
  expect(row("Example One").getByText("Adjusted")).toBeVisible();
  expect(row("Example One").getByText("Calculated: $50.00")).toBeVisible();
  expect(row("Example Two").queryByText("Adjusted")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Adjust amount: Example One" }));
  fireEvent.click(screen.getByRole("button", { name: "Use the calculated amount ($50.00)" }));
  expect(screen.getByRole("alert")).toHaveTextContent("3 to 200 characters");
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Adjusted by mistake" } });
  fireEvent.click(screen.getByRole("button", { name: "Use the calculated amount ($50.00)" }));
  await waitFor(() => expect(adjustCleanerPay).toHaveBeenCalledWith(expect.objectContaining({ amountCents: null })));
});

it.each(["", "0", "-5", "10.555", "99999999"])("never turns the invalid amount %j into a return to the calculated amount", (amount) => {
  setup({ first: { payAdjustment: { amountCents: 9000 } } });
  fireEvent.click(screen.getByRole("button", { name: "Adjust amount: Example One" }));
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "A valid reason" } });
  fireEvent.change(screen.getByLabelText("New amount"), { target: { value: amount } });
  fireEvent.click(screen.getByRole("button", { name: "Save amount" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Enter an amount above zero.");
  expect(adjustCleanerPay).not.toHaveBeenCalled();
});

it.each([
  ["a paid cleaner", { job: { payoutIdsByCleaner: { first: "receipt" } } }, "Paid"],
  ["hours that still need approval", { job: { pay: { mode: "HOURLY", rateCents: 2500 } }, first: { reportedWork: { minutes: 60 } } }, "Approve the hours first."],
  ["terms that cannot be verified", { first: { source: "OFFER", sourceOfferId: "missing-offer" } }, "The agreed terms need review."],
])("offers no change for %s", (_name, options, text) => {
  const { row } = setup(options);
  expect(row("Example One").getByText(text)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Adjust amount: Example One" })).not.toBeInTheDocument();
});

it("offers no change for an archived service", () => {
  setup({ job: { archivedAt: 1 } });
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("keeps what was typed after a failure and explains a payment made meanwhile", async () => {
  adjustCleanerPay.mockRejectedValueOnce(new Error("offline"))
    .mockRejectedValueOnce(Object.assign(new Error("paid"), { details: { reason: "cleaner-already-paid" } }));
  const { onRefresh } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Adjust amount: Example One" }));
  fireEvent.change(screen.getByLabelText("New amount"), { target: { value: "80" } });
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Extra work" } });
  fireEvent.click(screen.getByRole("button", { name: "Save amount" }));
  expect(await screen.findByText(/Could not save the amount/)).toBeVisible();
  expect(screen.getByLabelText("Reason")).toHaveValue("Extra work");
  fireEvent.click(screen.getByRole("button", { name: "Save amount" }));
  expect(await screen.findByText(/already marked as paid/)).toBeVisible();
  expect(onRefresh).not.toHaveBeenCalled();
});

it("waits for verified data and says when it could not load", () => {
  const { unmount } = setup({ assignments: [], loading: true });
  expect(screen.getByRole("status")).toHaveTextContent("Loading amounts…");
  unmount();
  setup({ failed: true });
  expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it.each(["pt", "es"])("is translated in %s", (language) => {
  setup({ language, first: { payAdjustment: { amountCents: 9000 } } });
  expect(screen.getByRole("heading", { name: language === "pt" ? "Valor de cada cleaner" : "Pago de cada cleaner" })).toBeVisible();
  expect(document.body.textContent).not.toMatch(/Adjust amount|Calculated:/);
});

it("says when a cleaner's agreed pay differs from what the service pays now, until it is adjusted or paid", () => {
  const hourlyNow = { pay: { mode: "HOURLY", rateCents: 2500 }, cleanerPayout: undefined };
  const fixedSnapshot = { paySnapshot: { offeredCompensation: 125 } };
  const notice = "Agreed: $125.00. The job now pays $25.00 per hour. This cleaner's pay follows what was agreed.";
  const { row, unmount } = setup({ job: hourlyNow, first: fixedSnapshot });
  expect(row("Example One").getByText(notice)).toBeVisible();
  expect(row("Example One").getByText("$125.00")).toBeVisible();
  expect(row("Example Two").queryByText(/Agreed:/)).not.toBeInTheDocument();
  unmount();

  setup({ job: hourlyNow, first: fixedSnapshot, language: "pt" });
  expect(screen.getByText(/^Combinado: \$125\.00\. O serviço agora paga \$25\.00 por hora\./)).toBeVisible();
  cleanup();

  for (const props of [
    { job: hourlyNow, first: { ...fixedSnapshot, payAdjustment: { amountCents: 9000 } } },
    { job: { ...hourlyNow, payoutIdsByCleaner: { first: "payout" } }, first: fixedSnapshot },
    { job: { ...hourlyNow, archivedAt: 1 }, first: fixedSnapshot },
    { job: { cleanerPayout: 250 }, first: fixedSnapshot },
  ]) {
    const view = setup(props);
    expect(screen.queryByText(/Agreed:/), JSON.stringify(props)).not.toBeInTheDocument();
    view.unmount();
  }
});
