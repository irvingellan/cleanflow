import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTranslation, TranslationProvider } from "../../i18n/translations.js";
import { Dashboard } from "./Dashboard.jsx";

function localDateKey(daysFromToday) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromToday);
  return date.toISOString().slice(0, 10);
}

function DashboardHarness({ dashboardData, isLoading = false, hasError = false }) {
  const { translate } = useTranslation();

  return (
    <Dashboard
      dashboardData={dashboardData}
      isLoading={isLoading}
      hasError={hasError}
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

describe("refreshing", () => {
  const show = (props) => {
    window.localStorage.setItem("cleanflow-language", "en");
    render(<TranslationProvider><DashboardHarness {...props} /></TranslationProvider>);
  };
  const loaded = { counts: { today: 7 } };

  it("asks to wait only before the first load", () => {
    show({ isLoading: true, dashboardData: null });
    expect(screen.getByRole("status")).toHaveTextContent("Loading dashboard…");
    expect(screen.queryByRole("heading", { name: "Operations dashboard" })).toBeNull();
  });

  it("keeps the loaded information on screen and marks the refresh button as busy", () => {
    show({ isLoading: true, dashboardData: loaded });
    expect(screen.queryByText("Loading dashboard…")).toBeNull();
    expect(screen.getByRole("button", { name: /^Today/ })).toHaveTextContent("7");
    expect(screen.getByRole("button", { name: "Refresh dashboard" })).toHaveAttribute("aria-busy", "true");
  });

  it("keeps the loaded information and says so when it cannot refresh", () => {
    show({ hasError: true, dashboardData: loaded });
    expect(screen.getByRole("alert")).toHaveTextContent("Unable to refresh. This is the last information loaded.");
    expect(screen.getByRole("button", { name: /^Today/ })).toHaveTextContent("7");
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
    const line = screen.getByRole("button", { name: /9 jobs without a cleaner after/ });
    fireEvent.click(line);
    expect(onShowJobsWithFilter).toHaveBeenCalledWith("needs-assignment");
    expect(document.querySelector(".summary-card--warning")).toBeNull();
  });
});

describe("a repetition without a cleaner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 28, 12)); // before its first date
  });
  afterEach(() => vi.useRealTimers());

  const weekly = (scheduledDate) => ({
    id: scheduledDate, propertyName: "Cedar House", scheduledDate, operationalStatus: "UNASSIGNED",
    repeat: { seriesId: "weekly", frequency: "WEEKLY", weekdays: [5] },
  });
  const show = (language, openInRepeat) => {
    localStorage.setItem("cleanflow-language", language);
    render(<TranslationProvider><DashboardHarness dashboardData={{ attentionJobs: [weekly("2027-01-01"), weekly("2027-01-08")], openInRepeat }} /></TranslationProvider>);
    return screen.getAllByRole("button", { name: /Cedar House/ });
  };

  it.each([
    ["en", "Every Friday: 9 jobs without a cleaner"],
    ["pt", "Toda sexta-feira: 9 serviços sem cleaner"],
    ["es", "Todos los viernes: 9 servicios sin cleaner"],
  ])("says in %s how many services wait for the same decision, only on the next one", (language, text) => {
    const [next, following] = show(language, { "2027-01-01": 9 });
    expect(next).toHaveTextContent(text);
    expect(following).not.toHaveTextContent(text);
  });

  it("reads like any other service when it speaks only for itself", () => {
    const [next] = show("en", {});
    expect(next).toHaveTextContent("No offers have been sent.");
  });
});

