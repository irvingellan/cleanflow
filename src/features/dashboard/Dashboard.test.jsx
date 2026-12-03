import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTranslation, TranslationProvider } from "../../i18n/translations.js";
import { Dashboard } from "./Dashboard.jsx";

function localDateKey(daysFromToday) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromToday);
  return date.toISOString().slice(0, 10);
}

function DashboardHarness({ dashboardData }) {
  const { translate } = useTranslation();

  return (
    <Dashboard
      dashboardData={dashboardData}
      isLoading={false}
      hasError={false}
      translate={translate}
      onRefresh={() => {}}
      onOpenJob={() => {}}
      onShowJobs={() => {}}
      onShowJobsWithFilter={() => {}}
    />
  );
}

function renderDashboard(language = "en") {
  window.localStorage.setItem("cleanflow-language", language);

  const dashboardData = {
    counts: {},
    attentionJobs: [
      {
        id: "today-unassigned",
        propertyName: "Today Property",
        scheduledDate: localDateKey(0),
        operationalStatus: "UNASSIGNED",
      },
      ...Array.from({ length: 6 }, (_, index) => ({
        id: `old-unassigned-${index}`,
        propertyName: `Old August Property ${index + 1}`,
        scheduledDate: `2026-08-${String(index + 1).padStart(2, "0")}`,
        operationalStatus: "UNASSIGNED",
      })),
      {
        id: "tomorrow-unassigned",
        propertyName: "Tomorrow Property",
        scheduledDate: localDateKey(1),
        operationalStatus: "UNASSIGNED",
      },
      {
        id: "today-assigned",
        propertyName: "Assigned Property",
        scheduledDate: localDateKey(0),
        assignedCleanerId: "cleaner-1",
        operationalStatus: "ASSIGNED",
      },
    ],
    offersByJob: {},
    pendingOffersByJob: {},
    cleanerNamesById: { "cleaner-1": "Ana" },
    openIssues: [],
    next48HoursJobs: [
      {
        id: "today-unassigned",
        propertyName: "Today Property",
        scheduledDate: localDateKey(0),
        operationalStatus: "UNASSIGNED",
      },
      {
        id: "tomorrow-unassigned",
        propertyName: "Tomorrow Property",
        scheduledDate: localDateKey(1),
        operationalStatus: "UNASSIGNED",
      },
      {
        id: "today-assigned",
        propertyName: "Assigned Property",
        scheduledDate: localDateKey(0),
        assignedCleanerId: "cleaner-1",
        operationalStatus: "ASSIGNED",
      },
    ],
    recentlyCompletedJobs: [],
  };

  return render(
    <TranslationProvider>
      <DashboardHarness dashboardData={dashboardData} />
    </TranslationProvider>,
  );
}

