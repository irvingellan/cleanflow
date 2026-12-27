import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { trackHistorySteps } from "../../test/historySteps.js";

// Characterization of the manager's view transitions: which screen each action
// opens, where "back" returns, which navigation item is active, and the URL of
// the two views that can be entered by address. Every screen is a stand-in that
// shows its name and one button per callback it receives.
const fixtures = vi.hoisted(() => ({
  devCenter: { authorized: false, isChecking: false },
  job: { id: "job-1", propertyName: "Job one", propertyId: "property-1" },
  property: { id: "property-1", name: "Property one" },
  cleaner: { id: "cleaner-1", name: "Cleaner one" },
  client: { id: "client-1", name: "Client one" },
  statementChoices: { period: { start: "2026-11-02", end: "2026-11-08" }, language: "pt", note: "Thank you" },
  payoutGroup: { cleaner: { id: "cleaner-1" }, jobs: [] },
  checklistRun: { id: "run-1" },
  createChecklistRun: async () => ({ id: "run-1" }),
  /** A save or a removal: answers at once, unless a test holds it. */
  save: async (record) => record,
  /** What a screen reads again when the person asks for it. */
  read: vi.fn(),
  readNotices: () => fixtures.read("notices"),
  houses: { properties: [] },
  callbacks: {},
}));

/** A screen stand-in: its name as a heading, and a button for each `on…` callback. */
const stub = vi.hoisted(() => (name, payloads = {}) => function ScreenStub(props) {
  fixtures.callbacks[name] = props;
  return (
    <section>
      <h2>{name}</h2>
      {Object.keys(props).filter((key) => /^on[A-Z]/.test(key) && typeof props[key] === "function").map((key) => (
        <button key={key} type="button" onClick={() => props[key](...[payloads[key]].flat())}>{`${name}: ${key}`}</button>
      ))}
    </section>
  );
});

