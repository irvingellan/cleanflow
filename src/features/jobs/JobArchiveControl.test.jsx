import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { JobArchiveControl } from "./JobArchiveControl.jsx";

const job = { id: "job-a", schemaVersion: 2, operationalStatus: "ASSIGNED", assignedCleanerIds: ["cleaner-a"] };
const show = (props) => render(<TranslationProvider><JobArchiveControl job={job} currentUid="manager-a" {...props} /></TranslationProvider>);

it("asks for a reason, warns about the cleaner and sends both answers", async () => {
  const onArchive = vi.fn().mockResolvedValue();
  show({ onArchive });
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(screen.getByText("The assigned cleaner will be notified of the cancellation.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();

  fireEvent.click(screen.getByRole("radio", { name: "Other" }));
  expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Describe the reason" }), { target: { value: "Test text" } });
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(onArchive).toHaveBeenCalledWith({ reason: "OTHER", note: "Test text" }));
});

it("goes back without deleting and forgets the answers", () => {
  const onArchive = vi.fn();
  show({ onArchive, job: { ...job, operationalStatus: "UNASSIGNED", assignedCleanerIds: [] } });
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(screen.queryByText(/will be notified/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "The client cancelled" }));
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(screen.getByRole("radio", { name: "The client cancelled" })).not.toBeChecked();
  expect(onArchive).not.toHaveBeenCalled();
});

it("shows the reason on a deleted service", () => {
  show({ job: { ...job, archivedAt: true, archivedBy: "manager-a", archiveReason: "MISTAKE_OR_DUPLICATE" } });
  expect(screen.getByText("Deleted by you — Created by mistake or duplicated")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
});