describe("days on Home", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 23, 12)); // a Wednesday
    window.localStorage.setItem("cleanflow-language", "en");
  });
  afterEach(() => vi.useRealTimers());

  const show = (dashboardData) => render(
    <TranslationProvider><DashboardHarness dashboardData={dashboardData} /></TranslationProvider>,
  );

  it("names each upcoming day with its date and how many jobs it has", () => {
    const job = { propertyName: "Seaside House", operationalStatus: "UNASSIGNED" };
    show({ next48HoursJobs: [
      { ...job, id: "a", scheduledDate: "2026-12-23" },
      { ...job, id: "b", scheduledDate: "2026-12-23" },
      { ...job, id: "c", scheduledDate: "2026-12-25" },
    ] });
    expect(within(screen.getByRole("region", { name: "Today" })).getByRole("heading"))
      .toHaveTextContent(/^Today Wednesday, December 23 2 jobs$/);
    expect(screen.getByRole("heading", { name: "Friday December 25 1 job" })).toBeVisible();
  });

  it.each([["en", "1:30 PM", "PM"], ["pt", "13:30", undefined], ["es", "1:30 p.m.", "p.m."]])("writes the time of each service the way a reader of %s does", (language, time, period) => {
    window.localStorage.setItem("cleanflow-language", language);
    const job = { id: "a", propertyName: "Seaside House", operationalStatus: "UNASSIGNED", scheduledDate: "2026-12-23", scheduledStart: "13:30" };
    const { container } = show({ next48HoursJobs: [job, { ...job, id: "b", scheduledStart: "" }], attentionJobs: [job] });
    const plain = (element) => element.textContent.replace(/\s/g, " ");
    const [first, second] = container.querySelectorAll(".cf-timeline__time");
    expect(plain(first)).toBe(time);
    expect(first.querySelector("small")?.textContent).toBe(period);
    expect(plain(second)).toBe("—");
    expect(plain(container.querySelector(".cf-queue-row__when"))).toContain(` · ${time} · `);
  });

  it("names who has each service, and says as a status whether the reminder went out", () => {
    window.localStorage.setItem("cleanflow-language", "en");
    const job = { propertyName: "Seaside House", scheduledDate: "2026-12-23", scheduledStart: "13:30", scheduleRevision: 1 };
    const assigned = { ...job, operationalStatus: "ASSIGNED", assignedCleanerId: "ana", assignedCleanerName: "Ana Souza", schemaVersion: 2, assignedCleanerIds: ["ana"] };
    const { container } = show({ next48HoursJobs: [
      { ...job, id: "a", operationalStatus: "UNASSIGNED" }, { ...job, id: "b", operationalStatus: "OFFERED" },
      { ...assigned, id: "c" }, { ...assigned, id: "d", cleanerReminders: { ana: { scheduleRevision: 1 } } },
      { ...assigned, id: "e", visitConfirmations: { ana: { scheduleRevision: 1 } } },
      { ...assigned, id: "f", assignedCleanerIds: ["ana", "bia"], visitConfirmations: { ana: { scheduleRevision: 1 }, bia: { scheduleRevision: 1 } } },
    ] });
    const rows = [...container.querySelectorAll(".cf-timeline__row")];
    const text = (selector) => rows.map((row) => row.querySelector(selector)?.textContent);
    expect(text(".dashboard-next-item__cleaner").slice(0, 2)).toEqual([undefined, "No cleaner yet"]);
    expect(text(".dashboard-next-item__reminder")).toEqual([undefined, undefined, "Reminder pending", "Reminder sent", "Cleaner confirmed", "Cleaners confirmed"]);
  });

  it("writes the date of a finished job once, and both dates when it was finished on another day", () => {
    const finishedAt = (...when) => ({ toDate: () => new Date(2026, 11, ...when) });
    show({ recentlyCompletedJobs: [
      { id: "same", propertyName: "Seaside House", scheduledDate: "2026-12-22", completedAt: finishedAt(22, 15, 5) },
      { id: "later", propertyName: "Garden Flat", scheduledDate: "2026-12-20", completedAt: finishedAt(21, 9, 30) },
      { id: "unknown", propertyName: "Hill Cabin", scheduledDate: "2026-12-19" },
    ] });
    const row = (name) => screen.getByRole("button", { name: new RegExp(name) });
    expect(row("Seaside House").textContent.match(/Dec 22, 2026/g)).toHaveLength(1);
    expect(row("Seaside House")).toHaveTextContent(/3:05\sPM/);
    expect(row("Garden Flat")).toHaveTextContent("Dec 20, 2026");
    expect(row("Garden Flat")).toHaveTextContent(/Dec 21, 2026, 9:30\sAM/);
    expect(row("Hill Cabin")).toHaveTextContent("Completion time unavailable");
  });

  it("marks today in the week and draws no bar for a day without jobs", () => {
    show({ weeklySummary: { scheduled: 3, dailyLoad: [
      { date: "2026-12-22", count: 0 }, { date: "2026-12-23", count: 3 }, { date: "2026-12-24", count: 1 },
    ] } });
    const week = document.querySelector(".dashboard-week--end");
    const today = week.querySelector('[aria-current="date"]');
    expect(today).toHaveTextContent("Wed");
    expect(week.querySelectorAll('[aria-current="date"]')).toHaveLength(1);
    expect([...week.querySelectorAll(".dashboard-week__bar")].map((bar) => bar.childElementCount)).toEqual([0, 1, 1]);
  });
});