vi.mock("../auth/authService.js", () => ({
  signInWithEmail: vi.fn(), signOutManager: vi.fn(), subscribeToAuthState: () => () => {},
}));
vi.mock("../notifications/useOneSignalIdentity.js", () => ({ useOneSignalIdentity: () => {} }));
vi.mock("../telemetry/useManagerPageLoadTelemetry.js", () => ({ useManagerPageLoadTelemetry: () => {} }));
vi.mock("./PullToRefresh.jsx", () => ({
  PullToRefresh: ({ onRefresh }) => <button type="button" onClick={onRefresh}>pull the page</button>,
}));
vi.mock("../../components/shell/AppShell.jsx", async () => {
  const { ScreenStage } = await import("../../components/shell/ScreenStage.jsx");
  return { AppShell: ({ items, primaryAction, inbox, screen: openScreen, record, level, home, children }) => <>
    <output>{[openScreen, record, level].join(" ")}</output>
    {items.map((item) => (
      <button key={item.key} aria-current={item.active ? "page" : undefined} onClick={item.onSelect}>{item.key}</button>
    ))}
    <button onClick={primaryAction.onSelect}>new service</button>
    {inbox && <button aria-current={inbox.active ? "page" : undefined} onClick={inbox.onSelect}>inbox</button>}
    <ScreenStage screen={openScreen} record={record} level={level} home={home}>{children}</ScreenStage>
  </> };
});
vi.mock("../notifications/NotificationInbox.jsx", () => ({
  useNotificationInbox: () => ({ state: "ready", items: [], open: vi.fn(), refresh: fixtures.readNotices }),
  NotificationInboxBadge: () => null,
  NotificationInbox: stub("Inbox", { onOpen: [{ kind: "JOB", jobId: "job-1" }, { initialFocus: "checklist" }] }),
}));
vi.mock("../dashboard/Dashboard.jsx", () => ({ Dashboard: stub("Dashboard", { onOpenJob: fixtures.job }) }));
vi.mock("../dashboard/useDashboardController.js", () => ({ useDashboardController: () => ({}) }));
vi.mock("../jobs/JobsPage.jsx", () => ({ JobsPage: stub("Jobs list", { onSelect: fixtures.job }) }));
vi.mock("../jobs/JobForm.jsx", () => ({ CreateCleaningForm: stub("New job", { onCreated: fixtures.job }) }));
vi.mock("../schedule-paste/PasteSchedulePage.jsx", () => ({ PasteSchedulePage: stub("Paste schedule", { onOpenJob: fixtures.job }) }));
vi.mock("../jobs/JobDetail.jsx", () => ({ JobDetail: stub("Job detail") }));
vi.mock("../jobs/JobWorkflowViews.jsx", () => ({
  AssignedCleanerJob: stub("Cleaner job"),
  IssueForm: stub("Issue form"),
  IssueSuccess: stub("Issue sent"),
  OfferCleaners: stub("Offer cleaners"),
}));
vi.mock("../checklists/ChecklistRunDetail.jsx", () => ({ ChecklistRunDetail: stub("Checklist") }));
vi.mock("../jobs/SandboxLifecyclePreview.jsx", () => ({ SandboxLifecyclePreview: stub("Lifecycle preview") }));
vi.mock("../jobs/jobService.js", async (original) => ({ ...(await original()), getJobById: async () => fixtures.job }));
vi.mock("../jobs/useJobsWorklist.js", () => ({
  useJobsWorklist: () => ({
    jobs: [], cleaners: [], setFilters: () => {}, resetPagination: () => {}, removeJob: () => {}, refresh: () => fixtures.read("services"),
  }),
}));
vi.mock("../jobs/useJobDetailController.js", async () => {
  const { useRef, useState } = await import("react");
  return { useJobDetailController: () => {
    const [job, setJob] = useState(null);
    const openJob = useRef(null);
    openJob.current = job;
    return {
      job, detail: {
        checklistRun: fixtures.checklistRun, isLoadingChecklistRun: !fixtures.checklistRun, offers: [], assignments: [],
        refreshChecklistRun: (of, how) => fixtures.read("checklist", of.id, how),
        refreshWorkedTime: async () => fixtures.read("service"),
      },
      offerFlow: { availableCleaners: [], clearOffersCreatedCount: () => {}, recordOffersCreated: () => Boolean(openJob.current) },
      actions: {
        createChecklistRun: async () => { const run = await fixtures.createChecklistRun(); return openJob.current && run; },
        archive: () => fixtures.save(),
      },
      openJob: setJob, closeJob: () => setJob(null), prepareJobDetailRefresh: () => {},
    };
  } };
});
vi.mock("../properties/PropertyDirectory.jsx", () => ({ PropertyDirectory: stub("Properties list", { onSelect: fixtures.property }) }));
vi.mock("../property-paste/PastePropertiesPage.jsx", () => ({ PastePropertiesPage: stub("Paste properties") }));
vi.mock("../property-paste/usePastedProperties.js", () => ({
  usePastedProperties: ({ isOpen }) => { fixtures.isPasteOpen = isOpen; return {}; },
}));
vi.mock("../properties/PropertyDetail.jsx", () => ({ PropertyDetail: stub("Property detail", { onOpenJob: fixtures.job }) }));
vi.mock("../properties/PropertyForm.jsx", () => ({
  PropertyForm: stub("New property"),
  PropertyEditForm: stub("Edit property"),
  PropertyClientLinkForm: stub("Link property to client"),
}));
vi.mock("../properties/usePropertiesController.js", async () => {
  const { useState } = await import("react");
  return { usePropertiesController: () => {
    const [selectedProperty, setSelectedProperty] = useState(null);
    return {
      directory: { ...fixtures.houses, retry: () => fixtures.read("properties") },
      selection: { selectedProperty, clearProperty: () => setSelectedProperty(null), openProperty: setSelectedProperty },
      saveProperty: () => fixtures.save(fixtures.property),
      linkClient: () => fixtures.save(),
      archive: () => fixtures.save(),
    };
  } };
});
vi.mock("../cleaners/CleanerDirectory.jsx", () => ({ CleanerDirectory: stub("Cleaners list", { onSelect: fixtures.cleaner }) }));
vi.mock("../cleaners/CleanerDetail.jsx", () => ({ CleanerDetail: stub("Cleaner detail", { onOpenJob: fixtures.job }) }));
vi.mock("../cleaners/CleanerProfileForm.jsx", () => ({
  CleanerProfileForm: stub("Cleaner form"),
  CleanerProfileSuccess: stub("Cleaner saved"),
}));
vi.mock("../cleaners/useCleanersController.js", async () => {
  const { useState } = await import("react");
  return { useCleanersController: () => {
    const [selectedCleaner, setSelectedCleaner] = useState(null);
    const [savedCleaner, setSavedCleaner] = useState(null);
    return {
      directory: { cleaners: [], retry: () => fixtures.read("cleaners") },
      profile: {
        selectedCleaner, savedCleaner, clearCleaner: () => { setSelectedCleaner(null); setSavedCleaner(null); },
        openCleaner: setSelectedCleaner, clearSavedCleaner: () => setSavedCleaner(null), archive: () => fixtures.save(),
        saveCleaner: async () => setSavedCleaner(await fixtures.save({ ...fixtures.cleaner, wasCreated: true })),
      },
    };
  } };
});
vi.mock("../cleaner-agenda/CleanerAgendaView.jsx", () => ({ CleanerAgendaView: stub("Cleaner agenda", { onOpenJob: fixtures.job }) }));
vi.mock("../cleaner-alerts/CleanerAlertsView.jsx", () => ({ CleanerAlertsView: stub("Cleaner alerts", { onOpenCleaner: fixtures.cleaner }) }));
vi.mock("../clients/ClientDirectory.jsx", () => ({ ClientDirectory: stub("Clients list", { onSelect: fixtures.client }) }));
vi.mock("../clients/ClientDetail.jsx", () => ({
  ClientDetail: stub("Client detail", { onOpenProperty: fixtures.property, onOpenJob: fixtures.job }),
}));
vi.mock("../billing/ClientStatementPage.jsx", () => ({
  ClientStatementPage: stub("Client statement", { onOpenJob: [fixtures.job, fixtures.statementChoices] }),
}));
vi.mock("../clients/ClientForm.jsx", () => ({ ClientForm: stub("Client form") }));
vi.mock("../clients/useClientsController.js", async () => {
  const { useState } = await import("react");
  return { useClientsController: () => {
    const [selectedClient, setSelectedClient] = useState(null);
    return {
      directory: { clients: [], retry: () => fixtures.read("clients") },
      detail: { selectedClient, clearClient: () => setSelectedClient(null), openClient: setSelectedClient },
      saveClient: () => fixtures.save(fixtures.client),
      archive: () => fixtures.save(),
    };
  } };
});
vi.mock("../payouts/PayoutViews.jsx", () => ({
  PayoutDirectory: stub("Payouts list", { onReview: fixtures.payoutGroup, onOpenJob: fixtures.job }),
  PayoutReview: stub("Payout review"),
}));
vi.mock("../payouts/usePayoutsController.js", async () => {
  const { useState } = await import("react");
  return { usePayoutsController: () => {
    const [selectedGroup, setSelectedGroup] = useState(null);
    return {
      directory: { refresh: () => fixtures.read("payouts") }, proof: {},
      review: {
        selectedGroup, resetPayoutView: () => setSelectedGroup(null), openReview: setSelectedGroup,
        recordPayoutComplete: () => setSelectedGroup(null),
      },
    };
  } };
});
vi.mock("../weekly-close/WeeklyClosePreview.jsx", () => ({ WeeklyClosePreview: stub("Weekly close", {
  onOpenJob: fixtures.job,
  onOpenStatement: [{ clientId: "client-1", clientName: "Client one", period: { start: "2026-11-09", end: "2026-11-15" } }, { selectedClient: "client-1" }],
}) }));
vi.mock("../dev-center/DevCenter.jsx", () => ({ DevCenter: stub("Developer center") }));
vi.mock("../dev-center/useDevCenterController.js", () => ({
  useDevCenterController: () => ({ access: { ...fixtures.devCenter } }),
}));
vi.mock("../telemetry/ManagerPageLoadDiagnostics.jsx", () => ({ ManagerPageLoadDiagnostics: stub("Load time diagnostics") }));

