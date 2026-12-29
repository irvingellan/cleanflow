import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider, useTranslation } from "../../i18n/translations.js";
import { addAdditionalFee, removeAdditionalFee } from "../billing/statementRecords.js";
import { JobFinancialSection } from "./JobFinancialSection.jsx";
import { useJobPriceEdit } from "./useJobPriceEdit.js";

vi.mock("../billing/statementRecords.js", () => ({ addAdditionalFee: vi.fn(), removeAdditionalFee: vi.fn() }));

function Financial({ job, save, onRefresh }) {
  const { language, translate } = useTranslation();
  const edit = useJobPriceEdit({ job, translate, onUpdatePrices: save });
  return <JobFinancialSection job={job} translate={translate} language={language} grossMargin={null} onRefresh={onRefresh} {...edit} />;
}

function show(job, save = vi.fn(), onRefresh = vi.fn()) {
  const view = render(<TranslationProvider><Financial job={{ id: "example-job", ...job }} save={save} onRefresh={onRefresh} /></TranslationProvider>);
  view.container.querySelector("details").open = true;
  return view;
}

describe("Job financial section", () => {
  it("shows separate hourly and fixed rates, then saves the edited modes after the write resolves", async () => {
    let finish;
    const save = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    show({ billing: { mode: "HOURLY", hourlyRateCents: 3500 }, cleanerPayout: 12.5 }, save);
    expect(screen.getByText("$35.00 per hour")).toBeVisible();
    expect(screen.getByText("$12.50")).toBeVisible();
    fireEvent.click(screen.getByText("Edit prices"));
    expect(screen.getByLabelText("Client price per hour")).toHaveValue(35);
    fireEvent.change(screen.getByLabelText("Client pricing method"), { target: { value: "FIXED" } });
    fireEvent.change(screen.getByLabelText("Cleaner pay method"), { target: { value: "HOURLY" } });
    fireEvent.click(screen.getByText("Save prices"));
    // Switching to hourly prefills the standard $25 cleaner rate (Gabi, 2026-11-21).
    expect(save).toHaveBeenCalledWith({ clientPrice: 35, cleanerPayout: undefined, pay: { mode: "HOURLY", rateCents: 2500 } });
    expect(screen.getByLabelText("Client price")).toBeDisabled();
    finish();
    await waitFor(() => expect(screen.getByRole("status")).toBeVisible());
  });

  it("keeps an unset hourly rate visible for correction and keeps edits on write failure", async () => {
    show({ pay: { mode: "HOURLY" } }, vi.fn().mockRejectedValue(new Error("unavailable")));
    expect(screen.getAllByText("Not set")).toHaveLength(3);
    fireEvent.click(screen.getByText("Edit prices"));
    expect(screen.getByLabelText("Cleaner pay per hour")).toHaveValue(null);
    fireEvent.change(screen.getByLabelText("Cleaner pay per hour"), { target: { value: "23" } });
    fireEvent.click(screen.getByText("Save prices"));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByLabelText("Cleaner pay per hour")).toHaveValue(23);
  });

  it.each([
    [{ clientPrice: 1.005 }, "Client price", 1.005],
    [{ billing: { mode: "HOURLY", hourlyRateCents: 135.5 } }, "Client price per hour", 1.355],
    [{ billing: { mode: "UNRECOGNIZED" }, clientPrice: 27 }, "Client price", null],
  ])("requires explicit correction of an invalid existing client rate when editing cleaner pay", async (job, label, rawValue) => {
    const save = vi.fn();
    show({ ...job, cleanerPayout: 12 }, save);
    fireEvent.click(screen.getByRole("button", { name: "Edit prices" }));
    expect(screen.getByLabelText(label)).toHaveValue(rawValue);
    fireEvent.change(screen.getByLabelText("Cleaner pay"), { target: { value: "15" } });
    fireEvent.click(screen.getByText("Save prices"));
    expect(screen.getByRole("alert")).toBeVisible();
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(label), { target: { value: "23.25" } });
    fireEvent.click(screen.getByText("Save prices"));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
  });

  it("allows the standard price editor after worked time approval", async () => {
    const save = vi.fn();
    show({ clientPrice: 35, cleanerPayout: 20, approvedAssignments: { assignment: "cleaner" },
      billing: { hours: { approved: true } } }, save);
    fireEvent.click(screen.getByRole("button", { name: "Edit prices" }));
    fireEvent.change(screen.getByLabelText("Client price"), { target: { value: "42" } });
    fireEvent.click(screen.getByRole("button", { name: "Save prices" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ clientPrice: 42, cleanerPayout: 20 }));
  });

  it("only exposes cleaner pay in the standard editor once one cleaner is recorded as paid", async () => {
    const save = vi.fn();
    show({ schemaVersion: 2, assignedCleanerIds: ["a", "b"], payoutIdsByCleaner: { a: "receipt" },
      clientPrice: 35, cleanerPayout: 20 }, save);
    fireEvent.click(screen.getByRole("button", { name: "Edit cleaner pay" }));
    expect(screen.queryByLabelText("Client price")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cleaner pay"), { target: { value: "24" } });
    fireEvent.click(screen.getByRole("button", { name: "Save prices" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ clientPrice: undefined, cleanerPayout: 24, cleanerOnly: true }));
  });

  it("adds an extra charge to the job, for the client only, and reads the job again", async () => {
    let finishReading;
    const onRefresh = vi.fn(() => new Promise((resolve) => { finishReading = resolve; }));
    addAdditionalFee.mockResolvedValue();
    show({ clientPrice: 180, cleanerPayout: 90 }, undefined, onRefresh);
    expect(screen.queryByText("Extra charge")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add extra charge" }));
    expect(screen.queryByLabelText("Job")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Add charge" }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
    expect(addAdditionalFee).toHaveBeenCalledExactlyOnceWith("example-job", { id: expect.any(String), amountCents: 4000, reason: "" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Add extra charge" })).toBeDisabled());
    finishReading();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add extra charge" })).toHaveFocus());
  });

  it("shows the extra charge beside the price, and offers to read the job again when only that failed", async () => {
    removeAdditionalFee.mockResolvedValue();
    const onRefresh = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue();
    show({ clientPrice: 180, cleanerPayout: 90, billing: { additionalFees: [
      { id: "fee-1", amountCents: 4000, reason: "Extra dirty" }, { id: "fee-2", amountCents: 1550, reason: "" }] } },
    undefined, onRefresh);
    const summary = screen.getByRole("region", { name: "Financial snapshot" });
    expect(within(summary).getByText("Extra charge").nextSibling).toHaveTextContent("$55.50");
    fireEvent.click(screen.getByRole("button", { name: "Remove · Extra dirty · $40.00" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to refresh. This is the last information loaded.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(removeAdditionalFee).toHaveBeenCalledExactlyOnceWith("example-job", "fee-1");
  });

  it.each([["archived", { archivedAt: "2026-11-20" }], ["cancelled", { operationalStatus: "CANCELLED" }]])(
    "keeps the extra charge of an %s job as it was", (_state, change) => {
      show({ clientPrice: 180, cleanerPayout: 90, billing: { additionalFees: [{ id: "fee-1", amountCents: 4000 }] }, ...change });
      expect(screen.getByText("$40.00")).toBeVisible();
      expect(screen.queryByRole("button", { name: /extra charge|Remove/i })).not.toBeInTheDocument();
    });

  it("keeps the recorded legacy amount visible and locks editing after payment", () => {
    show({ payoutId: "example-payout", cleanerPayout: 200 });
    expect(screen.getByText("$200.00")).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit prices" })).toBeDisabled();
  });
});
