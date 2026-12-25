import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { PayoutDirectory, PayoutReview } from "./PayoutViews.jsx";

const directory = (props) => (
  <TranslationProvider>
    <PayoutDirectory payoutGroups={[]} recentPayouts={[]} formatPrice={(value) => `$${value.toFixed(2)}`} formatCreatedAt={String} {...props} />
  </TranslationProvider>
);

describe("Payouts header", () => {
  it.each([
    ["en", "Weekly close", "$185.50 to pay", "2 cleaners · 2 jobs"],
    ["pt", "Fechamento semanal", "$185.50 a pagar", "2 cleaners · 2 serviços"],
    ["es", "Cierre semanal", "$185.50 por pagar", "2 cleaners · 2 servicios"],
  ])("says how much is due, to how many cleaners, and opens the weekly close in %s", (language, entry, due, detail) => {
    localStorage.setItem("cleanflow-language", language);
    const onWeeklyClose = vi.fn();
    const team = { id: "team" };
    render(directory({
      onWeeklyClose,
      payoutGroups: [
        { cleaner: { id: "a", name: "Ana" }, jobs: [team, { id: "solo" }], total: 120.25 },
        { cleaner: { id: "b", name: "Bia" }, jobs: [team], total: 65.25 },
      ],
    }));
    expect(screen.getByText((_, element) => element.className === "payout-due")).toHaveTextContent(due);
    expect(screen.getByText(detail)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: entry }));
    expect(onWeeklyClose).toHaveBeenCalledOnce();
  });

  it("counts one service in words, not as a label", () => {
    localStorage.setItem("cleanflow-language", "pt");
    render(directory({ payoutGroups: [{ cleaner: { id: "a", name: "Ana" }, jobs: [{ id: "solo" }], total: 60 }] }));
    expect(screen.getByText("1 cleaner · 1 serviço")).toBeVisible();
    expect(screen.getByText("1 serviço")).toBeVisible();
  });

  it("announces no total while reading, after a failure or with nothing to pay", () => {
    localStorage.setItem("cleanflow-language", "en");
    const { rerender } = render(directory({ isLoading: true }));
    expect(screen.queryByText(/to pay/)).toBeNull();
    rerender(directory({ hasError: true }));
    expect(screen.queryByText(/to pay/)).toBeNull();
    rerender(directory({}));
    expect(screen.queryByText(/to pay/)).toBeNull();
    expect(screen.getByText("No completed cleaner payouts are waiting.")).toBeVisible();
  });
});