import { ManagerApplication } from "./ManagerApplication.jsx";

const screens = [
  "Dashboard", "Jobs list", "New job", "Paste schedule", "Job detail", "Offer cleaners", "Cleaner job", "Issue form", "Issue sent",
  "Checklist", "Properties list", "Paste properties", "Property detail", "New property", "Edit property", "Link property to client",
  "Cleaners list", "Cleaner detail", "Cleaner form", "Cleaner saved", "Cleaner agenda", "Cleaner alerts", "Clients list", "Client detail",
  "Client form", "Payouts list", "Payout review", "Weekly close", "Client statement", "Developer center", "Load time diagnostics", "Inbox",
];

function open(path = "/") {
  window.history.replaceState(null, "", path);
  render(
    <TranslationProvider>
      <ManagerApplication authUser={{ uid: "synthetic-manager" }} hasSignOutError={false} isSigningOut={false} onSignOut={() => {}} />
    </TranslationProvider>,
  );
}
/** Presses a navigation item, or the `callback` button of the screen called `name`. */
function press(name, callback) {
  fireEvent.click(screen.getByRole("button", { name: callback ? `${name}: ${callback}` : name, exact: true }));
}
/** The single screen on show, and the navigation item marked as current. */
function expectScreen(name, section) {
  const shown = screens.filter((candidate) => screen.queryByRole("heading", { name: candidate, exact: true }));
  expect(shown).toEqual([name]);
  if (section) expect(screen.getByRole("button", { name: section, exact: true })).toHaveAttribute("aria-current", "page");
}

