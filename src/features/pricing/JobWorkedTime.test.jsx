import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./workedTimeService.js", () => ({
  approveWorkedTime: vi.fn(), refreshApprovedClientHours: vi.fn(), removeWorkedTimeApproval: vi.fn(),
  subscribeToJobWorkActivity: vi.fn(() => () => {}),
}));

const { JobWorkedTime } = await import("./JobWorkedTime.jsx");
const { approveWorkedTime } = await import("./workedTimeService.js");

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

describe("the manager types the hours without waiting for the cleaner", () => {
  // 2026-12-23, 2 PM in California.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T22:00:00Z") }); });
  afterEach(() => { vi.useRealTimers(); approveWorkedTime.mockReset(); });

  const service = { id: "job-2", operationalStatus: "ASSIGNED", scheduledDate: "2026-12-22",
    pay: { mode: "HOURLY", rateCents: 2500 }, billing: { mode: "HOURLY", hourlyRateCents: 4500 } };
  const team = [{ id: "a1", cleanerId: "c1" }, { id: "a2", cleanerId: "c2" }];
  const renderFor = (props = {}) => {
    const onRefresh = vi.fn().mockResolvedValue();
    const view = render(<JobWorkedTime job={service} assignments={team.slice(0, 1)} roster={["c1"]} names={["Ana"]}
      language="en" checklistStatus={undefined} isChecklistKnown onRefresh={onRefresh} subscribeWorkActivity={() => () => {}} {...props} />);
    return { ...view, onRefresh };
  };
  const type = (scope, hours, minutes) => {
    fireEvent.change(scope.getByLabelText("Hours"), { target: { value: hours } });
    fireEvent.change(scope.getByLabelText("Minutes"), { target: { value: minutes } });
  };

  it("saves the hours of a past service and completes it in the same tap", async () => {
    approveWorkedTime.mockResolvedValue({ minutes: 210, payoutCents: 8750, completed: true });
    const { onRefresh } = renderFor();
    expect(screen.getByRole("heading", { name: "Cleaner hours" })).toBeVisible();
    expect(screen.getByText("You can add the hours here without waiting for the cleaner.")).toBeVisible();
    expect(screen.getByText("The job is also completed and counts in the weekly close.")).toBeVisible();
    type(screen, "3", "30");
    fireEvent.click(screen.getByRole("button", { name: "Save hours and complete job" }));
    await waitFor(() => expect(approveWorkedTime).toHaveBeenCalledWith("job-2", "a1", 210, { completeJob: true }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
    expect(await screen.findByText("Approved · 3 h 30 min · $87.50")).toBeVisible();
  });

  it("says only what helps to type them: no approval, no empty app record, no rounding", () => {
    renderFor({ subscribeWorkActivity: (jobId, onChange) => { onChange({}); return () => {}; } });
    expect(screen.queryByText("Hours to approve")).toBeNull();
    expect(screen.queryByText("Hours not reported")).toBeNull();
    expect(screen.queryByText(/App record|arrival time/)).toBeNull();
    type(screen, "3", "30");
    expect(screen.queryByText(/nearest 5 minutes/)).toBeNull();
    type(screen, "3", "32");
    expect(screen.getByText("Time rounds to the nearest 5 minutes.")).toBeVisible();
  });

  it("shows her pay for the typed hours before saving, with the rate she agreed to", () => {
    const { unmount } = renderFor({ assignments: [{ ...team[0], paySnapshot: { offeredPay: { mode: "HOURLY", rateCents: 3000 } } }] });
    expect(screen.getByText("Cleaner pay: $30.00 per hour")).toBeVisible();
    type(screen, "3", "32");
    // What will be saved: 3 h 30 min, never the 3 h 32 min she typed.
    expect(screen.getByText("Total: 3 h 30 min · $105.00")).toBeVisible();
    unmount();
    renderFor({ assignments: [{ ...team[0], sourceOfferId: "o1" }], offers: [{ id: "o1", cleanerId: "c1", offeredCompensation: 90 }] });
    type(screen, "3", "30");
    // A fixed agreement does not follow the hours.
    expect(screen.queryByText(/per hour/)).toBeNull();
    expect(screen.getByText("Total: 3 h 30 min")).toBeVisible();
  });

  it("opens on the service day and stays closed before it", () => {
    const { unmount } = renderFor({ job: { ...service, scheduledDate: "2026-12-23" } });
    expect(screen.getByRole("button", { name: "Save hours and complete job" })).toBeVisible();
    unmount();
    renderFor({ job: { ...service, scheduledDate: "2026-12-24" } });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Hours not reported")).toBeVisible();
    expect(screen.queryByText(/without waiting for the cleaner/)).toBeNull();
  });

  it("completes the service only with the last hours of the team", async () => {
    approveWorkedTime.mockResolvedValue({ minutes: 60, payoutCents: 2500 });
    const both = { assignments: team, roster: ["c1", "c2"], names: ["Ana", "Bia"] };
    const { unmount } = renderFor(both);
    expect(screen.queryByRole("button", { name: "Save hours and complete job" })).toBeNull();
    expect(screen.getByText("The hours count in the weekly close once the job is completed.")).toBeVisible();
    const ana = within(screen.getByRole("heading", { name: "Ana" }).parentElement);
    type(ana, "1", "0");
    fireEvent.click(ana.getByRole("button", { name: "Save hours" }));
    await waitFor(() => expect(approveWorkedTime).toHaveBeenCalledWith("job-2", "a1", 60, { completeJob: false }));
    unmount();
    renderFor({ ...both, assignments: [{ ...team[0], approvedWork: { minutes: 60 }, payoutCents: 2500 }, team[1]] });
    expect(screen.getByRole("button", { name: "Save hours and complete job" })).toBeVisible();
  });

  it("leaves a service with a checklist to its own way of finishing", () => {
    renderFor({ checklistStatus: "DRAFT" });
    expect(screen.getByRole("button", { name: "Save hours" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save hours and complete job" })).toBeNull();
    expect(screen.getByText("The hours count in the weekly close once the job is completed.")).toBeVisible();
  });

  it("waits for the checklist before offering to complete anything", () => {
    renderFor({ isChecklistKnown: false });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps asking for an approval when the cleaner already sent her hours", () => {
    renderFor({ checklistStatus: "READY_FOR_REVIEW", assignments: [{ ...team[0], reportedWork: { minutes: 90 } }] });
    expect(screen.getByRole("button", { name: "Approve hours" })).toBeVisible();
    expect(screen.queryByText(/without waiting for the cleaner/)).toBeNull();
  });

  it("says only save on a service that is already completed", () => {
    renderFor({ job: { ...service, operationalStatus: "COMPLETED" } });
    expect(screen.getByRole("button", { name: "Save hours" })).toBeVisible();
    expect(screen.queryByText(/weekly close/)).toBeNull();
  });
});
