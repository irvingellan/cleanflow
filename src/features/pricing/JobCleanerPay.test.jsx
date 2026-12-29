import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider, translateInLanguage } from "../../i18n/translations.js";
import { adjustCleanerPay, askCleanerPayChange } from "./cleanerPayService.js";
import { JobCleanerPay } from "./JobCleanerPay.jsx";

vi.mock("./cleanerPayService.js", () => ({ adjustCleanerPay: vi.fn(), askCleanerPayChange: vi.fn() }));

const roster = ["first", "second"];
const baseJob = { id: "job", schemaVersion: 2, operationalStatus: "COMPLETED", clientPrice: 200, cleanerPayout: 100, assignedCleanerIds: roster };

function setup({ job = {}, first = {}, offers = [], language = "en", ...props } = {}) {
  const onRefresh = vi.fn().mockResolvedValue();
  const screenWith = (first) => <TranslationProvider><JobCleanerPay job={{ ...baseJob, ...job }} roster={roster} names={["Example One", "Example Two"]}
    assignments={[{ id: "a1", cleanerId: "first", source: "MANAGER_DIRECT", ...first },
      { id: "a2", cleanerId: "second", source: "MANAGER_DIRECT" }]} offers={offers}
    language={language} translate={(key, values) => translateInLanguage(language, key, values)} onRefresh={onRefresh} {...props} /></TranslationProvider>;
  const view = render(screenWith(first));
  const row = (name) => within(screen.getByText(name).closest("li"));
  return { ...view, onRefresh, row, show: (first) => view.rerender(screenWith(first)) };
}

beforeEach(() => {
  vi.clearAllMocks();
  adjustCleanerPay.mockResolvedValue({ unchanged: false });
});