let history = null;
afterEach(() => {
  history?.restore();
  history = null;
});
beforeEach(() => {
  localStorage.setItem("cleanflow-language", "en");
  Object.assign(fixtures.devCenter, { authorized: false, isChecking: false });
  Object.assign(fixtures, {
    checklistRun: { id: "run-1" }, createChecklistRun: async () => ({ id: "run-1" }),
    save: async (record) => record, houses: { properties: [] },
  });
});

describe("manager navigation", () => {
  it("starts on the Dashboard", () => {
    open();
    expectScreen("Dashboard", "dashboard");
  });

  it.each([
    ["dashboard", "Dashboard"],
    ["jobs", "Jobs list"],
    ["properties", "Properties list"],
    ["cleaners", "Cleaners list"],
    ["clients", "Clients list"],
    ["payouts", "Payouts list"],
  ])("the %s navigation item opens its list", (section, list) => {
    open();
    press("payouts");
    press(section);
    expectScreen(list, section);
  });

  it("shows the developer item only to an authorized developer, and it opens the Developer center", () => {
    open();
    expect(screen.queryByRole("button", { name: "dev-center" })).toBeNull();
    fixtures.devCenter.authorized = true;
    press("jobs");
    press("dev-center");
    expectScreen("Developer center", "dev-center");
  });

  it.each([
    ["dashboard", "Dashboard", "dashboard"],
    ["jobs", "Jobs list", "jobs"],
    ["properties", "Properties list", "properties"],
    ["payouts", "Payouts list", "payouts"],
    ["inbox", "Inbox"],
  ])("the primary action opens the new service form, which returns to the menu screen it was pressed on: %s", (item, list, section) => {
    open();
    press(item);
    press("new service");
    expectScreen("New job", "jobs");
    press("new service");
    press("New job", "onBack");
    expectScreen(list, section);
  });

  it.each([
    ["a record", []],
    ["the form of a property", [["Property detail", "onCreateCleaning"]]],
  ])("the primary action pressed on %s returns to the Jobs list", (_where, steps) => {
    open();
    press("new service");
    press("New job", "onBack");
    press("properties");
    press("Properties list", "onSelect");
    for (const step of steps) press(...step);
    press("new service");
    press("New job", "onBack");
    expectScreen("Jobs list", "jobs");
  });
});