describe("Services to sort out before paying", () => {
  const pending = (count) => Array.from({ length: count }, (_, index) => ({
    id: `pending-${index}`, propertyName: `Sample property ${index}`, scheduledDate: "2026-09-21",
  }));

  it.each([
    ["en", "2 jobs to sort out before paying", "Hours to approve", "Cleaner's pay is missing"],
    ["pt", "2 serviços para resolver antes de pagar", "Horas a aprovar", "Falta o valor da cleaner"],
    ["es", "2 servicios por resolver antes de pagar", "Horas por aprobar", "Falta el pago de la cleaner"],
  ])("says what each one lacks and opens it, without a payment action, in %s", (language, heading, hours, agreement) => {
    localStorage.setItem("cleanflow-language", language);
    const onOpenJob = vi.fn();
    const [hoursJob] = pending(1);
    const termsJob = { id: "terms", propertyName: "Example Missing Terms" };
    render(directory({ pendingHoursJobs: [hoursJob], missingAgreementJobs: [termsJob], onOpenJob }));
    expect(screen.getByRole("heading", { name: heading })).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`Sample property 0.*${hours}`) }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`Example Missing Terms.*${agreement}`) }));
    expect(onOpenJob.mock.calls).toEqual([[hoursJob], [termsJob]]);
  });

  it("starts with three and shows the rest on request, so the payments stay near", () => {
    localStorage.setItem("cleanflow-language", "en");
    render(directory({ pendingHoursJobs: pending(5) }));
    expect(screen.getAllByRole("button", { name: /Sample property/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Show all 5" }));
    expect(screen.getAllByRole("button", { name: /Sample property/ })).toHaveLength(5);
    expect(screen.queryByRole("button", { name: "Show all 5" })).toBeNull();
  });

  it("waits for the read", () => {
    localStorage.setItem("cleanflow-language", "en");
    const { rerender } = render(directory({ pendingHoursJobs: pending(1), isLoading: true }));
    expect(screen.queryByText(/to sort out/)).toBeNull();
    rerender(directory({ pendingHoursJobs: pending(1), hasError: true }));
    expect(screen.queryByText(/to sort out/)).toBeNull();
  });
});

it("keeps the amounts on screen, marked as old, when reading them again fails", async () => {
  localStorage.setItem("cleanflow-language", "en");
  const onRefresh = vi.fn();
  const group = { cleaner: { id: "a", name: "Example Cleaner" }, jobs: [{ id: "job" }], total: 120 };
  const view = (state) => (
    <TranslationProvider>
      <PayoutDirectory payoutGroups={[group]} recentPayouts={[]} onRefresh={onRefresh} formatPrice={String} formatCreatedAt={String} {...state} />
    </TranslationProvider>
  );
  const { rerender } = render(view({ hasError: true, hasLoaded: true }));
  expect(screen.getByText("Example Cleaner")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Unable to refresh. This is the last information loaded.");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(onRefresh).toHaveBeenCalledOnce();

  rerender(view({ hasLoaded: true, isRefreshing: true }));
  expect(screen.getByText("Example Cleaner")).toBeVisible();
  expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();

  rerender(view({ hasError: true, hasLoaded: false }));
  expect(screen.queryByText("Example Cleaner")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("Unable to load");
});

it("reviews one cleaner's exact share of the completed team Job", () => {
  render(<TranslationProvider><PayoutReview cleaner={{ id: "first", name: "Example First" }}
    jobs={[{ id: "team", propertyName: "Example Property", cleanerPayout: 100, payoutShareCents: 3334 }]}
    formatPrice={value => value.toFixed(2)} formatDate={String} formatCreatedAt={String} /></TranslationProvider>);
  fireEvent.click(screen.getByRole("checkbox", { name: /Example Property/ }));
  expect(screen.getAllByText("33.34")).toHaveLength(2);
  expect(screen.queryByText("100.00")).not.toBeInTheDocument();
});

it("sends the total on the screen and asks for a new review when it has changed", async () => {
  localStorage.setItem("cleanflow-language", "en");
  const onRecord = vi.fn().mockRejectedValue(Object.assign(new Error("changed"), { code: "job-not-payable" }));
  const onRecorded = vi.fn();
  render(<TranslationProvider><PayoutReview cleaner={{ id: "first", name: "Example First", preferredPaymentMethod: "CASH" }}
    jobs={[{ id: "one", propertyName: "Example Property", cleanerPayout: 100, payoutShareCents: 8050 },
      { id: "two", propertyName: "Second Property", cleanerPayout: 19.99 }]}
    onRecord={onRecord} onRecorded={onRecorded}
    formatPrice={value => value.toFixed(2)} formatDate={String} formatCreatedAt={String} /></TranslationProvider>);
  fireEvent.click(screen.getByRole("checkbox", { name: /Example Property/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Second Property/ }));
  expect(screen.getByText("100.49")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Payment method"), { target: { value: "CASH" } });
  fireEvent.click(screen.getByRole("button", { name: "Mark paid" }));
  expect(await screen.findByText("One or more jobs are no longer payable. Refresh and review again.")).toBeVisible();
  expect(onRecord).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ jobIds: ["one", "two"], shownTotalCents: 10049 }));
  expect(onRecorded).not.toHaveBeenCalled();
});

it("clears the select-a-service error once a service is picked and dates by service day", () => {
  localStorage.setItem("cleanflow-language", "en");
  render(<TranslationProvider><PayoutReview cleaner={{ id: "first", name: "Example First" }}
    jobs={[{ id: "one", propertyName: "Example Property", cleanerPayout: 110, scheduledDate: "2026-12-04",
      completedAt: "done-earlier" }]}
    formatPrice={value => value.toFixed(2)} formatDate={value => `day ${value}`} formatCreatedAt={String} /></TranslationProvider>);
  expect(screen.getByText("day 2026-12-04")).toBeInTheDocument();
  expect(screen.getByText("Selected total")).toBeInTheDocument();
  fireEvent.submit(screen.getByRole("checkbox", { name: /Example Property/ }).form);
  expect(screen.getByText("Select at least one job.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: /Example Property/ }));
  expect(screen.queryByText("Select at least one job.")).not.toBeInTheDocument();
});