describe("the question to a cleaner whose agreed pay would change", () => {
  // She agreed to $125.00 and the job pays $50.00 now.
  const mount = (payProposal, job) => setup({ first: { paySnapshot: { offeredCompensation: 125 }, payProposal }, job });
  const askButton = () => screen.queryByRole("button", { name: "Ask Example One to accept $50.00" });
  const cancelButton = () => screen.queryByRole("button", { name: "Cancel the question: Example One" });

  it("is one tap away, and says it was sent", async () => {
    askCleanerPayChange.mockResolvedValue({ state: "PENDING" });
    const { onRefresh } = mount();
    expect(cancelButton()).not.toBeInTheDocument();
    fireEvent.click(askButton());
    expect(askButton()).toBeDisabled();
    expect(await screen.findByText("Question sent.")).toBeVisible();
    expect(askCleanerPayChange).toHaveBeenCalledExactlyOnceWith({ jobId: "job", assignmentId: "a1", amountCents: 5000 });
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("waits for the answer and can be cancelled, also once the job pays what was agreed again", async () => {
    askCleanerPayChange.mockResolvedValue({ state: "WITHDRAWN" });
    mount({ state: "PENDING", amountCents: 5000, fromCents: 12500 }, { cleanerPayout: 250 });
    expect(screen.getByText("Waiting for Example One's answer: $50.00")).toBeVisible();
    expect(askButton()).not.toBeInTheDocument();
    fireEvent.click(cancelButton());
    expect(await screen.findByText("Question cancelled.")).toBeVisible();
    expect(askCleanerPayChange).toHaveBeenCalledExactlyOnceWith({ jobId: "job", assignmentId: "a1", amountCents: null });
  });

  it("can be asked again only when the job pays another amount", () => {
    mount({ state: "PENDING", amountCents: 4000, fromCents: 12500 });
    expect(screen.getByText("Waiting for Example One's answer: $40.00")).toBeVisible();
    expect(askButton()).toBeEnabled();
    cleanup();
    mount({ state: "PENDING", amountCents: 5000, fromCents: 12500 });
    expect(askButton()).not.toBeInTheDocument();
  });

  it("is asked again when what she earns changed meanwhile, because the old question has no answer any more", () => {
    mount({ state: "PENDING", amountCents: 5000, fromCents: 10000 });
    expect(screen.queryByText(/Waiting for/)).not.toBeInTheDocument();
    expect(cancelButton()).not.toBeInTheDocument();
    expect(askButton()).toBeEnabled();
  });

  it("is not repeated after a no", () => {
    mount({ state: "DECLINED", amountCents: 5000 });
    expect(screen.getByText("Example One did not accept $50.00.")).toBeVisible();
    expect(askButton()).not.toBeInTheDocument();
    expect(cancelButton()).not.toBeInTheDocument();
  });

  it("gives way to the answer, which says who accepted the new amount", async () => {
    askCleanerPayChange.mockResolvedValue({ state: "PENDING" });
    const paySnapshot = { offeredCompensation: 125 };
    const { show, row } = mount();
    fireEvent.click(askButton());
    expect(await screen.findByText("Question sent.")).toBeVisible();
    show({ paySnapshot, payProposal: { state: "PENDING", proposalId: "q", amountCents: 5000, fromCents: 12500 } });
    expect(screen.getByText("Question sent.")).toBeVisible();
    show({ paySnapshot, payProposal: { state: "ACCEPTED", proposalId: "q", amountCents: 5000 }, payAdjustment: { amountCents: 5000, acceptedByCleaner: true } });
    expect(row("Example One").getByText("Accepted")).toBeVisible();
    expect(screen.queryByText("Question sent.")).not.toBeInTheDocument();
    show({ paySnapshot, payProposal: { state: "ACCEPTED", proposalId: "q", amountCents: 5000 }, payAdjustment: { amountCents: 6000 } });
    expect(row("Example One").getByText("Adjusted")).toBeVisible();
  });

  it("starts from the amount she accepted when the job pays another one later", () => {
    const accepted = { paySnapshot: { offeredCompensation: 125 }, payAdjustment: { amountCents: 7000, acceptedByCleaner: true } };
    const { row, show } = setup({ first: accepted });
    const keepsHerYes = () => expect(row("Example One").getByText("Accepted")).toBeVisible();
    expect(row("Example One").getByText(/^Agreed: \$70\.00\. The job now pays \$50\.00\./)).toBeVisible();
    expect(askButton()).toBeEnabled();
    keepsHerYes();
    show({ ...accepted, payProposal: { state: "PENDING", proposalId: "q", amountCents: 5000, fromCents: 7000 } });
    expect(screen.getByText("Waiting for Example One's answer: $50.00")).toBeVisible();
    keepsHerYes();
    show({ ...accepted, payProposal: { state: "DECLINED", proposalId: "q", amountCents: 5000 } });
    expect(screen.getByText("Example One did not accept $50.00.")).toBeVisible();
    keepsHerYes();
    cleanup();
    setup({ first: accepted, job: { cleanerPayout: 140 } });
    expect(screen.queryByText(/Agreed:/)).not.toBeInTheDocument();
  });

  it("is read again when the manager comes back to the app, only while it waits", () => {
    const now = vi.spyOn(Date, "now");
    const comeBack = () => { now.mockReturnValue(Date.now() + 120_000); fireEvent.focus(window); };
    now.mockReturnValue(1_000_000);
    const { onRefresh, show } = mount({ state: "PENDING", proposalId: "q", amountCents: 5000, fromCents: 12500 });
    onRefresh.mockRejectedValueOnce(new Error("offline"));
    comeBack();
    expect(onRefresh).toHaveBeenCalledOnce();
    show({ payProposal: { state: "DECLINED", proposalId: "q", amountCents: 5000 } });
    comeBack();
    expect(onRefresh).toHaveBeenCalledOnce();
    now.mockRestore();
  });

  it("is over once she is paid, and says when it could not be sent", async () => {
    mount({ state: "PENDING", amountCents: 5000, fromCents: 12500 }, { payoutIdsByCleaner: { first: "payout" } });
    expect(screen.queryByText(/Waiting for/)).not.toBeInTheDocument();
    cleanup();
    askCleanerPayChange.mockRejectedValue({ details: { reason: "cleaner-already-paid" } });
    mount();
    fireEvent.click(askButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("already marked as paid");
  });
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