describe("list, detail and back", () => {
  it("properties: list, detail, edit and back to each", () => {
    open();
    press("properties");
    press("Properties list", "onSelect");
    expectScreen("Property detail", "properties");
    press("Property detail", "onEdit");
    expectScreen("Edit property", "properties");
    press("Edit property", "onBack");
    expectScreen("Property detail", "properties");
    press("Property detail", "onLinkClient");
    expectScreen("Link property to client", "properties");
    press("Link property to client", "onBack");
    press("Property detail", "onBack");
    expectScreen("Properties list", "properties");
  });

  it("properties: the new property form returns to the list", () => {
    open();
    press("properties");
    press("Properties list", "onCreate");
    expectScreen("New property", "properties");
    press("New property", "onBack");
    expectScreen("Properties list", "properties");
  });

  it("properties: a new service started from a property returns to that property", () => {
    open();
    press("properties");
    press("Properties list", "onSelect");
    press("Property detail", "onCreateCleaning");
    expectScreen("New job", "properties");
    press("New job", "onBack");
    expectScreen("Property detail", "properties");
  });

  it("properties: a pasted list opens from the list and from the new property form, and leads back to the list", () => {
    open();
    press("properties");
    expect(fixtures.isPasteOpen).toBe(false);
    press("Properties list", "onPasteList");
    expectScreen("Paste properties", "properties");
    expect(fixtures.isPasteOpen).toBe(true);
    press("Paste properties", "onBack");
    expectScreen("Properties list", "properties");
    press("Properties list", "onCreate");
    press("New property", "onPasteList");
    expectScreen("Paste properties", "properties");
    press("Paste properties", "onSeeProperties");
    expectScreen("Properties list", "properties");
  });

  it("cleaners: list, detail, edit and back to each", () => {
    open();
    press("cleaners");
    press("Cleaners list", "onSelect");
    expectScreen("Cleaner detail", "cleaners");
    press("Cleaner detail", "onEdit");
    expectScreen("Cleaner form", "cleaners");
    press("Cleaner form", "onBack");
    expectScreen("Cleaner detail", "cleaners");
    press("Cleaner detail", "onBack");
    expectScreen("Cleaners list", "cleaners");
  });

  it("cleaners: the new cleaner form, the agenda and the alerts return to the list", () => {
    open();
    press("cleaners");
    press("Cleaners list", "onCreate");
    expectScreen("Cleaner form", "cleaners");
    press("Cleaner form", "onBack");
    press("Cleaners list", "onAgenda");
    expectScreen("Cleaner agenda", "cleaners");
    press("Cleaner agenda", "onBack");
    press("Cleaners list", "onAlerts");
    expectScreen("Cleaner alerts", "cleaners");
    press("Cleaner alerts", "onOpenCleaner");
    expectScreen("Cleaner detail", "cleaners");
    press("Cleaner detail", "onBack");
    expectScreen("Cleaners list", "cleaners");
  });

  it("clients: list, detail, edit and back to each", () => {
    open();
    press("clients");
    press("Clients list", "onSelect");
    expectScreen("Client detail", "clients");
    press("Client detail", "onEdit");
    expectScreen("Client form", "clients");
    press("Client form", "onBack");
    expectScreen("Client detail", "clients");
    press("Client detail", "onBack");
    expectScreen("Clients list", "clients");
  });

  it("clients: a property opened from a client returns to that client", () => {
    open();
    press("clients");
    press("Clients list", "onSelect");
    press("Client detail", "onOpenProperty");
    expectScreen("Property detail", "clients");
    press("Property detail", "onBack");
    expectScreen("Client detail", "clients");
    press("Client detail", "onCreateProperty");
    expectScreen("New property", "clients");
    press("New property", "onBack");
    expectScreen("Client detail", "clients");
  });

  it("jobs: list, detail and back to the list", () => {
    open();
    press("jobs");
    press("Jobs list", "onSelect");
    expectScreen("Job detail", "jobs");
    press("Job detail", "onBack");
    expectScreen("Jobs list", "jobs");
  });

  it("jobs: a pasted schedule opens from the list and from the new service form", () => {
    open();
    press("jobs");
    press("Jobs list", "onPasteSchedule");
    expectScreen("Paste schedule", "jobs");
    press("Paste schedule", "onBack");
    expectScreen("Jobs list", "jobs");
    press("new service");
    press("New job", "onPasteSchedule");
    expectScreen("Paste schedule", "jobs");
  });

  it("jobs: a pasted schedule opened from the new service form returns to the screen before the form", () => {
    open();
    press("new service");
    press("New job", "onPasteSchedule");
    press("Paste schedule", "onOpenJob");
    press("Job detail", "onBack");
    expectScreen("Paste schedule", "jobs");
    press("Paste schedule", "onBack");
    expectScreen("Dashboard", "dashboard");

    press("jobs");
    press("Jobs list", "onPasteSchedule");
    press("Paste schedule", "onBack");
    expectScreen("Jobs list", "jobs");
  });

  it("payouts: a service that is outside the total opens, and back finds the list", () => {
    open();
    press("payouts");
    press("Payouts list", "onOpenJob");
    expectScreen("Job detail", "payouts");
    press("Job detail", "onBack");
    expectScreen("Payouts list", "payouts");
  });

  it("payouts: list, review and back to the list", () => {
    open();
    press("payouts");
    press("Payouts list", "onReview");
    expectScreen("Payout review", "payouts");
    press("Payout review", "onBack");
    expectScreen("Payouts list", "payouts");
  });
});

describe("Job detail returns to where it was opened", () => {
  it.each([
    ["the Dashboard", [], ["Dashboard", "onOpenJob"], "Dashboard", "dashboard"],
    ["a property", [["properties"], ["Properties list", "onSelect"]], ["Property detail", "onOpenJob"], "Property detail", "properties"],
    ["a client", [["clients"], ["Clients list", "onSelect"]], ["Client detail", "onOpenJob"], "Client detail", "clients"],
    ["a cleaner", [["cleaners"], ["Cleaners list", "onSelect"]], ["Cleaner detail", "onOpenJob"], "Cleaner detail", "cleaners"],
    ["the cleaner agenda", [["cleaners"], ["Cleaners list", "onAgenda"]], ["Cleaner agenda", "onOpenJob"], "Cleaner agenda", "cleaners"],
    ["a pasted schedule", [["jobs"], ["Jobs list", "onPasteSchedule"]], ["Paste schedule", "onOpenJob"], "Paste schedule", "jobs"],
    ["the new service form", [["jobs"], ["new service"]], ["New job", "onCreated"], "Jobs list", "jobs"],
    ["the new service form of a property", [["new service"], ["New job", "onBack"], ["properties"], ["Properties list", "onSelect"],
      ["Property detail", "onCreateCleaning"]], ["New job", "onCreated"], "Property detail", "properties"],
  ])("from %s", (_origin, steps, opener, origin, section) => {
    open();
    for (const step of steps) press(...step);
    press(...opener);
    expectScreen("Job detail", section);
    press("Job detail", "onBack");
    expectScreen(origin, section);
  });

  it("from the new service form opened on the Dashboard, to the Dashboard", () => {
    open();
    press("new service");
    press("New job", "onCreated");
    expectScreen("Job detail", "jobs");
    press("Job detail", "onBack");
    expectScreen("Dashboard", "dashboard");
  });

  it("the workflow screens opened from a Job return to it", () => {
    open();
    press("Dashboard", "onOpenJob");
    press("Job detail", "onOfferToCleaners");
    expectScreen("Offer cleaners", "dashboard");
    press("Offer cleaners", "onBack");
    expectScreen("Job detail", "dashboard");
    press("Job detail", "onOpenChecklistRun");
    expectScreen("Checklist", "dashboard");
    press("Checklist", "onBack");
    expectScreen("Job detail", "dashboard");
    press("Job detail", "onSimulateAssignedCleaner");
    expectScreen("Cleaner job", "dashboard");
    press("Cleaner job", "onReportIssue");
    expectScreen("Issue form", "dashboard");
    press("Issue form", "onSubmitted");
    expectScreen("Issue sent", "dashboard");
    press("Issue sent", "onBackToCleaning");
    press("Cleaner job", "onBackToJob");
    expectScreen("Job detail", "dashboard");
  });
});

