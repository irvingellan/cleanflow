import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "./i18n/translations.js";

// A checklist notice opens the checklist itself, and leaving it returns to the Inbox.
const calls = vi.hoisted(() => ({ getJob: vi.fn(), open: vi.fn(), settleReview: vi.fn(), run: { id: "run" } }));
vi.mock("./features/auth/authService.js", () => ({
  signInWithEmail: vi.fn(), signOutManager: vi.fn(),
  subscribeToAuthState: (callback) => { callback({ uid: "synthetic-manager" }); return () => {}; },
}));
vi.mock("./features/auth/ManagerAccessBoundary.jsx", () => ({ ManagerAccessBoundary: ({ children }) => children }));
vi.mock("./features/notifications/useOneSignalIdentity.js", () => ({ useOneSignalIdentity: () => {} }));
vi.mock("./features/telemetry/useManagerPageLoadTelemetry.js", () => ({ useManagerPageLoadTelemetry: () => {} }));
vi.mock("./components/shell/AppShell.jsx", () => ({
  AppShell: ({ inbox, children }) => <><button onClick={inbox.onSelect}>inbox</button>{children}</>,
}));
vi.mock("./features/notifications/notificationInboxMode.js", () => ({ notificationInboxEnabled: () => true }));
vi.mock("./features/notifications/NotificationInbox.jsx", () => ({
  useNotificationInbox: () => ({
    state: "ready", items: [], refresh: () => {}, open: calls.open, settleReview: calls.settleReview,
  }),
  NotificationInboxBadge: () => null,
  NotificationInbox: ({ onOpen, onPosition, restore }) => <>
    <h2>Inbox screen</h2>
    <p>{restore ? `restored ${restore.scrollY} ${restore.filter} ${restore.notice || "no notice"}` : "fresh"}</p>
    {["checklist", "interest"].map((initialFocus) => <button key={initialFocus} onClick={() => {
      onPosition({ scrollY: 640, filter: "unread" });
      onOpen({ kind: "JOB", jobId: "authorized-job" }, { initialFocus });
    }}>open {initialFocus}</button>)}
  </>,
}));
vi.mock("./features/dashboard/Dashboard.jsx", () => ({
  Dashboard: ({ onOpenNotice }) => <><h2>Home screen</h2>
    <button onClick={() => onOpenNotice({ id: "home-notice", type: "CHECKLIST_READY_FOR_REVIEW" })}>review from home</button></>,
}));
vi.mock("./features/dashboard/useDashboardController.js", () => ({ useDashboardController: () => ({}) }));
vi.mock("./features/jobs/JobsPage.jsx", () => ({ JobsPage: () => <h2>Services screen</h2> }));
vi.mock("./features/jobs/JobDetail.jsx", () => ({
  JobDetail: ({ job, onBack }) => <><h2>{job.propertyName}</h2><button onClick={onBack}>job back</button></>,
}));
vi.mock("./features/checklists/ChecklistRunDetail.jsx", () => ({
  ChecklistRunDetail: ({ onBack, onApproved }) => <><h2>Checklist screen</h2>
    <button onClick={onBack}>checklist back</button><button onClick={() => onApproved?.()}>approve</button></>,
}));
vi.mock("./features/jobs/jobService.js", async (original) => ({ ...(await original()), getJobById: calls.getJob }));
vi.mock("./features/jobs/useJobsWorklist.js", () => ({
  useJobsWorklist: () => ({ jobs: [], cleaners: [], setFilters: () => {}, resetPagination: () => {} }),
}));
vi.mock("./features/jobs/useJobDetailController.js", async () => {
  const { useState } = await import("react");
  return { useJobDetailController: () => {
    const [job, setJob] = useState(null);
    return { job, detail: { checklistRun: job ? calls.run : null },
      offerFlow: { availableCleaners: [], clearOffersCreatedCount: () => {} }, actions: {},
      openJob: setJob, closeJob: () => setJob(null) };
  } };
});
vi.mock("./features/cleaners/useCleanersController.js", () => ({ useCleanersController: () => ({ directory: { cleaners: [] }, profile: {} }) }));
vi.mock("./features/clients/useClientsController.js", () => ({ useClientsController: () => ({ directory: { clients: [] }, detail: {} }) }));
vi.mock("./features/payouts/usePayoutsController.js", () => ({ usePayoutsController: () => ({ directory: {}, review: {}, proof: {} }) }));
vi.mock("./features/properties/usePropertiesController.js", () => ({ usePropertiesController: () => ({ directory: { properties: [] }, selection: { clearProperty: () => {} } }) }));
vi.mock("./features/dev-center/useDevCenterController.js", () => ({ useDevCenterController: () => ({ access: { authorized: false } }) }));
import App from "./App.jsx";

beforeEach(() => {
  vi.clearAllMocks();
  calls.run = { id: "run" };
  window.history.replaceState(null, "", "/");
  localStorage.setItem("cleanflow-language", "en");
  calls.getJob.mockResolvedValue({ id: "authorized-job", propertyName: "Authorized job" });
});

async function openInbox() {
  render(<TranslationProvider><App /></TranslationProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "inbox", exact: true }, { timeout: 5000 }));
  expect(await screen.findByText("fresh")).toBeVisible();
}

describe("Checklist review from Home", () => {
  it.each([["approve", 1], ["checklist back", 0]])("takes the review off the list at once only when approved: %s", async (leave, settled) => {
    calls.open.mockResolvedValue({ state: "opened", destination: { kind: "JOB", jobId: "authorized-job" } });
    render(<TranslationProvider><App /></TranslationProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "review from home" }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole("button", { name: leave }));
    expect(await screen.findByRole("heading", { name: "Home screen" })).toBeVisible();
    expect(calls.settleReview).toHaveBeenCalledTimes(settled);
    if (settled) expect(calls.settleReview).toHaveBeenCalledWith("home-notice");
  });
});

describe("Checklist review from the Inbox", () => {
  it("opens the checklist itself and goes back to the same place in the Inbox with one click", async () => {
    await openInbox();
    fireEvent.click(screen.getByRole("button", { name: "open checklist" }));
    expect(await screen.findByRole("heading", { name: "Checklist screen" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Authorized job" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "checklist back" }));
    expect(screen.getByText("restored 640 unread no notice")).toBeVisible();
  });

  it("returns to the Inbox with a confirmation after the approval", async () => {
    await openInbox();
    fireEvent.click(screen.getByRole("button", { name: "open checklist" }));
    fireEvent.click(await screen.findByRole("button", { name: "approve" }));
    expect(screen.getByText("restored 640 unread inbox.checklistApproved")).toBeVisible();
  });

  it("shows the service when the notice has no checklist to review", async () => {
    calls.run = null;
    await openInbox();
    fireEvent.click(screen.getByRole("button", { name: "open checklist" }));
    expect(await screen.findByRole("heading", { name: "Authorized job" })).toBeVisible();
  });

  it("goes back to the Inbox from a service opened by any other notice", async () => {
    await openInbox();
    fireEvent.click(screen.getByRole("button", { name: "open interest" }));
    expect(await screen.findByRole("heading", { name: "Authorized job" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "job back" }));
    expect(screen.getByText("restored 640 unread no notice")).toBeVisible();
  });
});