describe("Dashboard near-term cleaner attention", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 8, 12));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("counts only Jobs awaiting current schedule responses in the upcoming list", () => {
    window.localStorage.setItem("cleanflow-language", "en");
    const assigned = {
      id: "pending", propertyName: "Current Slot", scheduledDate: localDateKey(0),
      operationalStatus: "ASSIGNED", assignedCleanerIds: ["ana", "becca"], scheduleRevision: 2,
      scheduleConfirmation: { revision: 2, byCleaner: {
        ana: { assignmentId: "a", state: "PENDING" },
        becca: { assignmentId: "b", state: "CONFIRMED" },
      } },
    };
    const stale = { ...assigned, id: "stale", propertyName: "Newer Slot", scheduleRevision: 3 };
    const legacy = { ...assigned, id: "legacy", propertyName: "Legacy Slot", assignedCleanerIds: undefined,
      assignedCleanerId: "ana", scheduleConfirmation: { revision: 2, byCleaner: { ana: { state: "PENDING", assignmentId: null } } } };
    render(<TranslationProvider><DashboardHarness dashboardData={{ next48HoursJobs: [assigned, stale, legacy] }} /></TranslationProvider>);
    expect(screen.getByText("Jobs awaiting confirmation of the new date: 2")).toBeVisible();
    expect(screen.getByRole("button", { name: /Current Slot.*Awaiting confirmation of the new date.*Pending responses: 1/i })).toBeVisible();
    expect(screen.getByRole("button", { name: /Newer Slot/i })).not.toHaveTextContent("Awaiting confirmation of the new date");
  });

  it.each(["en", "pt", "es"])("shows a usable localized retry instead of loading after failure (%s)", (language) => {
    const retry = vi.fn();
    window.localStorage.setItem("cleanflow-language", language);
    function Failure() {
      const { translate } = useTranslation();
      return <Dashboard isLoading={false} hasError translate={translate} onRefresh={retry} />;
    }
    render(<TranslationProvider><Failure /></TranslationProvider>);
    expect(screen.getByRole("alert")).toBeVisible();
    fireEvent.click(screen.getByRole("button"));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("makes today and tomorrow unassigned Jobs explicit without flagging assigned Jobs", () => {
    renderDashboard();

    const attentionList = document.querySelector(".attention-list");

    expect(attentionList).not.toBeNull();
    expect(within(attentionList).getByText("Today — no cleaner assigned")).toBeVisible();
    expect(within(attentionList).getByText("Tomorrow — no cleaner assigned")).toBeVisible();
    expect(within(attentionList).getByText("Today Property")).toBeVisible();
    expect(within(attentionList).getByText("Tomorrow Property")).toBeVisible();
    expect(within(attentionList).getByText("Old August Property 1")).toBeVisible();
    expect(within(attentionList).queryByText("Assigned Property")).not.toBeInTheDocument();

    const attentionLabels = Array.from(
      attentionList.querySelectorAll(".attention-item__label"),
      (label) => label.textContent,
    );
    expect(attentionLabels.slice(0, 2)).toEqual([
      "Today — no cleaner assigned",
      "Tomorrow — no cleaner assigned",
    ]);
  });

  it.each([
    ["pt", "Hoje — sem cleaner atribuída", "Amanhã — sem cleaner atribuída"],
    ["es", "Hoy — sin cleaner asignada", "Mañana — sin cleaner asignada"],
  ])("localizes the near-term attention labels in %s", (language, today, tomorrow) => {
    renderDashboard(language);

    expect(screen.getByText(today)).toBeVisible();
    expect(screen.getByText(tomorrow)).toBeVisible();
  });

  it("keeps Today and Tomorrow groups in the existing Next 48 Hours section", () => {
    renderDashboard();

    expect(screen.getByRole("heading", { name: "Next 48 hours" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Today" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Tomorrow" })).toBeVisible();
  });

  it("reuses the shared scroll-to-top control after meaningful Dashboard scrolling", () => {
    let scrollY = 0;
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => scrollY,
    });

    renderDashboard();

    expect(screen.queryByRole("button", { name: "Back to top" })).not.toBeInTheDocument();
    scrollY = 401;
    fireEvent.scroll(window);
    expect(screen.getByRole("button", { name: "Back to top" })).toBeVisible();
  });
});

describe("assignment horizon", () => {
  it("keeps far services out of Needs attention, sums them in one planning line and keeps the count calm", () => {
    const onShowJobsWithFilter = vi.fn();
    const far = { id: "far", propertyName: "Far house", scheduledDate: "2027-05-16", operationalStatus: "UNASSIGNED" };
    function Harness() {
      const { translate } = useTranslation();
      return (
        <Dashboard translate={translate} onShowJobsWithFilter={onShowJobsWithFilter} onRefresh={vi.fn()} onOpenJob={vi.fn()} onShowJobs={vi.fn()}
          dashboardData={{
            counts: { needsAssignment: 9, needsAssignmentSoon: 0 },
            attentionJobs: [far],
            laterAssignment: { count: 9, after: "2026-12-16", firstDate: "2027-05-16" },
          }} />
      );
    }
    localStorage.setItem("cleanflow-language", "en");
    render(<TranslationProvider><Harness /></TranslationProvider>);
    expect(screen.queryByText("Far house")).not.toBeInTheDocument();
    const line = screen.getByRole("button", { name: /9 services without a cleaner after/ });
    fireEvent.click(line);
    expect(onShowJobsWithFilter).toHaveBeenCalledWith("needs-assignment");
    expect(document.querySelector(".summary-card--warning")).toBeNull();
  });
});