describe("pulling the page down on an iPhone", () => {
  it.each([
    ["the notices", [["inbox"]], ["notices"]],
    ["the services", [["jobs"]], ["services"]],
    ["the properties", [["properties"]], ["properties"]],
    ["the cleaners", [["cleaners"]], ["cleaners"]],
    ["the clients", [["clients"]], ["clients"]],
    ["the payouts", [["payouts"]], ["payouts"]],
    ["a checklist, without losing it from view", [["Dashboard", "onOpenJob"], ["Job detail", "onOpenChecklistRun"]],
      ["checklist", "job-1", { manual: true }]],
  ])("reads again %s", (_what, steps, read) => {
    open();
    for (const step of steps) press(...step);
    fixtures.read.mockClear();
    press("pull the page");
    expect(fixtures.read.mock.calls).toEqual([read]);
  });

  it("leaves the houses of the new service form alone when the reading fails", () => {
    fixtures.houses = { properties: [], hasError: true };
    open();
    press("new service");
    expect(fixtures.callbacks["New job"].hasPropertyError).toBe(true);
    fixtures.houses = { properties: [fixtures.property], hasError: true };
    press("jobs");
    press("new service");
    expect(fixtures.callbacks["New job"].hasPropertyError).toBe(false);
  });

  it.each([
    ["a form", [["new service"]]],
    ["a record that is already live", [["Dashboard", "onOpenJob"]]],
  ])("is left alone on %s", (_what, steps) => {
    open();
    for (const step of steps) press(...step);
    expect(screen.queryByRole("button", { name: "pull the page" })).toBeNull();
  });
});

describe("what ends after the person left its screen", () => {
  it.each([
    ["a new service", [["new service"]], () => fixtures.callbacks["New job"].onCreated(fixtures.job)],
    ["the offers", [["Dashboard", "onOpenJob"], ["Job detail", "onOfferToCleaners"]],
      () => fixtures.callbacks["Offer cleaners"].onSent(1, fixtures.job)],
  ])("does not open another one: %s", (_what, steps, finish) => {
    open();
    for (const step of steps) press(...step);
    press("payouts");
    act(finish);
    expectScreen("Payouts list", "payouts");
  });

  it("does not open another one: a payment", () => {
    open();
    press("payouts");
    press("Payouts list", "onReview");
    press("clients");
    act(() => fixtures.callbacks["Payout review"].onRecorded({ amount: 100, jobIds: ["job-1"] }));
    expectScreen("Clients list", "clients");
  });

  it.each([
    ["a deleted service", [["jobs"], ["Jobs list", "onSelect"], ["Job detail", "onArchive"]], "Jobs list"],
    ["a new house", [["properties"], ["Properties list", "onCreate"], ["New property", "onSaved"]], "Property detail"],
    ["a new house of a client", [["clients"], ["Clients list", "onSelect"], ["Client detail", "onCreateProperty"],
      ["New property", "onSaved"]], "Client detail"],
    ["a house's client", [["properties"], ["Properties list", "onSelect"], ["Property detail", "onLinkClient"],
      ["Link property to client", "onLinked"]], "Property detail"],
    ["a deleted house", [["properties"], ["Properties list", "onSelect"], ["Property detail", "onArchive"]], "Properties list"],
    ["a new client", [["clients"], ["Clients list", "onCreate"], ["Client form", "onSaved"]], "Clients list"],
    ["a deleted client", [["clients"], ["Clients list", "onSelect"], ["Client detail", "onArchive"]], "Clients list"],
    ["a new cleaner", [["cleaners"], ["Cleaners list", "onCreate"], ["Cleaner form", "onSave"]], "Cleaner saved"],
    ["a cleaner's details", [["cleaners"], ["Cleaners list", "onSelect"], ["Cleaner detail", "onEdit"], ["Cleaner form", "onSave"]],
      "Cleaner saved"],
    ["a deleted cleaner", [["cleaners"], ["Cleaners list", "onSelect"], ["Cleaner detail", "onArchive"]], "Cleaners list"],
  ])("opens the next one only for who is still there: %s", async (_what, steps, next) => {
    let finish;
    fixtures.save = (record) => new Promise((resolve) => { finish = () => resolve(record); });
    open();
    for (const step of steps) press(...step);
    await act(async () => finish());
    expectScreen(next);

    press("dashboard");
    for (const step of steps) press(...step);
    press("payouts");
    await act(async () => finish());
    expectScreen("Payouts list", "payouts");
  });

  it("does not open another one: a new checklist", async () => {
    let finish;
    fixtures.createChecklistRun = () => new Promise((resolve) => { finish = resolve; });
    open();
    press("Dashboard", "onOpenJob");
    press("Job detail", "onCreateChecklistRun");
    press("Job detail", "onBack");
    await act(async () => finish({ id: "run-1" }));
    expectScreen("Dashboard", "dashboard");
  });
});

