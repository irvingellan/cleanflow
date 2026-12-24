import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { PayoutDirectory, PayoutReview } from "./PayoutViews.jsx";

describe("Weekly Close entry in Payouts", () => {
  it.each([
    ["en", "Weekly close · Preview", "Read-only reconciliation."],
    ["pt", "Fechamento semanal · Prévia", "Reconciliação somente leitura."],
    ["es", "Cierre semanal · Vista previa", "Conciliación de solo lectura."],
  ])("provides one explicit read-only entry in %s without invoking payout actions", (language, label, description) => {
    localStorage.setItem("cleanflow-language", language);
    const onWeeklyClose = vi.fn();
    const onReview = vi.fn();
    const onUploadProof = vi.fn();
    render(<TranslationProvider><PayoutDirectory payoutGroups={[]} recentPayouts={[]}
      onWeeklyClose={onWeeklyClose} onReview={onReview} onUploadProof={onUploadProof}
      formatPrice={String} formatCreatedAt={String} /></TranslationProvider>);
    expect(screen.getAllByRole("button", { name: label })).toHaveLength(1);
    expect(screen.getByText((value) => value.startsWith(description))).toBeInTheDocument();
    expect(onWeeklyClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(onWeeklyClose).toHaveBeenCalledOnce();
    expect(onReview).not.toHaveBeenCalled();
    expect(onUploadProof).not.toHaveBeenCalled();
  });
});

it.each([["en", "Needs review: hours"], ["pt", "Precisa de revisão: horas"], ["es", "Requiere revisión: horas"]])(
  "shows pending hours outside the selectable payout groups in %s", (language, heading) => {
    localStorage.setItem("cleanflow-language", language);
    const formatPrice = vi.fn(String);
    const props = { payoutGroups: [], recentPayouts: [], pendingHoursJobs: [
      { id: "pending", propertyName: "Sample property", scheduledDate: "2026-09-21" },
    ], formatPrice, formatCreatedAt: String };
    const view = (state) => <TranslationProvider><PayoutDirectory {...props} {...state} /></TranslationProvider>;
    const { rerender } = render(view({ isLoading: true }));
    expect(screen.queryByText(heading)).toBeNull();
    rerender(view({ hasError: true }));
    expect(screen.queryByText(heading)).toBeNull();
    rerender(view({}));
    expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.getByText(/Sample property/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(formatPrice).not.toHaveBeenCalled();
  },
);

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

it("shows missing agreement amounts for review without offering a payment action", () => {
  localStorage.setItem("cleanflow-language", "en");
  render(<TranslationProvider><PayoutDirectory payoutGroups={[]} recentPayouts={[]}
    missingAgreementJobs={[{ id: "missing", propertyName: "Example Missing Terms" }]}
    formatPrice={String} formatCreatedAt={String} /></TranslationProvider>);
  expect(screen.getByRole("heading", { name: "Cleaner payout is not set." })).toBeInTheDocument();
  expect(screen.getByText("Example Missing Terms")).toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).toBeNull();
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
  expect(screen.getByText("Select at least one service.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: /Example Property/ }));
  expect(screen.queryByText("Select at least one service.")).not.toBeInTheDocument();
});
