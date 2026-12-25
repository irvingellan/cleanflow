import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./workedTimeService.js", () => ({
  approveWorkedTime: vi.fn(), refreshApprovedClientHours: vi.fn(), removeWorkedTimeApproval: vi.fn(),
  subscribeToJobWorkActivity: vi.fn(() => () => {}),
}));

const { JobWorkedTime } = await import("./JobWorkedTime.jsx");

const job = { id: "job-1", operationalStatus: "COMPLETED", pay: { mode: "HOURLY", rateCents: 2500 } };
const assignments = [
  { id: "a1", cleanerId: "c1", reportedWork: { minutes: 195, submittedMinutes: 195, start: "09:05", end: "12:20" } },
  { id: "a2", cleanerId: "c2", reportedWork: { minutes: 60 } },
];
// 9:12 AM and 12:31 PM in Pacific time (PST, UTC−8).
const record = { firstActionAt: new Date("2026-12-03T17:12:00Z"), lastActionAt: new Date("2026-12-03T20:31:00Z"),
  checklistSentAt: new Date("2026-12-03T20:31:00Z"), firstActionSource: "CHECKLIST_ANSWER" };

function show(subscribe) {
  return render(<JobWorkedTime job={job} assignments={assignments} roster={["c1", "c2"]} names={["Ana", "Bia"]}
    language="en" checklistStatus="READY_FOR_REVIEW" subscribeWorkActivity={subscribe} />);
}

describe("manager hours with the app's own record", () => {
  it("puts the typed times next to what the app saved by itself", () => {
    const stop = vi.fn();
    const subscribe = vi.fn((jobId, onChange) => { onChange({ c1: record }); return stop; });
    const { unmount } = show(subscribe);
    expect(subscribe).toHaveBeenCalledWith("job-1", expect.any(Function), expect.any(Function));
    expect(screen.getByText("Waiting for approval · 9:05 AM – 12:20 PM · 3 h 15 min")).toBeVisible();
    expect(screen.getByText("App record: first checklist action 9:12 AM · checklist sent 12:31 PM (≈ 3 h 19 min)")).toBeVisible();
    expect(screen.getByText("App record: No checklist activity yet")).toBeVisible();
    // The record sits under her hours, before the manager approves.
    const recordLine = screen.getByText(/App record: first checklist action/);
    const approve = screen.getAllByRole("button", { name: "Approve hours" })[0];
    expect(recordLine.compareDocumentPosition(approve) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/It is not the arrival time/)).toBeVisible();
    unmount();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("shows the last action while the checklist is not sent yet", () => {
    const working = { firstActionAt: record.firstActionAt, lastActionAt: new Date("2026-12-03T19:40:00Z") };
    show((jobId, onChange) => { onChange({ c1: working }); return () => {}; });
    expect(screen.getByText("App record: first checklist action 9:12 AM · last action 11:40 AM (≈ 2 h 28 min)")).toBeVisible();
  });

  it("shows the first photo as its own start signal", () => {
    const answered = { ...record, firstPhotoAt: new Date("2026-12-03T17:20:00Z") };
    const { unmount } = show((jobId, onChange) => { onChange({ c1: answered }); return () => {}; });
    expect(screen.getByText("App record: first checklist action 9:12 AM · first photo 9:20 AM · checklist sent 12:31 PM (≈ 3 h 19 min)")).toBeVisible();
    unmount();
    const photoFirst = { ...record, firstActionSource: "CHECKLIST_PHOTO", firstPhotoAt: record.firstActionAt };
    show((jobId, onChange) => { onChange({ c1: photoFirst }); return () => {}; });
    expect(screen.getByText("App record: first photo 9:12 AM · checklist sent 12:31 PM (≈ 3 h 19 min)")).toBeVisible();
  });

  it("keeps the hours working when the record cannot be read", () => {
    show((jobId, onChange, onError) => { onError(new Error("permission-denied")); return () => {}; });
    expect(screen.getByText("Waiting for approval · 9:05 AM – 12:20 PM · 3 h 15 min")).toBeVisible();
    expect(screen.queryByText(/App record/)).not.toBeInTheDocument();
  });
});