describe("where each screen is", () => {
  const place = () => screen.getByRole("status").textContent;

  it("tells the shell which record is open and how deep it is", () => {
    open();
    expect(place()).toBe("dashboard  0");
    press("properties");
    expect(place()).toBe("property-list  0");
    press("Properties list", "onSelect");
    expect(place()).toBe("property-detail property-1 1");
    press("Property detail", "onEdit");
    expect(place()).toBe("property-edit property-1 2");
    press("Edit property", "onBack");
    press("Property detail", "onOpenJob");
    expect(place()).toBe("job-detail job-1 3");
  });

  it("the phone's back gesture leaves a menu screen for the Dashboard, and the app only from the Dashboard", () => {
    history = trackHistorySteps();
    open();
    expect(history.urls()).toEqual(["/"]);
    press("jobs");
    expect(history.urls()).toHaveLength(2);

    history.step(-1);

    expectScreen("Dashboard", "dashboard");
    expect(history.position()).toBe(0);
  });

  it("the browser's history follows the open screen, one entry per step back", async () => {
    history = trackHistorySteps();
    open();
    press("properties");
    press("Properties list", "onSelect");
    press("Property detail", "onEdit");
    expect(history.position()).toBe(3);

    press("Edit property", "onBack");
    await vi.waitFor(() => expect(history.position()).toBe(2));
    press("Property detail", "onOpenJob");
    expect(history.position()).toBe(3);

    history.step(-1);
    expect(history.position()).toBe(2);

    press("dashboard");
    await vi.waitFor(() => expect(history.position()).toBe(0));
    expectScreen("Dashboard", "dashboard");
  });

  it("the phone's back gesture leaves the weekly close for the payouts list", () => {
    history = trackHistorySteps();
    open();
    press("payouts");
    press("Payouts list", "onWeeklyClose");
    expect(history.urls()).toEqual(["/", "/", "/weekly-close-preview"]);
  });

  it("a service opened from the weekly close has the root address, and back finds the weekly close at its own", async () => {
    history = trackHistorySteps();
    open();
    press("payouts");
    press("Payouts list", "onWeeklyClose");
    press("Weekly close", "onOpenJob");
    expectScreen("Job detail", "payouts");
    expect(history.position()).toBe(3);

    press("Job detail", "onBack");
    expectScreen("Weekly close", "payouts");
    await vi.waitFor(() => expect(history.position()).toBe(2));
    expect(history.urls()[2]).toBe("/weekly-close-preview");
  });
});

