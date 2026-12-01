import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../i18n/translations.js";
import { RecordEditButton, RecordPage, RecordServiceRow } from "./RecordPage.jsx";

function show(record, props = {}) {
  return render(
    <TranslationProvider>
      <RecordPage titleId="title" title="Sample House" status="Active" isActive record={record}
        onBack={vi.fn()} onSaveDataProvenance={vi.fn()} onArchive={vi.fn()} onRestore={vi.fn()}
        actions={<RecordEditButton label="Edit Sample House" onClick={props.onEdit} />}
        services={<p>Services</p>} {...props}>
        <p>Information</p>
      </RecordPage>
    </TranslationProvider>,
  ).container;
}

describe("RecordPage", () => {
  it("keeps the record source and delete in a closed area at the end", () => {
    const container = show({ id: "a", dataProvenance: "REAL" });
    const manage = container.querySelector(".record-page__manage");
    expect(manage).not.toHaveAttribute("open");
    expect(container.querySelector(".record-page__head")).not.toHaveTextContent("REAL");
    expect(screen.getByRole("heading", { name: "Sample House" })).toBeVisible();

    fireEvent.click(screen.getByText("Manage record"));
    expect(within(manage).getByText("REAL")).toBeInTheDocument();
    expect(within(manage).getByText("Review")).toBeInTheDocument();
    fireEvent.click(within(manage).getByText("Delete"));
    expect(within(manage).getByText("Remove from view?")).toBeInTheDocument();
  });

  it("labels a test record beside its status", () => {
    const container = show({ id: "a", dataProvenance: "DEMO" });
    expect(container.querySelector(".record-page__status")).toHaveTextContent("TEST");
  });

  it("shows Restore near the top only to people who can restore an archived record", () => {
    const archived = { id: "a", dataProvenance: "REAL", archivedAt: "2026-11-01" };
    const container = show(archived, { canRestore: true });
    const restore = screen.getByRole("button", { name: "Restore" });
    expect(container.querySelector(".record-page__manage")).not.toContainElement(restore);
    expect(screen.queryByText("Delete")).not.toBeInTheDocument();
  });

  it("hides Restore from everyone else", () => {
    show({ id: "a", dataProvenance: "REAL", archivedAt: "2026-11-01" });
    expect(screen.queryByRole("button", { name: "Restore" })).not.toBeInTheDocument();
  });

  it("shows a short Edit button that keeps the record name for screen readers", () => {
    const onEdit = vi.fn();
    show({ id: "a", dataProvenance: "REAL" }, { onEdit });
    const button = screen.getByRole("button", { name: "Edit Sample House" });
    expect(button).toHaveTextContent(/^Edit$/);
    fireEvent.click(button);
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});

describe("RecordServiceRow", () => {
  it("shows only the lines and amount chosen by its page", () => {
    const onOpen = vi.fn();
    const job = { id: "job", scheduledDate: "2026-11-30", scheduledStart: "09:00", operationalStatus: "ASSIGNED", clientPrice: 180, cleanerPayout: 110 };
    const { container } = render(
      <TranslationProvider><RecordServiceRow job={job} lines={["Sample House"]} amount="Cleaner payout: $110.00" onOpen={onOpen} /></TranslationProvider>,
    );
    expect(container).toHaveTextContent("Sample House");
    expect(container).toHaveTextContent("Cleaner payout: $110.00");
    expect(container).not.toHaveTextContent("180");
    expect(container.querySelector(".status-badge")).toHaveAttribute("data-stage", "ASSIGNED");
    fireEvent.click(screen.getByRole("button", { name: "View job" }));
    expect(onOpen).toHaveBeenCalledWith(job);
  });
});
