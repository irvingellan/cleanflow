import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../i18n/translations.js";
import { RecordEditButton, RecordPage } from "./RecordPage.jsx";

function show(record, props = {}) {
  return render(
    <TranslationProvider>
      <RecordPage titleId="title" title="Sample House" record={record}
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

  it("labels a test record under its name", () => {
    const container = show({ id: "a", dataProvenance: "DEMO" });
    expect(container.querySelector(".record-page__status")).toHaveTextContent("TEST");
  });

  it("says when a record is inactive, and leaves the line out when it is active", () => {
    const active = show({ id: "a", dataProvenance: "REAL", active: true });
    expect(active.querySelector(".record-page__status")).toBeEmptyDOMElement();
    const inactive = show({ id: "b", dataProvenance: "REAL", active: false });
    expect(inactive.querySelector(".record-page__status")).toHaveTextContent("Status: Inactive");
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