describe("client statement", () => {
  it("opens from the weekly close and goes back to the same client there", () => {
    open();
    press("payouts");
    press("Payouts list", "onWeeklyClose");
    press("Weekly close", "onOpenStatement");
    expectScreen("Client statement", "payouts");
    expect(fixtures.callbacks["Client statement"].statement).toMatchObject({ clientId: "client-1", period: { start: "2026-11-09", end: "2026-11-15" } });
    press("Client statement", "onBack");
    expectScreen("Weekly close", "payouts");
    expect(fixtures.callbacks["Weekly close"].initialSelection).toEqual({ selectedClient: "client-1" });
  });

  it("opens from the client on the last closed week, and goes back to the client", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-17T18:00:00Z") });
    open();
    press("clients");
    press("Clients list", "onSelect");
    press("Client detail", "onOpenStatement");
    expectScreen("Client statement", "clients");
    expect(fixtures.callbacks["Client statement"].statement).toMatchObject({
      clientId: "client-1", clientName: "Client one", period: { start: "2026-11-09", end: "2026-11-15" },
    });
    press("Client statement", "onBack");
    expectScreen("Client detail", "clients");
    vi.useRealTimers();
  });

  it("a job opened to be filled in comes back to the statement with what was chosen there", () => {
    open();
    press("clients");
    press("Clients list", "onSelect");
    press("Client detail", "onOpenStatement");
    press("Client statement", "onOpenJob");
    expectScreen("Job detail", "clients");
    press("Job detail", "onBack");
    expectScreen("Client statement", "clients");
    expect(fixtures.callbacks["Client statement"].statement).toMatchObject({ clientId: "client-1", ...fixtures.statementChoices });
    press("Client statement", "onBack");
    expectScreen("Client detail", "clients");
  });
});

describe("Inbox", () => {
  it("is a section of the menu, opens from the Dashboard too, and back returns to the Dashboard", () => {
    history = trackHistorySteps();
    open();
    press("inbox");
    expectScreen("Inbox");
    expect(screen.getByRole("button", { name: "inbox" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "dashboard" })).not.toHaveAttribute("aria-current");
    expect(screen.queryByRole("button", { name: "Inbox: onBack" })).not.toBeInTheDocument();
    history.step(-1);
    expectScreen("Dashboard", "dashboard");
    press("Dashboard", "onShowInbox");
    expectScreen("Inbox");
  });

  it("a checklist still loading goes back to the Inbox that opened it", async () => {
    history = trackHistorySteps();
    fixtures.checklistRun = null;
    open();
    press("inbox");
    await act(async () => press("Inbox", "onOpen"));
    expect(screen.getByText("Loading checklist…")).toBeVisible();

    history.step(-1);

    expectScreen("Inbox");
  });
});

describe("views with their own address", () => {
  it("payouts open the weekly close at its address, and back returns to payouts at the root address", () => {
    open();
    press("payouts");
    press("Payouts list", "onWeeklyClose");
    expectScreen("Weekly close", "payouts");
    expect(window.location.pathname).toBe("/weekly-close-preview");
    press("Weekly close", "onBack");
    expectScreen("Payouts list", "payouts");
    expect(window.location.pathname).toBe("/");
  });

  it("the weekly close address opens the weekly close, and leaving it resets the address", () => {
    open("/weekly-close-preview");
    expectScreen("Weekly close", "payouts");
    expect(window.location.pathname).toBe("/weekly-close-preview");
    press("jobs");
    expectScreen("Jobs list", "jobs");
    expect(window.location.pathname).toBe("/");
  });

  it("the load-times address opens the diagnostics for a developer, and back resets the address", () => {
    fixtures.devCenter.authorized = true;
    open("/diagnostics/load-times");
    expectScreen("Load time diagnostics", "dev-center");
    expect(window.location.pathname).toBe("/diagnostics/load-times");
    press("Load time diagnostics", "onBack");
    expectScreen("Developer center", "dev-center");
    expect(window.location.pathname).toBe("/");
  });

  it("the load-times address refuses a manager who is not a developer and offers the Dashboard", () => {
    open("/diagnostics/load-times");
    expect(screens.filter((name) => screen.queryByRole("heading", { name, exact: true }))).toEqual([]);
    expect(screen.getByRole("alert")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Dashboard", exact: true }));
    expectScreen("Dashboard", "dashboard");
    expect(window.location.pathname).toBe("/");
  });
});

describe("a repetition changed on the page of one of its services", () => {
  it("opens on the repetition when Home asked for more dates", () => {
    open();
    act(() => fixtures.callbacks.Dashboard.onOpenJob(fixtures.job, "repeat"));
    expectScreen("Job detail", "dashboard");
    expect(fixtures.callbacks["Job detail"].initialFocus).toBe("repeat");
  });

  it.each([
    ["stays on this one and reads it again when only the next ones changed", ["job-2"], "Job detail", ["services", "service"]],
    ["returns to the list when this one was deleted too", ["job-1", "job-2"], "Jobs list", ["services"]],
  ])("%s", (_what, deletedIds, shown, reads) => {
    open();
    press("jobs");
    press("Jobs list", "onSelect");
    fixtures.read.mockClear();
    act(() => fixtures.callbacks["Job detail"].onRepeatChange({ deletedIds }));
    expectScreen(shown, "jobs");
    expect(fixtures.read.mock.calls.map(([what]) => what)).toEqual(reads);
  });
});
