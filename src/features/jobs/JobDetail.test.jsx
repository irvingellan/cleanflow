import userEvent from "@testing-library/user-event";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { JobDetail } from "./JobDetail.jsx";
import * as jobService from "./jobService.js";
import { getPropertyJobsFrom } from "../repeating-services/repeatService.js";

const cleanerService = vi.hoisted(() => ({ getCleanerContactsById: vi.fn().mockResolvedValue({}) }));

vi.mock("../cleaners/cleanerService.js", () => ({
  getCleanerContactsById: cleanerService.getCleanerContactsById,
  getCleanerNamesById: async () => ({}),
}));
vi.mock("../repeating-services/repeatService.js", () => ({ getPropertyJobsFrom: vi.fn() }));
// The hours section listens to the app's own record: a unit test never opens that connection.
vi.mock("../pricing/workedTimeService.js", async (importOriginal) => ({
  ...(await importOriginal()), subscribeToJobWorkActivity: () => () => {},
}));

// These legacy tests exercise the unchanged controls after revealing them.
// Default-collapsed presentation is tested separately in JobDetailDisclosure.
function renderExpanded(...args) {
  const result = render(...args);
  const reveal = () => result.container.querySelectorAll("details").forEach((section) => { section.open = true; });
  reveal();
  return { ...result, rerender: (...next) => { result.rerender(...next); reveal(); } };
}

function jobDetail(status, overrides = {}, callbacks = {}, checklist = {}, property = null) {
  const noOp = vi.fn();
  const {
    offers = [],
    offersCreatedCount = null,
    isLoadingOffers = false,
    hasOffersError = false,
    ...jobOverrides
  } = overrides;

  return (
    <TranslationProvider>
      <JobDetail
        job={{
          id: "job-1",
          propertyName: "Pacific Beach Condo",
          operationalStatus: status,
          ...jobOverrides,
        }}
        property={property}
        knownCleaners={checklist.knownCleaners || []}
        availableCleaners={checklist.availableCleaners || []}
        isLoadingCleaners={checklist.isLoadingCleaners || false}
        hasCleanerError={checklist.hasCleanerError || false}
        offers={offers}
        isLoadingOffers={isLoadingOffers}
        hasOffersError={hasOffersError}
        offersCreatedCount={offersCreatedCount}
        assignments={checklist.assignments || []}
        isLoadingAssignments={checklist.isLoadingAssignments || false}
        hasAssignmentsError={checklist.hasAssignmentsError || false}
        loadedCleanerNames={checklist.loadedCleanerNames}
        issues={[]}
        isLoadingIssues={false}
        hasIssuesError={false}
        checklistRun={checklist.run || null}
        isLoadingChecklistRun={checklist.isLoading || false}
        hasChecklistRunError={checklist.hasLoadError || false}
        isCreatingChecklistRun={checklist.isCreating || false}
        hasCreateChecklistRunError={checklist.hasCreateError || false}
        checklistCapability={checklist.capability || { state: "NONE" }}
        isLoadingChecklistCapability={checklist.isCapabilityLoading || false}
        hasChecklistCapabilityError={checklist.hasCapabilityLoadError || false}
        isIssuingChecklistCapability={checklist.isIssuingCapability || false}
        hasIssueChecklistCapabilityError={checklist.hasIssueCapabilityError || false}
        isRevokingChecklistCapability={checklist.isRevokingCapability || false}
        hasRevokeChecklistCapabilityError={checklist.hasRevokeCapabilityError || false}
        onBack={noOp}
        onOfferToCleaners={callbacks.onOfferToCleaners || noOp}
        onRefreshOffers={callbacks.onRefreshOffers || noOp}
        onRefreshIssues={noOp}
        onRefreshChecklistRun={callbacks.onRefreshChecklistRun || noOp}
        onRefreshWorkedTime={callbacks.onRefreshWorkedTime}
        onRetryTeam={callbacks.onRetryTeam}
        onCreateChecklistRun={callbacks.onCreateChecklistRun || noOp}
        onOpenChecklistRun={callbacks.onOpenChecklistRun || noOp}
        onRefreshChecklistCapability={callbacks.onRefreshChecklistCapability || noOp}
        onIssueChecklistCapability={callbacks.onIssueChecklistCapability || noOp}
        onPrepareChecklistReminder={callbacks.onPrepareChecklistReminder || noOp}
        onRevokeChecklistCapability={callbacks.onRevokeChecklistCapability || noOp}
        onCreatePublicOfferLink={callbacks.onCreatePublicOfferLink || noOp}
        onAssignCleaner={noOp}
        onAssignCleanerDirectly={callbacks.onAssignCleanerDirectly || noOp}
        onRemoveAssignment={callbacks.onRemoveAssignment || noOp}
        onReplaceAssignment={callbacks.onReplaceAssignment || noOp}
        onStartCleaning={noOp}
        onCompleteCleaning={callbacks.onCompleteCleaning || noOp}
        onUpdatePrices={callbacks.onUpdatePrices || noOp}
        onCorrectPrice={callbacks.onCorrectPrice}
        onUpdateDetails={callbacks.onUpdateDetails || noOp}
        onUpdateSchedule={callbacks.onUpdateSchedule || noOp}
        onOfferManualReplacement={callbacks.onOfferManualReplacement}
        onSimulateAssignedCleaner={noOp}
        onResolveIssue={noOp}
        onArchive={callbacks.onArchive || noOp}
        onRepeatChange={callbacks.onRepeatChange}
      />
    </TranslationProvider>
  );
}

function renderJobDetail(...args) {
  return renderExpanded(jobDetail(...args));
}

describe("JobDetail of a service that repeats", () => {
  const repeat = { seriesId: "job-1", frequency: "WEEKLY", weekdays: [2] };
  const job = { schemaVersion: 2, assignedCleanerIds: ["ana"], propertyId: "house", scheduledDate: "2099-01-06", repeat };
  const next = { ...job, id: "job-2", scheduledDate: "2099-01-13", operationalStatus: "UNASSIGNED", assignedCleanerIds: [] };
  const team = { knownCleaners: [{ id: "ana", name: "Ana Demo", active: true }], assignments: [{ id: "a", cleanerId: "ana", isActive: true }] };

  it("offers the cleaner of this service for the next ones, by name", async () => {
    getPropertyJobsFrom.mockResolvedValue({ jobs: [{ ...job, id: "job-1", operationalStatus: "ASSIGNED" }, next], isPartial: false });
    renderJobDetail("ASSIGNED", job, { onRepeatChange: vi.fn() }, team);
    expect(await screen.findByRole("button", { name: "Put Ana Demo on it too" })).toBeInTheDocument();
    expect(screen.getByText("Every Tuesday")).toBeInTheDocument();
  });

  it("shows the repetition once, however often the page around it changes", async () => {
    getPropertyJobsFrom.mockResolvedValue({ jobs: [], isPartial: false });
    const page = (notes) => jobDetail("ASSIGNED", { ...job, notes }, { onRepeatChange: vi.fn(), onCorrectPrice: vi.fn() }, team);
    const { rerender } = renderExpanded(page("First"));
    for (const notes of ["Second", "Third", "Fourth"]) rerender(page(notes));
    expect(await screen.findAllByText("Repeats")).toHaveLength(1);
  });

  it("says nothing about it where the screen around it cannot follow a change", () => {
    renderJobDetail("ASSIGNED", job, {}, team);
    expect(screen.queryByText("Repeats")).not.toBeInTheDocument();
  });
});

describe("the next step once the day of the service has passed", () => {
  // 2026-12-23, 2 PM in California.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T22:00:00Z") }); });
  afterEach(() => { vi.useRealTimers(); });

  const hourly = { schemaVersion: 2, assignedCleanerIds: ["c1"], scheduledDate: "2026-12-22", pay: { mode: "HOURLY", rateCents: 2500 } };
  const fixed = { ...hourly, pay: { mode: "FIXED", amountCents: 9000 } };
  const confirmed = { visitConfirmations: { c1: { scheduleRevision: 0 } } };
  const assignment = { id: "a1", cleanerId: "c1", isActive: true };
  const team = (changes = {}) => ({ assignments: [{ ...assignment, ...changes }], knownCleaners: [{ id: "c1", name: "Demo Cleaner" }] });
  const nextStep = () => screen.queryByRole("button", { name: /^Next step:/ });

  it.each([
    ["an hourly service nobody opened", "ASSIGNED", hourly, team(), "Add hours"],
    ["the same service with a confirmed cleaner", "ASSIGNED", { ...hourly, ...confirmed }, team(), "Add hours"],
    ["a fixed price", "ASSIGNED", fixed, team(), "Complete job"],
    ["a fixed price with a cleaner who earns by the hour", "ASSIGNED", fixed, team({ paySnapshot: { offeredPay: { mode: "HOURLY" } } }), "Add hours"],
    ["a checklist somebody opened", "ASSIGNED", hourly, { ...team(), run: { status: "DRAFT" } }, "Open existing checklist"],
    ["a completed service without hours", "COMPLETED", hourly, team(), "Add hours"],
    ["a completed service with hours to approve", "COMPLETED", hourly, team({ reportedWork: { minutes: 90 } }), "Approve hours"],
    ["the team that could not be loaded", "COMPLETED", hourly, { hasAssignmentsError: true }, "Add hours"],
    ["the day itself", "ASSIGNED", { ...hourly, scheduledDate: "2026-12-23" }, team(), "Prepare reminder"],
  ])("%s", (_case, status, job, checklist, label) => {
    renderJobDetail(status, job, {}, checklist);
    expect(nextStep()).toHaveAccessibleName(`Next step: ${label}`);
  });

  it.each([
    ["with its hours", { ...hourly, approvedAssignments: { a1: "c1" } }, team({ approvedWork: { minutes: 90 }, payoutCents: 3750 })],
    ["already paid", { ...hourly, payoutPaidAt: "2026-12-22" }, team()],
    ["at a fixed price", fixed, team()],
    ["with its hours, while the team loads", { ...hourly, approvedAssignments: { a1: "c1" } }, { isLoadingAssignments: true }],
    ["that was deleted", { ...hourly, archivedAt: "2026-12-22" }, team()],
  ])("nothing is left on a completed service %s", (_case, job, checklist) => {
    renderJobDetail("COMPLETED", job, {}, checklist);
    expect(nextStep()).toBeNull();
  });

  it("goes to the hours, and a completed service offers nothing else there", async () => {
    renderJobDetail("COMPLETED", hourly, {}, team());
    fireEvent.click(nextStep());
    await waitFor(() => expect(screen.getByRole("heading", { name: "Cleaner hours" }).closest("section")).toHaveFocus());
    expect(screen.queryByText("More actions")).toBeNull();
  });

  it.each(["ASSIGNED", "COMPLETED"])("waits for the team of a service that is %s before naming the step", (status) => {
    renderJobDetail(status, hourly, {}, { isLoadingAssignments: true });
    expect(nextStep()).toHaveAccessibleName("Next step: Loading…");
    expect(nextStep()).toHaveAttribute("aria-disabled", "true");
  });

  it("opens the completion of a fixed price", async () => {
    renderJobDetail("ASSIGNED", fixed, {}, team());
    fireEvent.click(nextStep());
    expect(await screen.findByText("This job has no checklist. Mark it completed?")).toBeVisible();
    expect(screen.getByText("More actions")).toBeVisible();
  });
});

describe("taking a cleaner off a service to offer it to another", () => {
  const knownCleaners = [{ id: "c1", name: "Ana Demo" }, { id: "c2", name: "Bia Demo" }];
  const ana = { id: "a1", cleanerId: "c1", sourceOfferId: "c1", isActive: true };
  const interest = (cleanerId, changes) => ({ id: cleanerId, cleanerId, cleanerName: cleanerId, status: "INTERESTED", ...changes });
  const job = { schemaVersion: 2, assignedCleanerIds: ["c1"], scheduledDate: "2099-01-06" };
  // Both timestamps come from the same save.
  const savedAt = "2099-01-02T18:00:00.000Z";
  const closed = { managerDecision: "NOT_SELECTED", managerDecisionAt: savedAt };
  const question = () => screen.queryByRole("group", { name: "Remove Ana Demo from this job?" });

  /** The page as the controller feeds it: the removal answers with the new state of the job. */
  function Page({ team = [ana], after = {}, onRemoved = () => {}, ...callbacks }) {
    const [isRemoved, setIsRemoved] = useState(false);
    const onRemoveAssignment = async (assignmentId) => { await onRemoved(assignmentId); setIsRemoved(true); };
    return isRemoved
      ? jobDetail(after.status || "UNASSIGNED", { ...job, assignedCleanerIds: [], offers: [interest("c1", closed)], ...after.job },
        { ...callbacks, onRemoveAssignment },
        { knownCleaners, assignments: [{ ...ana, isActive: false, removedAt: savedAt }], ...after.detail })
      : jobDetail("ASSIGNED", { ...job, assignedCleanerIds: team.map(({ cleanerId }) => cleanerId), offers: [interest("c1")] },
        { ...callbacks, onRemoveAssignment }, { knownCleaners, assignments: team });
  }
  const remove = () => {
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    fireEvent.click(within(question()).getByRole("button", { name: "Remove from job" }));
  };

  it("asks first and says what happens in the cleaner's app", async () => {
    const onRemoved = vi.fn();
    renderExpanded(<Page onRemoved={onRemoved} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(within(question()).getByText(/the job leaves the schedule and a notice arrives/)).toBeVisible();
    expect(question()).toHaveFocus();
    fireEvent.click(within(question()).getByRole("button", { name: "Cancel" }));
    expect(question()).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Remove" })).toHaveFocus());
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("then offers the job to others in the same place", async () => {
    const onRemoved = vi.fn();
    const onOfferToCleaners = vi.fn();
    renderExpanded(<Page onRemoved={onRemoved} onOfferToCleaners={onOfferToCleaners} />);
    remove();
    const message = await screen.findByText("Ana Demo is no longer on this job.");
    expect(onRemoved).toHaveBeenCalledExactlyOnceWith("a1");
    await waitFor(() => expect(message).toHaveFocus());
    fireEvent.click(within(message.parentElement).getByRole("button", { name: "Offer to cleaners" }));
    expect(onOfferToCleaners).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /Confirm interested cleaner/ })).toBeNull();
  });

  it("keeps the rest of the team in place while it is read again", async () => {
    const team = [ana, { id: "a2", cleanerId: "c2", isActive: true }];
    renderExpanded(<Page team={team} after={{
      status: "ASSIGNED", job: { requiredCleanerCount: 2, assignedCleanerIds: ["c2"] },
      detail: { assignments: team, isLoadingAssignments: true },
    }} />);
    remove();
    expect(await screen.findByText("Ana Demo is no longer on this job.")).toBeVisible();
    expect(screen.queryByText("Loading assigned cleaners…")).toBeNull();
    const list = [...document.querySelectorAll(".assignment-roster__item strong")].map(({ textContent }) => textContent);
    expect(list).toEqual(["Bia Demo"]);
  });

  it("leads to whoever else is interested", async () => {
    renderExpanded(<Page after={{ status: "OFFERED", job: { offers: [interest("c1", closed), interest("c2")] } }} />);
    remove();
    const message = await screen.findByText("Ana Demo is no longer on this job.");
    fireEvent.click(within(message.parentElement).getByRole("button", { name: "Confirm interested cleaner" }));
    await waitFor(() => expect(screen.getByRole("region", { name: /interested/i })).toHaveFocus());
  });

  it("keeps the question open with the reason when nothing was saved", async () => {
    renderExpanded(<Page onRemoved={() => Promise.reject(new Error("offline"))} />);
    remove();
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to update");
    expect(question()).toBeVisible();
    expect(screen.queryByText("Ana Demo is no longer on this job.")).toBeNull();
  });

  it("does not call a removal a refused interest", () => {
    renderJobDetail("OFFERED", { ...job, assignedCleanerIds: [], offers: [interest("c1", closed), interest("c2", closed)] }, {},
      { knownCleaners, assignments: [{ ...ana, isActive: false, removedAt: savedAt }] });
    const row = (name) => screen.getByText(name, { selector: ".offer-status-item strong" }).closest("article");
    expect(row("Ana Demo")).toHaveTextContent("No longer on this job");
    expect(row("Bia Demo")).toHaveTextContent("Interest declined");
  });

  it("goes straight to the list of cleaners when there is no other answer to read", () => {
    const onOfferToCleaners = vi.fn();
    renderJobDetail("UNASSIGNED", { ...job, assignedCleanerIds: [], offers: [interest("c1", closed)] }, { onOfferToCleaners },
      { knownCleaners, assignments: [{ ...ana, isActive: false, removedAt: savedAt }] });
    fireEvent.click(screen.getByRole("button", { name: "Next step: Offer cleaning to cleaners" }));
    expect(onOfferToCleaners).toHaveBeenCalledOnce();
  });

  describe("when the first to accept gets the service", () => {
    const automatic = {
      ...job, offerDistributionMode: "FIRST_ACCEPT_WINS", requiredCleanerCount: 1, assignedCleanerIds: [],
      checklistContextRevision: 2, offerDistributionClosedAt: savedAt,
      automaticOfferBatch: { version: 2, capacity: 1, openingContextRevision: 0, currentContextRevision: 1 },
      offers: [{ id: "c1", cleanerId: "c1", cleanerName: "Ana Demo", status: "ACCEPTED", offerDistributionMode: "FIRST_ACCEPT_WINS" }],
    };
    const left = { knownCleaners, assignments: [{ ...ana, isActive: false, removedAt: savedAt }] };

    it("offers the free spot again", () => {
      const onOfferToCleaners = vi.fn();
      renderJobDetail("UNASSIGNED", automatic, { onOfferToCleaners }, left);
      expect(screen.getByText("No longer on this job")).toBeInTheDocument();
      // Nobody can accept it until the manager offers it again.
      expect(screen.getByTestId("offer-spots")).toHaveTextContent("0 of 1 cleaners confirmed");
      expect(screen.getByTestId("offer-spots")).not.toHaveTextContent("the first to accept");
      fireEvent.click(screen.getByRole("button", { name: "Next step: Offer cleaning to cleaners" }));
      expect(onOfferToCleaners).toHaveBeenCalledOnce();
      expect(screen.getByRole("button", { name: "Offer to more cleaners" })).toBeEnabled();
    });

    it("waits while the free spot was offered to one cleaner in private", () => {
      const pointer = { offerId: "replacement-1", cleanerId: "c2", scheduleRevision: 1 };
      const privateOffer = (status) => ({
        id: "replacement-1", offerKind: "MANUAL_REPLACEMENT", cleanerId: "c2", cleanerName: "Bia Demo", status,
        publicOfferExpiresAt: { toMillis: () => Date.now() + 60_000 },
      });
      const team = (status) => ({
        ...automatic, requiredCleanerCount: 2, assignedCleanerIds: ["c3"], scheduleRevision: 1, manualReplacementOffer: pointer,
        automaticOfferBatch: { ...automatic.automaticOfferBatch, capacity: 2 }, offers: [...automatic.offers, privateOffer(status)],
      });
      const { unmount } = renderJobDetail("ASSIGNED", team("PENDING"), {}, left);
      expect(screen.queryByRole("button", { name: "Offer to more cleaners" })).toBeNull();
      unmount();
      renderJobDetail("ASSIGNED", team("DECLINED"), {}, left);
      expect(screen.getByRole("button", { name: "Offer to more cleaners" })).toBeEnabled();
    });
  });

  it("shows the swap only when somebody else is interested", () => {
    const { unmount } = renderJobDetail("ASSIGNED", { ...job, offers: [interest("c1")] }, {}, { knownCleaners, assignments: [ana] });
    expect(screen.queryByRole("button", { name: "Replace" })).toBeNull();
    unmount();
    renderJobDetail("ASSIGNED", { ...job, offers: [interest("c1"), interest("c2")] }, {}, { knownCleaners, assignments: [ana] });
    expect(screen.getByRole("button", { name: "Replace" })).toBeEnabled();
  });
});

describe("JobDetail lifecycle actions", () => {
  const pickerCleaners = [
    { id: "ingrid-demo", name: "Ingrid Demo", active: true },
    { id: "karina-demo", name: "Karina Demo", active: true },
    { id: "inactive-demo", name: "Ingrid Inactive", active: false },
  ];
  it.each([{ isLoadingCleaners: true }, { hasCleanerError: true }])("picker remains cancellable while cleaner data is unavailable: %j", state => {
    const assign = vi.fn();
    renderJobDetail("UNASSIGNED", { schemaVersion: 2, assignedCleanerIds: [] }, { onAssignCleanerDirectly: assign }, state);
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" }));
    expect(screen.queryByRole("button", { name: "Assign cleaner", exact: true })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    expect(screen.getByRole("button", { name: "Assign cleaner", exact: true })).toBeVisible();
    expect(assign).not.toHaveBeenCalled();
  });
  it("search and explicit selection never assign until confirmation", async () => {
    const assign = vi.fn().mockResolvedValue({});
    renderJobDetail("UNASSIGNED", { schemaVersion: 2, assignedCleanerIds: [] }, { onAssignCleanerDirectly: assign }, { availableCleaners: pickerCleaners });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" }));
    expect(screen.queryByRole("radio", { name: "Ingrid Inactive" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ing" } });
    expect(screen.getByRole("radio", { name: "Ingrid Demo" })).toBeVisible();
    expect(screen.queryByRole("radio", { name: "Karina Demo" })).not.toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Confirm assignment" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Ingrid Demo" }));
    expect(screen.getByRole("radio", { name: "Ingrid Demo" })).toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent("Selected for assignment: Ingrid Demo");
    expect(screen.getByText("Assignment happens only after you confirm.")).toBeVisible();
    expect(screen.queryByText("No cleaners assigned yet.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Assign cleaner", exact: true })).not.toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignment" }));
    await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith("ingrid-demo"));
  });
  it("keeps a cleaner available for direct assignment after displaying her blocked hours", async () => {
    const read = vi.spyOn(jobService, "getCleanerSelectionContext").mockResolvedValue({
      byCleanerId: { "ingrid-demo": { sameDayServices: [], completedHereCount: 2, unavailability: { state: "blocked", periods: [] } } },
    });
    try {
      const assign = vi.fn().mockResolvedValue({});
      renderJobDetail("UNASSIGNED", { schemaVersion: 2, assignedCleanerIds: [], scheduledDate: "2026-11-22", scheduledStart: "10:30" },
        { onAssignCleanerDirectly: assign }, { availableCleaners: pickerCleaners });
      fireEvent.click(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" }));
      const blocked = await screen.findByRole("radio", { name: "Ingrid Demo", description: /Unavailable this day/ });
      expect(screen.getAllByRole("radio").map(el => el.value)).toEqual(["karina-demo", "ingrid-demo"]);
      fireEvent.click(blocked);
      expect(screen.getByText("You selected Ingrid Demo for an unavailable period.")).toBeVisible();
      expect(assign).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Confirm assignment" }));
      await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith("ingrid-demo"));
      fireEvent.click(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" }));
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    } finally { read.mockRestore(); }
  });

  it("ranks and warns on a partial-day replacement without blocking its confirmation", async () => {
    const read = vi.spyOn(jobService, "getCleanerSelectionContext").mockResolvedValue({
      byCleanerId: { "ingrid-demo": { sameDayServices: [], unavailability: { state: "unknown", periods: [{ startTime: "14:00", endTime: "16:00" }] } } },
    });
    try {
      const replace = vi.fn().mockResolvedValue({});
      const offers = pickerCleaners.slice(0, 2).map(cleaner => ({ id: "offer-" + cleaner.id, cleanerId: cleaner.id, status: "INTERESTED", cleanerName: cleaner.name }));
      renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["assigned"], offers, scheduledDate: "2026-11-22" },
        { onReplaceAssignment: replace }, { knownCleaners: pickerCleaners, availableCleaners: pickerCleaners,
          assignments: [{ id: "roster", cleanerId: "assigned", isActive: true, executionStatus: "ASSIGNED", cleanerNameSnapshot: "Example Team" }] });
      fireEvent.click(screen.getByRole("button", { name: "Replace", exact: true }));
      const select = screen.getByRole("combobox", { name: "Replacement cleaner" });
      const option = await within(select).findByRole("option", { name: /Ingrid Demo · Possible time conflict · 2:00\u00a0PM–4:00\u00a0PM/ });
      expect(option).toBe(select.lastElementChild);
      fireEvent.change(select, { target: { value: option.value } });
      expect(screen.getByText("Check the time with Ingrid Demo before confirming.")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Confirm replacement" }));
      await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith("roster", "offer-ingrid-demo"));
    } finally { read.mockRestore(); }
  });
  it("cancel clears search and selection on reopening; no matches are explicit", () => {
    renderJobDetail("UNASSIGNED", { schemaVersion: 2, assignedCleanerIds: [] }, {}, { availableCleaners: pickerCleaners });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" }));
    fireEvent.click(screen.getByRole("radio", { name: "Ingrid Demo" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "no-match" } });
    expect(screen.getByText("No cleaners match this search.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    expect(screen.getByRole("button", { name: "Assign cleaner", exact: true })).toBeVisible();
    expect(screen.getByText("No cleaners assigned yet.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByRole("radio", { name: "Ingrid Demo" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Confirm assignment" })).toBeDisabled();
  });
  it("Job switches clear the picker search and selection", () => {
    const view = renderJobDetail("UNASSIGNED", { schemaVersion: 2, assignedCleanerIds: [] }, {}, { availableCleaners: pickerCleaners });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ing" } });
    fireEvent.click(screen.getByRole("radio", { name: "Ingrid Demo" }));
    view.rerender(<TranslationProvider><JobDetail job={{ id: "job-other", schemaVersion: 2, operationalStatus: "UNASSIGNED", assignedCleanerIds: [] }} knownCleaners={[]} availableCleaners={pickerCleaners} offers={[]} assignments={[]} issues={[]} /></TranslationProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByRole("radio", { name: "Ingrid Demo" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Confirm assignment" })).toBeDisabled();
  });
  it("has one schedule entry and no visual fixture controls in the real detail", () => {
    renderJobDetail("ASSIGNED");
    expect(screen.getAllByRole("button", { name: /Change date \/ time/ })).toHaveLength(1);
    expect(screen.queryByText("Local synthetic scenario")).not.toBeInTheDocument();
  });
  it("keeps deletion collapsed below operations and preserves its confirmation", () => {
    const archive = vi.fn();
    renderJobDetail("ASSIGNED", {}, { onArchive: archive });
    const summary = screen.getByText("History & administration");
    summary.parentElement.open = false;
    expect(summary.parentElement).not.toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Delete" })).not.toBeVisible();
    fireEvent.click(summary);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(archive).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Delete this job?" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "The client cancelled" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(archive).toHaveBeenCalledExactlyOnceWith({ reason: "CLIENT_CANCELLED", note: "" });
  });
  it("UNASSIGNED manual assignment stays reachable as a secondary intent", () => {
    renderJobDetail("UNASSIGNED", { schemaVersion: 2, assignedCleanerIds: [] });
    expect(screen.queryByRole("button", { name: "Next step: Assign cleaner" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" }));
    expect(screen.getByRole("group", { name: "Matching cleaners" })).toBeVisible();
    expect(screen.getByText("Assign an active cleaner without an Offer or interest response.")).toBeVisible();
  });
  it("ASSIGNED without Run prepares the current reminder without sending", () => {
    const complete = vi.fn();
    renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["cleaner-1"] }, { onCompleteCleaning: complete }, {
      knownCleaners: [{ id: "cleaner-1", name: "Demo Cleaner" }],
      assignments: [{ id: "a1", cleanerId: "cleaner-1", isActive: true }],
    });
    fireEvent.click(screen.getByRole("button", { name: "Next step: Prepare reminder" }));
    expect(screen.getByRole("heading", { name: "Review reminder for Demo Cleaner" })).toBeVisible();
    expect(complete).not.toHaveBeenCalled();
  });
  it("started DRAFT schedule intention explains protection and opens the existing Run", () => {
    const open = vi.fn();
    renderJobDetail("ASSIGNED", { schemaVersion: 2 }, { onOpenChecklistRun: open }, { run: { id: "initial", status: "DRAFT", draft: { revision: 1 } } });
    expect(screen.getByRole("button", { name: "Next step: Open existing checklist" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    expect(within(screen.getByRole("region", { name: "What do you want to do?" })).getByRole("status")).toHaveTextContent(/Do not delete and recreate the job/);
    fireEvent.click(screen.getByRole("button", { name: "Open existing checklist" }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Save schedule" })).not.toBeInTheDocument();
  });
  it("READY suggests review through the existing open handler", () => {
    const open = vi.fn();
    renderJobDetail("ASSIGNED", {}, { onOpenChecklistRun: open }, { run: { status: "READY_FOR_REVIEW" } });
    fireEvent.click(screen.getByRole("button", { name: "Next step: Review checklist" }));
    expect(open).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    expect(within(screen.getByRole("region", { name: "What do you want to do?" }))
      .getByRole("button", { name: "Review checklist" })).toBeVisible();
  });
  it.each([
    ["the checklist", "ASSIGNED", {}, { isLoading: true }],
    ["the offers", "OFFERED", { schemaVersion: 2, isLoadingOffers: true }, {}],
  ])("the next step waits for %s instead of naming a step that will change", (_what, status, job, checklist) => {
    const { container } = renderJobDetail(status, job, {}, checklist);
    const nextStep = screen.getByRole("button", { name: /^Next step:/ });
    expect(nextStep).toHaveAccessibleName("Next step: Loading…");
    expect(nextStep).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(nextStep);
    expect(container.querySelector(".job-intents__notice")).not.toBeInTheDocument();
  });
  it.each([
    ["ASSIGNED", {}, { hasLoadError: true }, "Checklist"],
    ["ASSIGNED", { isLoadingOffers: true }, {}, "Prepare reminder"],
    ["ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["c1", "c2"], visitConfirmations: { c1: { scheduleRevision: 0 } } }, {}, "Prepare reminder"],
    ["ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["c1"], visitConfirmations: { c1: { scheduleRevision: 0 } } }, {}, "Checklist"],
  ])("%s names the next step when nothing it depends on is loading: %j %j", (status, job, checklist, label) => {
    renderJobDetail(status, job, {}, checklist);
    expect(screen.getByRole("button", { name: `Next step: ${label}` })).not.toHaveAttribute("aria-disabled");
  });
  it("gives each part of the page its own key, so nothing typed for one job is left on another", () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["c1"], cleanerPayout: 90 },
      { onRefreshWorkedTime: vi.fn(), onCorrectPrice: vi.fn() },
      { assignments: [{ id: "a1", cleanerId: "c1", source: "MANAGER_DIRECT", isActive: true }] });
    expect(screen.getByText("Each cleaner's pay")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add extra charge" })).toBeInTheDocument();
    expect(report.mock.calls.filter(([message]) => /same key/.test(message))).toEqual([]);
    report.mockRestore();
  });
  it("a completed service never shows a next step, not even while its checklist loads", () => {
    renderJobDetail("COMPLETED", {}, {}, { isLoading: true });
    expect(screen.queryByRole("button", { name: /^Next step:/ })).not.toBeInTheDocument();
  });
  it("names the assigned cleaner from the assignment while the current contacts load", () => {
    cleanerService.getCleanerContactsById.mockReturnValueOnce(new Promise(() => {}));
    const { container } = renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["c1"] }, {}, {
      assignments: [{ id: "a1", cleanerId: "c1", cleanerNameSnapshot: "Demo One", isActive: true }],
    });
    expect(container.querySelector(".service-cleaner-summary")).toHaveTextContent("CleanerDemo One");
  });
  it.each([
    ["while the assignment loads", { isLoadingAssignments: true }],
    ["when the assignment cannot load", { hasAssignmentsError: true }],
  ])("names the assigned cleaner %s, if another screen already loaded the name", (_when, state) => {
    cleanerService.getCleanerContactsById.mockReturnValueOnce(new Promise(() => {}));
    const { container } = renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["c1"] }, {}, {
      ...state, loadedCleanerNames: { c1: "Demo One" },
    });
    expect(container.querySelector(".service-cleaner-summary")).toHaveTextContent("CleanerDemo One");
  });
  it("does not guess the cleaner of an assignment that cannot load", () => {
    const { container } = renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["c1"] }, {}, { hasAssignmentsError: true });
    expect(container.querySelector(".service-cleaner-summary")).toHaveTextContent("CleanerNot provided");
  });
  it.each([
    ["the team", "Assigned cleaners"],
    ["the hours", "Cleaner hours"],
    ["the pay", "Each cleaner's pay"],
  ])("offers to read %s again where it could not be loaded", (_what, title) => {
    const onRetryTeam = vi.fn();
    renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["c1"], cleanerPayout: 100, pay: { mode: "HOURLY", rateCents: 2500 } },
      { onRefreshWorkedTime: vi.fn(), onRetryTeam }, { hasAssignmentsError: true });
    const section = within(screen.getByRole("heading", { name: title }).closest("section"));
    expect(section.getByRole("alert")).toBeVisible();
    fireEvent.click(section.getByRole("button", { name: "Retry" }));
    expect(onRetryTeam).toHaveBeenCalledOnce();
  });
  it("says that a cleaner has no name anymore wherever the service pays or counts hours", () => {
    renderJobDetail("IN_PROGRESS", {
      schemaVersion: 2, assignedCleanerIds: ["c1"], clientPrice: 200, cleanerPayout: 100, pay: { mode: "HOURLY", rateCents: 2500 },
    }, { onRefreshWorkedTime: vi.fn() }, { assignments: [{ id: "a1", cleanerId: "c1", source: "MANAGER_DIRECT", isActive: true }] });
    const unnamed = (title) => within(screen.getByRole("heading", { name: title }).closest("section")).getByText("Not provided");
    expect(unnamed("Cleaner hours")).toBeInTheDocument();
    expect(unnamed("Each cleaner's pay")).toBeInTheDocument();
  });
  it("unknown Run state directs to existing retry/loading controls without creating", () => {
    const create = vi.fn();
    const open = vi.fn();
    renderJobDetail("ASSIGNED", {}, { onCreateChecklistRun: create, onOpenChecklistRun: open }, { isLoading: true });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Checklist" }));
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    expect(within(screen.getByRole("region", { name: "What do you want to do?" })).getByRole("status")).toHaveTextContent("Checking whether a checklist has been created…");
    expect(create).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
  it("multiple assigned cleaners require explicit recipient selection", () => {
    renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["c1", "c2"] }, {}, {
      knownCleaners: [{ id: "c1", name: "Demo One" }, { id: "c2", name: "Demo Two" }],
      assignments: [{ id: "a1", cleanerId: "c1", isActive: true }, { id: "a2", cleanerId: "c2", isActive: true }],
    });
    fireEvent.click(screen.getByRole("button", { name: "Next step: Prepare reminder" }));
    expect(screen.getByRole("status")).toHaveTextContent(/Choose the assigned cleaner below/);
    expect(screen.queryByRole("heading", { name: /Review reminder for/ })).not.toBeInTheDocument();
  });
  it.each([
    ["COMPLETED", {}],
    ["ASSIGNED", { archivedAt: { seconds: 1 } }],
  ])("%s historical service offers no action, only its saved checklist: %j", (status, overrides) => {
    const complete = vi.fn();
    const open = vi.fn();
    const { container } = renderJobDetail(status, { schemaVersion: 2, ...overrides }, {
      onCompleteCleaning: complete, onOpenChecklistRun: open,
    }, { run: { id: "initial", status: "READY_FOR_REVIEW" } });
    expect(screen.queryByRole("heading", { name: "What do you want to do?" })).not.toBeInTheDocument();
    expect(container.querySelector(".job-intents__actions")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Choose intention:/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See checklist and photos" }));
    expect(open).toHaveBeenCalledOnce();
    expect(complete).not.toHaveBeenCalled();
  });
  it.each(["UNASSIGNED", "ASSIGNED", "IN_PROGRESS"])("%s retains all five operational intentions without mutating on render", (status) => {
    const complete = vi.fn();
    const { container } = renderJobDetail(status, {}, { onCompleteCleaning: complete });
    expect(screen.getByRole("heading", { name: "What do you want to do?" })).toBeVisible();
    expect(within(container.querySelector(".job-intents__actions")).getAllByRole("button")).toHaveLength(5);
    expect(complete).not.toHaveBeenCalled();
  });
  it("completion intention opens confirmation, not an immediate mutation", () => {
    const complete = vi.fn();
    renderJobDetail("ASSIGNED", {}, { onCompleteCleaning: complete });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Complete job" }));
    expect(complete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Complete job" }));
    expect(complete).toHaveBeenCalledTimes(1);
  });
  it("schedule intention uses the original edit/save handler and warning", async () => {
    const update = vi.fn().mockResolvedValue({ job: { scheduledDate: "2026-10-06", scheduledStart: "12:00" } });
    renderJobDetail("ASSIGNED", { scheduledDate: "2026-10-05", scheduledStart: "11:00" }, { onUpdateSchedule: update });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    expect(screen.getByText(/resend the updated details/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Scheduled date"), { target: { value: "2026-10-06" } });
    fireEvent.change(screen.getByLabelText("Scheduled time"), { target: { value: "12:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    expect(screen.getByLabelText("Scheduled date")).toHaveValue("2026-10-06");
    fireEvent.click(screen.getByRole("button", { name: "Save schedule" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith({
      scheduledDate: "2026-10-06", scheduledStart: "12:00", expectedScheduleRevision: 0,
    }));
  });
  it("lets an eligible Job schedule change and warns that an external cleaner message may be stale", async () => {
    const onUpdateSchedule = vi.fn().mockResolvedValue({
      changed: true,
      job: { scheduledDate: "2026-10-02", scheduledStart: "14:30" },
    });
    renderJobDetail("OFFERED", {
      scheduledDate: "2026-10-01",
      scheduledStart: "10:00",
    }, { onUpdateSchedule });

    const scheduleAction = screen.getByRole("button", { name: "Choose intention: Change date / time" });
    const detailsAction = screen.getByRole("button", { name: "Edit job details" });
    expect(scheduleAction.compareDocumentPosition(detailsAction) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(scheduleAction);
    expect(screen.getByLabelText("Scheduled date")).toHaveValue("2026-10-01");
    expect(screen.getByLabelText("Scheduled time")).toHaveValue("10:00");
    fireEvent.change(screen.getByLabelText("Scheduled date"), { target: { value: "2026-10-02" } });
    fireEvent.change(screen.getByLabelText("Scheduled time"), { target: { value: "14:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save schedule" }));

    await waitFor(() => {
      expect(onUpdateSchedule).toHaveBeenCalledWith({
        scheduledDate: "2026-10-02",
        scheduledStart: "14:30",
        expectedScheduleRevision: 0,
      });
      expect(screen.getByRole("status")).toHaveTextContent("Schedule updated.");
      expect(screen.getByText(/please resend the updated details/i)).toBeVisible();
    });
  });

  it("rejects an invalid date before saving and allows leaving the time blank", async () => {
    const onUpdateSchedule = vi.fn();
    renderJobDetail("UNASSIGNED", { scheduledDate: "2026-10-01", scheduledStart: "09:00" }, { onUpdateSchedule });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    fireEvent.change(screen.getByLabelText("Scheduled date"), { target: { value: "2026-02-30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save schedule" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a valid calendar date.");
    expect(onUpdateSchedule).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Scheduled date"), { target: { value: "2026-10-02" } });
    fireEvent.change(screen.getByLabelText("Scheduled time"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save schedule" }));
    await waitFor(() => expect(onUpdateSchedule).toHaveBeenCalledWith({
      scheduledDate: "2026-10-02",
      scheduledStart: "",
      expectedScheduleRevision: 0,
    }));
  });

  it("waits for a delayed checklist load before the schedule action is available", async () => {
    let finish;
    const getChecklistRun = () => new Promise(resolve => { finish = resolve; });
    function DelayedChecklist() {
      const [loading, setLoading] = useState(true);
      useEffect(() => { void getChecklistRun().then(() => setLoading(false)); }, []);
      return jobDetail("ASSIGNED", { scheduledDate: "2026-10-01" }, {}, { isLoading: loading });
    }
    renderExpanded(<DelayedChecklist />);
    const action = screen.getByRole("button", { name: "Choose intention: Change date / time" });
    expect(action).toBeDisabled();
    expect(screen.getByText("Checking whether a checklist has been created…")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save schedule" })).not.toBeInTheDocument();
    await act(() => finish(null));
    expect(action).toBeEnabled();
    fireEvent.click(action);
    expect(screen.getByLabelText("Scheduled date")).toHaveValue("2026-10-01");
  });

  it("lets a manager change the date while the checklist is blank", () => {
    renderJobDetail("ASSIGNED", { scheduledDate: "2026-10-01" }, {}, { run: { id: "initial", status: "DRAFT" } });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    expect(screen.getByRole("button", { name: "Save schedule" })).toBeVisible();
    expect(screen.queryByText(/Do not delete and recreate the job/i)).not.toBeInTheDocument();
  });

  it("explains why a started checklist prevents schedule edits", () => {
    renderJobDetail("ASSIGNED", {}, {}, { run: { id: "initial", status: "DRAFT", draft: { revision: 1 } } });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    expect(screen.queryByRole("button", { name: "Save schedule" })).not.toBeInTheDocument();
    expect(screen.getByText(/Do not delete and recreate the job/i)).toBeVisible();
  });

  it("does not allow schedule edits for IN_PROGRESS Jobs", () => {
    renderJobDetail("IN_PROGRESS", { scheduledDate: "2026-10-01" });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    expect(screen.queryByRole("button", { name: "Save schedule" })).not.toBeInTheDocument();
    expect(screen.getByText(/only before work starts/i)).toBeVisible();
  });

  it("does not allow schedule edits on archived Jobs", () => {
    renderJobDetail("ASSIGNED", { archivedAt: { seconds: 1 } });
    expect(screen.queryByRole("button", { name: "Choose intention: Change date / time" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save schedule" })).not.toBeInTheDocument();
  });

  it("keeps the schedule form open with a useful error after a callable failure", async () => {
    const onUpdateSchedule = vi.fn().mockRejectedValue(new Error("offline"));
    renderJobDetail("UNASSIGNED", { scheduledDate: "2026-10-01" }, { onUpdateSchedule });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    fireEvent.change(screen.getByLabelText("Scheduled date"), { target: { value: "2026-10-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Save schedule" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to update the schedule.");
    expect(screen.getByLabelText("Scheduled date")).toHaveValue("2026-10-03");
  });

  it("holds the revision captured when editing and requires review after a conflict", async () => {
    const onUpdateSchedule = vi.fn().mockRejectedValue({ details: { reason: "stale-schedule" } });
    renderJobDetail("UNASSIGNED", { scheduledDate: "2026-10-01", scheduleRevision: 3 }, { onUpdateSchedule });
    fireEvent.click(screen.getByRole("button", { name: "Choose intention: Change date / time" }));
    fireEvent.change(screen.getByLabelText("Scheduled date"), { target: { value: "2026-10-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Save schedule" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/schedule changed while this form was open/i);
    expect(onUpdateSchedule).toHaveBeenCalledWith(expect.objectContaining({ expectedScheduleRevision: 3 }));
    expect(screen.queryByRole("button", { name: "Save schedule" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review current schedule" }));
    expect(screen.getByLabelText("Scheduled date")).toHaveValue("2026-10-01");
  });

  it("shows responses and lets the manager open only a safe, manual draft for a pending cleaner", () => {
    renderJobDetail("ASSIGNED", {
      schemaVersion: 2, assignedCleanerIds: ["ana", "becca"], scheduleRevision: 4,
      scheduledDate: "2026-10-03", scheduledStart: "14:30",
      guestName: "Private Guest", notes: "Private ops",
      scheduleConfirmation: { revision: 4, byCleaner: {
        ana: { assignmentId: "a", state: "PENDING" },
        becca: { assignmentId: "b", state: "CONFIRMED" },
        tina: { assignmentId: "c", state: "DECLINED" },
      } },
    }, {}, { knownCleaners: [
      { id: "ana", name: "Ana", phone: "+1 202 555 0100", preferredLanguage: "pt" },
      { id: "becca", name: "Becca" }, { id: "tina", name: "Tina" },
    ] });
    const section = within(screen.getByRole("region", { name: "New date confirmation" }));
    expect(section.getByRole("status")).toHaveTextContent("Awaiting confirmation of the new date · Pending responses: 1");
    expect(section.getByText("Confirmed")).toBeVisible();
    expect(section.getByText("Unavailable")).toBeVisible();
    expect(section.queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(section.getByRole("button", { name: "Notify on WhatsApp" }));
    const draft = new URL(section.getByRole("link", { name: "Open draft in WhatsApp" }).href);
    expect(draft.origin).toBe("https://wa.me");
    expect(draft.pathname).toBe("/12025550100");
    const message = draft.searchParams.get("text");
    expect(message).toContain("Pacific Beach Condo");
    expect(message).toContain("14:30");
    expect(message).toContain("Minha agenda: https://clean-flow-prototipo.web.app/agenda");
    expect(message).not.toMatch(/Private Guest|Private ops|\?token|\/offer\//);
  });

  it("lets the manager explicitly offer a new vacancy without issuing a public link", async () => {
    const onOfferManualReplacement = vi.fn().mockRejectedValue({ details: { reason: "automatic-offers-active" } });
    renderJobDetail("UNASSIGNED", {
      schemaVersion: 2, assignedCleanerIds: [], scheduleRevision: 4,
      requiredCleanerCount: 1, offerDistributionMode: "FIRST_ACCEPT_WINS",
      automaticOfferBatch: { version: 2, capacity: 1 },
      scheduleConfirmation: { revision: 4, byCleaner: { ana: { assignmentId: "a", state: "DECLINED" } } },
    }, { onOfferManualReplacement }, { availableCleaners: [
      { id: "ana", name: "Ana", active: true }, { id: "becca", name: "Becca", active: true },
    ] });
    const section = within(screen.getByRole("region", { name: "New date confirmation" }));
    expect(section.queryByRole("option", { name: "Ana" })).not.toBeInTheDocument();
    fireEvent.change(section.getByRole("combobox", { name: "Cleaner for the open spot" }), { target: { value: "becca" } });
    fireEvent.click(section.getByRole("button", { name: "Offer the spot to another cleaner" }));
    expect(await section.findByRole("alert")).toHaveTextContent(/automatic offers are still awaiting responses/i);
    expect(onOfferManualReplacement).toHaveBeenCalledExactlyOnceWith("becca", 4);
    expect(section.queryByRole("link")).not.toBeInTheDocument();
  });

  it("lets a manager edit guest name and notes without rewriting the implicit service type", async () => {
    const onUpdateDetails = vi.fn().mockResolvedValue({
      guestName: "Updated guest",
      notes: "Text the cleaner at arrival.",
    });
    renderJobDetail("UNASSIGNED", { guestName: "Original guest", notes: "Old note" }, { onUpdateDetails });

    expect(screen.getByText("Old note")).toBeVisible();
    expect(screen.getByText("Standard (guest turnover)")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit job details" }));
    expect(screen.getByLabelText("Service type")).toHaveValue("STANDARD");
    fireEvent.change(screen.getByLabelText("Guest name (optional)"), { target: { value: " Updated guest " } });
    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: " Text the cleaner at arrival. " } });
    fireEvent.click(screen.getByRole("button", { name: "Save details" }));

    await waitFor(() => {
      expect(onUpdateDetails).toHaveBeenCalledWith({
        guestName: "Updated guest",
        notes: "Text the cleaner at arrival.",
      });
      expect(screen.getByRole("status")).toHaveTextContent("Job details saved.");
    });
  });

  it("previews the selected type's current rates before a manager changes service details", () => {
    const property = { serviceRates: { MOVE_IN_OUT: {
      client: { mode: "HOURLY", amountCents: 4321 }, cleaner: { mode: "FIXED", amountCents: 6500 },
    } } };
    renderJobDetail("UNASSIGNED", {}, {}, {}, property);
    fireEvent.click(screen.getByRole("button", { name: "Edit job details" }));
    fireEvent.change(screen.getByLabelText("Service type"), { target: { value: "MOVE_IN_OUT" } });
    expect(screen.getByRole("status")).toHaveTextContent("Client price · $43.21 per hour");
    expect(screen.getByRole("status")).toHaveTextContent("Cleaner pay · $65.00");
    fireEvent.change(screen.getByLabelText("Service type"), { target: { value: "DEEP_CLEANING" } });
    expect(screen.getByRole("status")).toHaveTextContent("Client price · Not set");
  });

  it("preserves the edit form and shows an error when saving Job details fails", async () => {
    const onUpdateDetails = vi.fn().mockRejectedValue(new Error("offline"));
    renderJobDetail("UNASSIGNED", {}, { onUpdateDetails });

    fireEvent.click(screen.getByRole("button", { name: "Edit job details" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "New note" } });
    fireEvent.click(screen.getByRole("button", { name: "Save details" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Unable to update job details. Try again."));
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("New note");
  });

  it("says why a completed or archived service cannot be edited, instead of a button that does nothing", () => {
    const { rerender } = renderJobDetail("COMPLETED");

    expect(screen.queryByRole("button", { name: "Edit job details" })).not.toBeInTheDocument();
    expect(screen.getByText("Completed or archived job details are read-only to preserve history.")).toBeVisible();

    rerender(
      <TranslationProvider>
        <JobDetail
          job={{ id: "job-1", propertyName: "Pacific Beach Condo", operationalStatus: "ASSIGNED", archivedAt: { seconds: 1 } }}
          knownCleaners={[]}
          offers={[]}
          isLoadingOffers={false}
          hasOffersError={false}
          assignments={[]}
          isLoadingAssignments={false}
          hasAssignmentsError={false}
          issues={[]}
          isLoadingIssues={false}
          hasIssuesError={false}
          onBack={vi.fn()}
          onOfferToCleaners={vi.fn()}
          onRefreshOffers={vi.fn()}
          onUpdateDetails={vi.fn()}
        />
      </TranslationProvider>,
    );

    expect(screen.queryByRole("button", { name: "Edit job details" })).not.toBeInTheDocument();
    expect(screen.getByText("Completed or archived job details are read-only to preserve history.")).toBeVisible();
  });

  it("shows derived gross margin only with both Job price snapshots and lets a manager edit only those prices", async () => {
    const onUpdatePrices = vi.fn().mockResolvedValue(undefined);
    const { rerender } = renderJobDetail("UNASSIGNED", {
      clientPrice: 350,
      cleanerPayout: 200,
    }, { onUpdatePrices });

    expect(screen.getByText("Gross margin")).toBeVisible();
    expect(screen.getByText("$350.00")).toBeVisible();
    expect(screen.getByText("$200.00")).toBeVisible();
    expect(screen.getByText("$150.00")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit prices" }));
    const clientPriceInputs = screen.getAllByLabelText("Client price");
    const cleanerPayoutInputs = screen.getAllByLabelText("Cleaner pay");
    fireEvent.change(clientPriceInputs.at(-1), { target: { value: "375" } });
    fireEvent.change(cleanerPayoutInputs.at(-1), { target: { value: "210" } });
    fireEvent.click(screen.getByRole("button", { name: "Save prices" }));

    await waitFor(() => {
      expect(onUpdatePrices).toHaveBeenCalledWith({ clientPrice: 375, cleanerPayout: 210 });
    });

    rerender(
      <TranslationProvider>
        <JobDetail
          job={{ id: "job-1", propertyName: "Pacific Beach Condo", operationalStatus: "UNASSIGNED" }}
          knownCleaners={[]}
          offers={[]}
          isLoadingOffers={false}
          hasOffersError={false}
          assignments={[]}
          isLoadingAssignments={false}
          hasAssignmentsError={false}
          issues={[]}
          isLoadingIssues={false}
          hasIssuesError={false}
          onBack={vi.fn()}
          onOfferToCleaners={vi.fn()}
          onRefreshOffers={vi.fn()}
          onRefreshIssues={vi.fn()}
          onCreatePublicOfferLink={vi.fn()}
          onAssignCleaner={vi.fn()}
          onRemoveAssignment={vi.fn()}
          onReplaceAssignment={vi.fn()}
          onStartCleaning={vi.fn()}
          onCompleteCleaning={vi.fn()}
          onUpdatePrices={vi.fn()}
          onSimulateAssignedCleaner={vi.fn()}
          onResolveIssue={vi.fn()}
        />
      </TranslationProvider>,
    );

    expect(screen.getAllByText("Not set")).toHaveLength(3);
  });

  it("previews assigned Property details and copies sensitive access only after explicit confirmation", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    renderJobDetail("ASSIGNED", {
      propertyId: "property-1",
      assignedCleanerId: "cleaner-a",
      assignedCleanerName: "Ana",
      scheduledDate: "2026-09-08",
      scheduledStart: "10:30",
      notes: "Internal manager note",
      clientPrice: 350,
      cleanerPayout: 200,
    }, {}, { knownCleaners: [{ id: "cleaner-a", name: "Ana", phone: "19495551234" }] }, {
      id: "property-1",
      garageParking: "Garage entrance",
      cleanerInstructions: "Please reset the thermostat.",
      accessInstructions: "Use side door code 8877.",
      keyCodeInfo: "Lockbox key 3921.",
      additionalNotes: "Internal property note",
      address: "Private street address",
      defaultClientPrice: 600,
    });

    fireEvent.click(screen.getByRole("button", { name: "Prepare message" }));
    expect(writeText).not.toHaveBeenCalled();

    const preview = screen.getByRole("region", { name: "Review reminder for Ana" });
    expect(within(preview).getByText(/Please reset the thermostat/)).toBeVisible();
    expect(within(preview).getByText(/Garage entrance/)).toBeVisible();
    expect(within(preview).getByText(/Use side door code 8877/)).toBeVisible();
    expect(within(preview).getByText(/Lockbox key 3921/)).toBeVisible();
    expect(within(preview).getByText(/Property access details — private/)).toBeVisible();

    const message = within(preview).getByText(/Hi Ana! 😊/);
    expect(message).toHaveTextContent("Date: Sep 8, 2026");
    expect(message).toHaveTextContent(/Time: 10:30\sAM/);
    expect(message).toHaveTextContent("Please reset the thermostat.");
    expect(message).not.toHaveTextContent("Garage entrance");
    expect(message).not.toHaveTextContent("8877");
    expect(message).not.toHaveTextContent("3921");
    expect(message).not.toHaveTextContent("Private street address");
    expect(message).not.toHaveTextContent("Internal manager note");
    expect(message).not.toHaveTextContent("Internal property note");
    expect(message).not.toHaveTextContent("350");
    expect(message).not.toHaveTextContent("200");

    const whatsappLink = within(preview).getByRole("link", { name: "Open in WhatsApp" });
    expect(new URL(whatsappLink.href).searchParams.get("text")).toBe(message.textContent);

    fireEvent.click(within(preview).getByRole("checkbox", {
      name: "Include these sensitive access details in the copied message",
    }));
    const confirmedMessage = within(preview).getByText(/Hi Ana! 😊/);
    expect(confirmedMessage).toHaveTextContent("Sensitive access details:");
    expect(confirmedMessage).toHaveTextContent("Garage entrance");
    expect(confirmedMessage).toHaveTextContent("Use side door code 8877");
    expect(confirmedMessage).toHaveTextContent("Lockbox key 3921");
    expect(new URL(whatsappLink.href).searchParams.get("text")).toBe(confirmedMessage.textContent);

    fireEvent.click(within(preview).getByRole("button", { name: "Copy reminder" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0][0]).toBe(confirmedMessage.textContent);
    expect(writeText.mock.calls[0][0]).toMatch(/Time: 10:30\sAM$/m);
    expect(writeText.mock.calls[0][0]).toContain("Use side door code 8877");
    expect(writeText.mock.calls[0][0]).not.toContain("Private street address");
    expect(writeText.mock.calls[0][0]).not.toContain("Internal property note");
    expect(writeText.mock.calls[0][0]).not.toContain("350");
    expect(await screen.findByRole("button", { name: "Message copied" })).toBeVisible();

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });

  it.each([
    ["en", "Prepare message", "Review reminder for Ana", "Open in WhatsApp", "WhatsApp opens with a prefilled draft."],
    ["pt", "Preparar mensagem", "Revisar lembrete para Ana", "Abrir no WhatsApp", "O WhatsApp abrirá uma mensagem preenchida."],
    ["es", "Preparar mensaje", "Revisar recordatorio para Ana", "Abrir en WhatsApp", "WhatsApp abrirá un borrador con el mensaje."],
  ])("localizes the assigned-cleaner message action in %s", (language, prepareLabel, previewTitle, actionLabel, note) => {
    const previousLanguage = window.localStorage.getItem("cleanflow-language");
    window.localStorage.setItem("cleanflow-language", language);
    const { unmount } = renderJobDetail("ASSIGNED", {
      schemaVersion: 2,
      assignedCleanerIds: ["cleaner-a"],
      scheduledDate: "2026-09-08",
    }, {}, {
      knownCleaners: [{ id: "cleaner-a", name: "Ana", phone: "+19495551234" }],
      assignments: [{ id: "assignment-a", cleanerId: "cleaner-a", cleanerNameSnapshot: "Ana", isActive: true, executionStatus: "ASSIGNED" }],
    });
    try {
      fireEvent.click(screen.getByRole("button", { name: prepareLabel }));
      expect(screen.getByRole("region", { name: previewTitle })).toBeVisible();
      expect(screen.getByRole("link", { name: actionLabel })).toBeVisible();
      expect(screen.getByText(new RegExp(note))).toBeVisible();
    } finally {
      unmount();
      if (previousLanguage === null) window.localStorage.removeItem("cleanflow-language");
      else window.localStorage.setItem("cleanflow-language", previousLanguage);
    }
  });

  it("builds the assigned-cleaner reminder in the Cleaner language while keeping preview controls in manager English", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    window.localStorage.setItem("cleanflow-language", "en");
    renderJobDetail("ASSIGNED", {
      schemaVersion: 2,
      propertyId: "property-1",
      propertyName: "Harbor View Condo",
      assignedCleanerIds: ["cleaner-a"],
      scheduledDate: "2026-09-08",
      scheduledStart: "10:30",
    }, {}, {
      knownCleaners: [{ id: "cleaner-a", name: "Ana", phone: "+19495551234", preferredLanguage: "pt" }],
      assignments: [{ id: "assignment-a", cleanerId: "cleaner-a", cleanerNameSnapshot: "Ana", isActive: true, executionStatus: "ASSIGNED" }],
    }, {
      id: "property-1",
      cleanerInstructions: "Reinicie o termostato.",
    });

    fireEvent.click(screen.getByRole("button", { name: "Prepare message" }));
    const preview = screen.getByRole("region", { name: "Review reminder for Ana" });
    expect(within(preview).getByText("Message for Ana · Portuguese")).toBeVisible();
    const message = within(preview).getByText(/Olá Ana! 😊/);
    expect(message).toHaveTextContent("Data:");
    expect(message).toHaveTextContent("Reinicie o termostato.");
    const whatsappLink = within(preview).getByRole("link", { name: "Open in WhatsApp" });
    expect(new URL(whatsappLink.href).searchParams.get("text")).toBe(message.textContent);
    fireEvent.click(within(preview).getByRole("button", { name: "Copy reminder" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0][0]).toBe(message.textContent);
    expect(await screen.findByRole("button", { name: "Message copied" })).toBeVisible();

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });

  it.each([
    ["en", "pt", "Olá, Ana!", "Message for Ana · Portuguese", "Copy offer message"],
    ["pt", "en", "Hi Ana,", "Mensagem para Ana · Inglês", "Copiar mensagem da oferta"],
    ["en", "es", "Hola, Ana:", "Message for Ana · Spanish", "Copy offer message"],
  ])("uses %s manager UI with %s Cleaner preference for the Offer message", async (
    managerLanguage,
    cleanerLanguage,
    expectedGreeting,
    expectedContext,
    managerCopyLabel,
  ) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    window.localStorage.setItem("cleanflow-language", managerLanguage);
    const onCreatePublicOfferLink = vi.fn().mockResolvedValue({
      url: "https://cleanflow.example/offer/target-language",
      offeredCompensation: 125,
    });

    renderJobDetail("OFFERED", {
      schemaVersion: 1,
      scheduledDate: "2026-09-08",
      cleanerPayout: 125,
      offers: [{ id: "offer-a", cleanerId: "cleaner-a", cleanerName: "Ana", status: "PENDING" }],
    }, { onCreatePublicOfferLink }, {
      knownCleaners: [{ id: "cleaner-a", name: "Ana", phone: "+19495551234", preferredLanguage: cleanerLanguage }],
    });

    fireEvent.click(screen.getByRole("button", {
      name: managerLanguage === "pt" ? "Criar link público" : "Create public link",
    }));
    fireEvent.click(screen.getByRole("button", {
      name: managerLanguage === "pt" ? "Criar link público" : "Create public link",
    }));
    await waitFor(() => expect(onCreatePublicOfferLink).toHaveBeenCalledOnce());

    expect(screen.getByText(expectedContext)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: managerCopyLabel }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0][0]).toContain(expectedGreeting);
    expect(writeText.mock.calls[0][0]).toMatch(/125/);
    const whatsappLink = screen.getByRole("link", {
      name: managerLanguage === "pt" ? "Abrir no WhatsApp" : "Open in WhatsApp",
    });
    expect(whatsappLink.href).toBe("https://wa.me/19495551234");
    expect(screen.getByRole("button", {
      name: managerLanguage === "pt" ? "Mensagem da oferta copiada" : "Offer message copied",
    })).toBeVisible();

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });

  it("uses only the active assigned cleaner and exact linked Property for schema-v2 reminders", () => {
    renderJobDetail("ASSIGNED", {
      schemaVersion: 2,
      propertyId: "property-1",
      assignedCleanerIds: ["cleaner-a"],
    }, {}, {
      assignments: [{
        id: "assignment-a",
        cleanerId: "cleaner-a",
        cleanerNameSnapshot: "Ana",
        isActive: true,
        executionStatus: "ASSIGNED",
      }],
    }, {
      id: "different-property",
      keyCodeInfo: "Must not be included",
    });

    fireEvent.click(screen.getByRole("button", { name: "Prepare message" }));

    expect(screen.getByRole("region", { name: "Review reminder for Ana" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Copy reminder" })).toBeEnabled();
    expect(screen.queryByText(/Must not be included/)).not.toBeInTheDocument();
  });

  it("explains first open in the Hub and preserves the optional manager creation path", () => {
    const create = vi.fn();
    renderJobDetail("ASSIGNED", { propertyId: "property-demo", assignedCleanerId: "cleaner-demo" }, { onCreateChecklistRun: create });
    expect(screen.getByText(/The assigned cleaner can open the checklist in the Hub/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Create checklist" })).toBeEnabled();
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    { status: "COMPLETED", checklist: {} },
    { status: "ASSIGNED", checklist: { isLoading: true } },
    { status: "ASSIGNED", checklist: { hasLoadError: true } },
  ])("does not promise first open on an unavailable or unverified Job: %j", ({ status, checklist }) => {
    renderJobDetail(status, { propertyId: "property-demo" }, {}, checklist);
    expect(screen.queryByText(/The assigned cleaner can open the checklist in the Hub/)).not.toBeInTheDocument();
  });

  it("shows a manager Create checklist action and prevents another click while creation is pending", () => {
    const onCreateChecklistRun = vi.fn();
    const { rerender } = renderJobDetail(
      "UNASSIGNED",
      {},
      { onCreateChecklistRun },
    );

    fireEvent.click(screen.getByRole("button", { name: "Create checklist" }));
    expect(onCreateChecklistRun).toHaveBeenCalledTimes(1);

    rerender(
      <TranslationProvider>
        <JobDetail
          job={{ id: "job-1", propertyName: "Pacific Beach Condo", operationalStatus: "UNASSIGNED" }}
          knownCleaners={[]}
          offers={[]}
          isLoadingOffers={false}
          hasOffersError={false}
          assignments={[]}
          isLoadingAssignments={false}
          hasAssignmentsError={false}
          issues={[]}
          isLoadingIssues={false}
          hasIssuesError={false}
          checklistRun={null}
          isLoadingChecklistRun={false}
          hasChecklistRunError={false}
          isCreatingChecklistRun
          hasCreateChecklistRunError={false}
          onBack={vi.fn()}
          onOfferToCleaners={vi.fn()}
          onRefreshOffers={vi.fn()}
          onRefreshIssues={vi.fn()}
          onRefreshChecklistRun={vi.fn()}
          onCreateChecklistRun={onCreateChecklistRun}
          onOpenChecklistRun={vi.fn()}
          onCreatePublicOfferLink={vi.fn()}
          onAssignCleaner={vi.fn()}
          onRemoveAssignment={vi.fn()}
          onReplaceAssignment={vi.fn()}
          onStartCleaning={vi.fn()}
          onCompleteCleaning={vi.fn()}
          onSimulateAssignedCleaner={vi.fn()}
          onResolveIssue={vi.fn()}
        />
      </TranslationProvider>,
    );

    const pendingButton = screen.getByRole("button", { name: "Creating checklist…" });
    expect(pendingButton).toBeDisabled();
    fireEvent.click(pendingButton);
    expect(onCreateChecklistRun).toHaveBeenCalledTimes(1);
  });

  it("labels Draft, review-ready, and abandoned Runs accurately and exposes a creation error", () => {
    const onOpenChecklistRun = vi.fn();
    const existingRun = {
      id: "initial",
      status: "DRAFT",
      checklistItemCount: 28,
      inventoryItemCount: 13,
      requiredPhotoTypes: [],
    };
    const { rerender } = renderJobDetail(
      "UNASSIGNED",
      {},
      { onOpenChecklistRun },
      { run: existingRun },
    );

    expect(screen.queryByRole("button", { name: "Create checklist" })).not.toBeInTheDocument();
    expect(screen.getByText("Checklist in progress — waiting for the cleaner to send it for review.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "View checklist progress" }));
    expect(onOpenChecklistRun).toHaveBeenCalledTimes(1);

    rerender(
      <TranslationProvider><JobDetail
        job={{ id: "job-1", propertyName: "Pacific Beach Condo", operationalStatus: "ASSIGNED" }}
        knownCleaners={[]} offers={[]} assignments={[]} issues={[]}
        checklistRun={{ ...existingRun, status: "READY_FOR_REVIEW" }}
        onOpenChecklistRun={onOpenChecklistRun}
      /></TranslationProvider>,
    );
    expect(screen.getByText("Checklist ready for manager review.")).toBeVisible();
    expect(screen.getByText("The checklist is ready for manager review. Open it to approve and complete this job.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Open checklist" })).toBeVisible();

    rerender(
      <TranslationProvider><JobDetail
        job={{ id: "job-1", propertyName: "Pacific Beach Condo", operationalStatus: "COMPLETED" }}
        knownCleaners={[]} offers={[]} assignments={[]} issues={[]}
        checklistRun={{ ...existingRun, status: "ABANDONED" }}
        onOpenChecklistRun={onOpenChecklistRun}
      /></TranslationProvider>,
    );
    expect(screen.getByText("This checklist draft was abandoned when the job was completed.")).toBeVisible();
    expect(screen.getByRole("button", { name: "View abandoned checklist" })).toBeVisible();

    rerender(
      <TranslationProvider>
        <JobDetail
          job={{ id: "job-1", propertyName: "Pacific Beach Condo", operationalStatus: "UNASSIGNED" }}
          knownCleaners={[]}
          offers={[]}
          isLoadingOffers={false}
          hasOffersError={false}
          assignments={[]}
          isLoadingAssignments={false}
          hasAssignmentsError={false}
          issues={[]}
          isLoadingIssues={false}
          hasIssuesError={false}
          checklistRun={null}
          isLoadingChecklistRun={false}
          hasChecklistRunError={false}
          isCreatingChecklistRun={false}
          hasCreateChecklistRunError
          onBack={vi.fn()}
          onOfferToCleaners={vi.fn()}
          onRefreshOffers={vi.fn()}
          onRefreshIssues={vi.fn()}
          onRefreshChecklistRun={vi.fn()}
          onCreateChecklistRun={vi.fn()}
          onOpenChecklistRun={vi.fn()}
          onCreatePublicOfferLink={vi.fn()}
          onAssignCleaner={vi.fn()}
          onRemoveAssignment={vi.fn()}
          onReplaceAssignment={vi.fn()}
          onStartCleaning={vi.fn()}
          onCompleteCleaning={vi.fn()}
          onSimulateAssignedCleaner={vi.fn()}
          onResolveIssue={vi.fn()}
        />
      </TranslationProvider>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Unable to create the checklist. Try again.");
  });

  it("creates, copies, replaces, and revokes a cleaner link only for an eligible Draft Run", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const capability = { state: "NONE" };
    const onIssueChecklistCapability = vi.fn().mockImplementation(async (cleanerId) => {
      Object.assign(capability, { state: "ACTIVE", cleanerId, issuedAt: "2026-09-29T12:00:00Z" });
      return { url: "https://cleanflow.example/checklist?t=token", capability: { ...capability } };
    });
    const onRevokeChecklistCapability = vi.fn();
    renderJobDetail("ASSIGNED", {
      schemaVersion: 2,
      assignedCleanerIds: ["cleaner-a"],
      offers: [{ id: "offer-a", cleanerId: "cleaner-a", status: "INTERESTED" }],
    }, { onIssueChecklistCapability, onRevokeChecklistCapability }, {
      run: { id: "initial", status: "DRAFT", checklistItemCount: 28, inventoryItemCount: 13 },
      capability,
    });

    fireEvent.click(screen.getByRole("button", { name: "Create cleaner link" }));
    await waitFor(() => expect(onIssueChecklistCapability).toHaveBeenCalledWith("cleaner-a"));
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith("https://cleanflow.example/checklist?t=token");
    expect(screen.getByRole("button", { name: "Revoke link" })).toBeVisible();
  });

  it("shows a Checklist Run load error with a retry action", () => {
    const onRefreshChecklistRun = vi.fn();
    renderJobDetail(
      "UNASSIGNED",
      {},
      { onRefreshChecklistRun },
      { hasLoadError: true },
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Unable to load the checklist.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRefreshChecklistRun).toHaveBeenCalledTimes(1);
  });

  it("uses assignment intent without a duplicate top CTA and preserves the Offers controls", () => {
    const onOfferToCleaners = vi.fn();
    renderJobDetail(
      "UNASSIGNED",
      { schemaVersion: 2, assignedCleanerIds: [] },
      { onOfferToCleaners },
    );

    expect(screen.getByRole("button", { name: "Choose intention: Assign / change cleaner" })).toBeVisible();
    expect(document.querySelector(".job-detail__quick-action")).not.toBeInTheDocument();
    const offersSection = screen.getByRole("region", { name: "Offers" });
    const offerButton = within(offersSection).getByRole("button", { name: "Offer cleaning to cleaners" });
    expect(offerButton).toHaveClass("button--primary");
    expect(screen.getAllByRole("button", { name: "Offer cleaning to cleaners" })).toHaveLength(1);
    fireEvent.click(offerButton);

    expect(onOfferToCleaners).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Refresh offers" })).toBeVisible();
  });

  it("the next step of a service nobody was offered yet opens the list of cleaners", () => {
    const onOfferToCleaners = vi.fn();
    renderJobDetail("UNASSIGNED", { schemaVersion: 2, assignedCleanerIds: [] }, { onOfferToCleaners });
    fireEvent.click(screen.getByRole("button", { name: "Next step: Offer cleaning to cleaners" }));
    expect(onOfferToCleaners).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([
    ["a cleaner has already answered", { offers: [{ id: "offer-1", cleanerId: "cleaner-1", cleanerName: "Ana", status: "DECLINED" }] }],
    ["the offers could not be read", { hasOffersError: true }],
  ])("the next step stays on the offers when %s", async (_why, overrides) => {
    const onOfferToCleaners = vi.fn();
    renderJobDetail("UNASSIGNED", { schemaVersion: 2, assignedCleanerIds: [], ...overrides }, { onOfferToCleaners });
    fireEvent.click(screen.getByRole("button", { name: "Next step: Offer cleaning to cleaners" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Offers" })).toHaveFocus());
    expect(onOfferToCleaners).not.toHaveBeenCalled();
  });

  it("retains the offer CTA for a legacy unassigned Job", () => {
    renderJobDetail("UNASSIGNED");

    expect(
      screen.getByRole("button", { name: "Offer cleaning to cleaners" }),
    ).toBeVisible();
  });

  it.each([
    { reason: "offers are loading", status: "UNASSIGNED", overrides: { isLoadingOffers: true } },
    { reason: "offers failed to load", status: "UNASSIGNED", overrides: { hasOffersError: true } },
    { reason: "an Offer exists", status: "UNASSIGNED", overrides: { offers: [{ id: "offer-a", cleanerId: "cleaner-a", status: "PENDING" }] } },
    { reason: "the Job is archived", status: "UNASSIGNED", overrides: { archivedAt: { seconds: 1 } } },
    { reason: "the Job is already offered", status: "OFFERED", overrides: {} },
  ])("hides the top Offer shortcut when $reason", ({ status, overrides }) => {
    renderJobDetail(status, overrides);
    expect(document.querySelector(".job-detail__quick-action")).not.toBeInTheDocument();
  });

  it("announces created Offers and focuses their section once after loading", () => {
    const originalScrollIntoView = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollIntoView",
    );
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    const props = {
      job: { id: "job-1", propertyName: "Pacific Beach Condo", operationalStatus: "OFFERED" },
      knownCleaners: [],
      offers: [{ id: "offer-a", cleanerId: "cleaner-a", cleanerName: "Ana", status: "PENDING" }],
      offersCreatedCount: 1,
      hasOffersError: false,
      assignments: [],
      issues: [],
      checklistCapability: { state: "NONE" },
      onOfferToCleaners: vi.fn(),
      onRefreshOffers: vi.fn(),
    };
    const detail = (isLoadingOffers) => (
      <TranslationProvider>
        <JobDetail {...props} isLoadingOffers={isLoadingOffers} />
      </TranslationProvider>
    );

    try {
      const { rerender } = render(detail(true));
      expect(scrollIntoView).not.toHaveBeenCalled();

      rerender(detail(false));
      const offersSection = screen.getByRole("region", { name: "Offers" });
      expect(within(offersSection).getByRole("status")).toHaveTextContent("1");
      expect(offersSection).toHaveFocus();
      expect(scrollIntoView).toHaveBeenCalledOnce();
      expect(scrollIntoView).toHaveBeenCalledWith({
        block: "start",
        behavior: "auto",
      });

      rerender(detail(false));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    } finally {
      if (originalScrollIntoView) {
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScrollIntoView);
      } else {
        delete HTMLElement.prototype.scrollIntoView;
      }
    }
  });

  it("copies a manual hourly offer in the cleaner's language without putting the rate in the WhatsApp URL", async () => {
    window.localStorage.setItem("cleanflow-language", "en");
    const user = userEvent.setup();
    const offeredPay = { mode: "HOURLY", rateCents: 3167 };
    const offer = { id: "hourly", cleanerId: "worker", cleanerName: "Example Cleaner", status: "PENDING", offeredPay };
    const onCreatePublicOfferLink = vi.fn().mockResolvedValue({ url: "https://example.test/offer/private-token", offeredPay });
    renderJobDetail("OFFERED", { schemaVersion: 1, pay: { ...offeredPay, rateCents: 1000 }, offers: [offer] },
      { onCreatePublicOfferLink }, { knownCleaners: [{ id: "worker", name: "Example Cleaner", phone: "+12025550110", preferredLanguage: "pt" }] });
    await user.click(screen.getByRole("button", { name: "Create public link" }));
    expect(screen.getByText(/31.67 per hour/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Create public link" }));
    await user.click(await screen.findByRole("button", { name: "Copy offer message" }));
    const copied = await navigator.clipboard.readText();
    expect(copied).toMatch(/\$31\.67 por hora\nVocê informa suas horas/);
    expect(screen.getByRole("link", { name: "Open in WhatsApp" }).href).toBe("https://wa.me/12025550110");
  });

  it("copies the fixed share plus the conditional first-spot cents and opens an empty WhatsApp chat", async () => {
    window.localStorage.setItem("cleanflow-language", "en");
    const user = userEvent.setup();
    const terms = { offeredCompensation: 33.33, offeredFirstSlotExtraCents: 1, fixedHousePay: { totalCents: 10000, teamSize: 3 } };
    const offer = { id: "fixed", cleanerId: "worker", cleanerName: "Example Cleaner", status: "PENDING", ...terms };
    const url = "https://example.test/offer/private-token";
    renderJobDetail("OFFERED", { schemaVersion: 2, assignedCleanerIds: [], requiredCleanerCount: 3,
      cleanerPayout: 100, clientPrice: 295, offers: [offer] },
      { onCreatePublicOfferLink: vi.fn().mockResolvedValue({ url, ...terms }) },
      { knownCleaners: [{ id: "worker", name: "Example Cleaner", phone: "+12025550110", preferredLanguage: "pt" }] });
    await user.click(screen.getByRole("button", { name: "Create public link" }));
    const snapshot = screen.getByLabelText("Offered compensation");
    expect(snapshot).toHaveValue(33.33);
    expect(snapshot).toHaveAttribute("readonly");
    expect(screen.getByText(/\+\$0.01 if you get the first spot/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Create public link" }));
    await user.click(await screen.findByRole("button", { name: "Copy offer message" }));
    const copied = await navigator.clipboard.readText();
    expect(copied).toMatch(/\$33\.33.*\$0\.01 se a primeira vaga for sua/);
    expect(copied).toContain("Estimativa com base no tamanho previsto da equipe");
    expect(copied).toContain(url);
    expect(copied).not.toMatch(/100\.00|295\.00/);
    expect(screen.getByRole("link", { name: "Open in WhatsApp" }).href).toBe("https://wa.me/12025550110");
  });

  it("shows the current fixed share on a manual link after the manager adds a spot", async () => {
    const user = userEvent.setup();
    const terms = { offeredCompensation: 100, fixedHousePay: { totalCents: 10000, teamSize: 1 } };
    const offer = { id: "worker", cleanerId: "worker", cleanerName: "Demo", status: "PENDING", ...terms };
    renderJobDetail("OFFERED", { schemaVersion: 2, requiredCleanerCount: 2, assignedCleanerIds: [], offers: [offer] });
    await user.click(screen.getByRole("button", { name: "Create public link" }));
    expect(screen.getByRole("spinbutton", { name: "Offered compensation" })).toHaveValue(50);
  });

  it("keeps real public-offer actions and response statuses without exposing simulation", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const onCreatePublicOfferLink = vi.fn().mockResolvedValue({
      url: "https://cleanflow.example/offer/test-token",
      offeredCompensation: 125,
    });
    renderJobDetail(
      "OFFERED",
      {
        schemaVersion: 1,
        propertyId: "property-1",
        scheduledDate: "2026-09-25",
        scheduledStart: "10:30",
        clientPrice: 400,
        cleanerPayout: 160,
        notes: "Private manager note",
        offers: [
          { id: "pending-offer", cleanerId: "cleaner-pending", cleanerName: "Ana", status: "PENDING" },
          { id: "interested-offer", cleanerId: "cleaner-interested", cleanerName: "Beatriz", status: "INTERESTED" },
          { id: "declined-offer", cleanerId: "cleaner-declined", cleanerName: "Carla", status: "DECLINED" },
        ],
      },
      { onCreatePublicOfferLink },
      { knownCleaners: [{ id: "cleaner-pending", name: "Ana", phone: "+1 (949) 555-1234" }] },
      {
        id: "property-1",
        address: "Private property address",
        accessInstructions: "Private entry information",
        keyCodeInfo: "Private key code",
      },
    );

    const pendingOffer = screen.getByText("Ana").closest("article");
    expect(pendingOffer).not.toBeNull();
    expect(pendingOffer).toHaveTextContent("Pending");
    fireEvent.click(within(pendingOffer).getByRole("button", { name: "Create public link" }));
    expect(screen.getByLabelText("Offered compensation")).toHaveValue(160);
    fireEvent.change(screen.getByLabelText("Offered compensation"), {
      target: { value: "125" },
    });
    fireEvent.click(within(pendingOffer).getByRole("button", { name: "Create public link" }));

    await waitFor(() => {
      expect(onCreatePublicOfferLink).toHaveBeenCalledWith(
        expect.objectContaining({ id: "pending-offer", status: "PENDING" }),
        125,
      );
    });
    expect(pendingOffer.querySelector(".offer-compensation-summary"))
      .toHaveTextContent("Offered compensation: $125.00");
    expect(screen.getByRole("link", { name: "Open public cleaner offer" })).toBeVisible();
    expect(within(screen.getByText("Beatriz", { selector: ".offer-status-item strong" }).closest("article")).getByText("Interested")).toBeVisible();
    expect(screen.getByText("Not available")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Simulate offer" })).not.toBeInTheDocument();
    const whatsappLink = within(pendingOffer).getByRole("link", { name: "Open in WhatsApp" });
    expect(whatsappLink).toHaveAttribute("target", "_blank");
    expect(whatsappLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(new URL(whatsappLink.href).pathname).toBe("/19495551234");
    fireEvent.click(screen.getByRole("button", { name: "Copy offer message" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copiedMessage = writeText.mock.calls[0][0];
    expect(copiedMessage).toContain("Offered compensation: $125.00");
    expect(copiedMessage).toContain("https://cleanflow.example/offer/test-token");
    expect(whatsappLink.href).toBe("https://wa.me/19495551234");
    expect(copiedMessage).not.toContain("$400.00");
    expect(copiedMessage).not.toContain("$160.00");
    expect(copiedMessage).not.toContain("$240.00");
    expect(copiedMessage).not.toContain("Beatriz");
    expect(copiedMessage).not.toContain("Private manager note");
    expect(copiedMessage).not.toContain("Private property address");
    expect(copiedMessage).not.toContain("Private entry information");
    expect(copiedMessage).not.toContain("Private key code");
    expect(screen.getByRole("button", { name: "Offer message copied" })).toBeVisible();
    expect(onCreatePublicOfferLink).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Create public link" }));
    expect(screen.getByLabelText("Offered compensation")).toHaveValue(125);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });

  it("keeps Copy available and explains when a cleaner phone cannot make a safe WhatsApp target", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const onCreatePublicOfferLink = vi.fn().mockResolvedValue({
      url: "https://cleanflow.example/offer/synthetic-no-phone",
      offeredCompensation: 125,
    });
    renderJobDetail("OFFERED", {
      offers: [{ id: "pending", cleanerId: "cleaner-a", cleanerName: "Ana", status: "PENDING" }],
    }, { onCreatePublicOfferLink }, {
      knownCleaners: [{ id: "cleaner-a", name: "Ana", phone: "9495551234" }],
    });

    const offer = screen.getByText("Ana").closest("article");
    fireEvent.click(within(offer).getByRole("button", { name: "Create public link" }));
    fireEvent.click(within(offer).getByRole("button", { name: "Create public link" }));
    await waitFor(() => expect(onCreatePublicOfferLink).toHaveBeenCalledOnce());

    expect(within(offer).queryByRole("link", { name: "Open in WhatsApp" })).not.toBeInTheDocument();
    expect(within(offer).getByText("Add a valid international WhatsApp phone number for this Cleaner.")).toBeVisible();
    fireEvent.click(within(offer).getByRole("button", { name: "Copy offer message" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0][0]).toContain("https://cleanflow.example/offer/synthetic-no-phone");
    expect(onCreatePublicOfferLink).toHaveBeenCalledOnce();

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });

  it("uses a v2 Job payout as an editable proposal and copies only the confirmed Offer amount", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const onCreatePublicOfferLink = vi.fn().mockResolvedValue({
      url: "https://cleanflow.example/offer/synthetic-v2",
      offeredCompensation: 125,
    });

    renderJobDetail(
      "OFFERED",
      {
        schemaVersion: 2,
        assignedCleanerIds: [],
        cleanerPayout: 600,
        clientPrice: 900,
        offers: [
          { id: "pending-v2", cleanerId: "cleaner-v2", cleanerName: "Ana", status: "PENDING" },
        ],
      },
      { onCreatePublicOfferLink },
      { knownCleaners: [{ id: "cleaner-v2", name: "Ana", phone: "+19495551234" }] },
    );

    const pendingOffer = screen.getByText("Ana").closest("article");
    fireEvent.click(within(pendingOffer).getByRole("button", { name: "Create public link" }));
    expect(screen.getByLabelText("Offered compensation")).toHaveValue(600);
    expect(onCreatePublicOfferLink).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Offered compensation"), {
      target: { value: "125" },
    });
    fireEvent.click(within(pendingOffer).getByRole("button", { name: "Create public link" }));

    await waitFor(() => {
      expect(onCreatePublicOfferLink).toHaveBeenCalledWith(
        expect.objectContaining({ id: "pending-v2" }),
        125,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy offer message" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain("Offered compensation: $125.00");
    expect(writeText.mock.calls[0][0]).not.toContain("$600.00");
    expect(writeText.mock.calls[0][0]).not.toContain("$900.00");
    const v2WhatsAppLink = screen.getByRole("link", { name: "Open in WhatsApp" });
    expect(v2WhatsAppLink.href).toBe("https://wa.me/19495551234");
    expect(screen.queryByText("Amount not set. The cleaner will see ‘Amount not set / To be agreed.’")).not.toBeInTheDocument();

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });

  it("does not replace an explicitly unset v2 Offer snapshot with the Job payout", () => {
    const onCreatePublicOfferLink = vi.fn();
    renderJobDetail("OFFERED", {
      schemaVersion: 2,
      cleanerPayout: 600,
      offers: [{
        id: "pending-v2",
        cleanerId: "cleaner-v2",
        cleanerName: "Ana",
        status: "PENDING",
        offeredCompensation: null,
      }],
    }, { onCreatePublicOfferLink });

    const pendingOffer = screen.getByText("Ana").closest("article");
    fireEvent.click(within(pendingOffer).getByRole("button", { name: "Create public link" }));

    expect(screen.getByLabelText("Offered compensation")).toHaveValue(null);
    expect(screen.getByLabelText("Offered compensation")).toHaveAttribute("readonly");
    expect(screen.getByRole("status")).toHaveTextContent("Amount not set");
    expect(onCreatePublicOfferLink).not.toHaveBeenCalled();
  });

  it("shows a secondary add-more action for an assignment-aware Job with offers", () => {
    const onOfferToCleaners = vi.fn();
    const onRefreshOffers = vi.fn();
    renderJobDetail(
      "ASSIGNED",
      {
        schemaVersion: 2,
        assignedCleanerIds: ["cleaner-2"],
        offers: [{ id: "offer-1", cleanerId: "cleaner-1", cleanerName: "Ana", status: "PENDING" }],
      },
      { onOfferToCleaners, onRefreshOffers },
    );

    fireEvent.click(screen.getByRole("button", { name: "Offer to more cleaners" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh offers" }));

    expect(onOfferToCleaners).toHaveBeenCalledTimes(1);
    expect(onRefreshOffers).toHaveBeenCalledTimes(1);
  });

  it("hides offer creation actions once a v2 Job is in progress", () => {
    renderJobDetail("IN_PROGRESS", { schemaVersion: 2, assignedCleanerIds: ["cleaner-1"] });

    expect(
      screen.queryByRole("button", { name: "Offer cleaning to cleaners" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Offer to more cleaners" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh offers" })).toBeVisible();
  });

  it("keeps Start cleaning and offers no-checklist completion for an assigned Job", () => {
    renderJobDetail("ASSIGNED");

    expect(screen.getByRole("button", { name: /start cleaning/i })).toBeVisible();
    expect(screen.getByRole("button", { name: "Complete job" })).toBeVisible();
  });

  it("confirms no-checklist completion for an in-progress Job", async () => {
    const onCompleteCleaning = vi.fn().mockResolvedValue({ operationalStatus: "COMPLETED" });
    renderJobDetail("IN_PROGRESS", {}, { onCompleteCleaning });

    fireEvent.click(screen.getByRole("button", { name: "Complete job" }));
    expect(screen.getByText("This job has no checklist. Mark it completed?")).toBeVisible();
    expect(onCompleteCleaning).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Complete job" }));
    await waitFor(() => expect(onCompleteCleaning).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: /start cleaning/i })).not.toBeInTheDocument();
  });

  it("never offers bypass completion while a Checklist Run exists or its status is unknown", () => {
    const { unmount } = renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["cleaner-a"] }, {}, {
      run: { id: "initial", status: "DRAFT" },
    });
    expect(screen.queryByRole("button", { name: "Complete job" })).not.toBeInTheDocument();
    expect(screen.getByText(/this job has a checklist in progress/i)).toBeVisible();
    unmount();
    renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["cleaner-a"] }, {}, {
      hasLoadError: true,
    });
    expect(screen.queryByRole("button", { name: "Complete job" })).not.toBeInTheDocument();
  });

  it("assigns a searched active Cleaner directly without selecting an Offer", async () => {
    const onAssignCleanerDirectly = vi.fn().mockResolvedValue({ operationalStatus: "ASSIGNED" });
    renderJobDetail("UNASSIGNED", { schemaVersion: 2, assignedCleanerIds: [] },
      { onAssignCleanerDirectly }, {
        availableCleaners: [
          { id: "cleaner-a", name: "Ana", active: true },
          { id: "cleaner-b", name: "Beatriz", active: true },
          { id: "cleaner-c", name: "Clara", active: false },
        ],
      });
    fireEvent.click(screen.getByRole("button", { name: "Assign cleaner" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search cleaners by name" }),
      { target: { value: "bea" } });
    expect(screen.getByRole("radio", { name: "Beatriz" })).toBeVisible();
    expect(screen.queryByRole("radio", { name: "Clara" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Beatriz" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignment" }));
    await waitFor(() => expect(onAssignCleanerDirectly).toHaveBeenCalledWith("cleaner-b"));
  });

  it("marks a manager-direct Assignment truthfully without claiming link acknowledgment", () => {
    renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["cleaner-a"] }, {}, {
      assignments: [{ id: "assignment-a", cleanerId: "cleaner-a", cleanerNameSnapshot: "Ana",
        source: "MANAGER_DIRECT", isActive: true, executionStatus: "ASSIGNED" }],
    });
    expect(screen.getByTestId("assignment-acknowledgment-assignment-a"))
      .toHaveTextContent("Assigned directly");
    // Everyone in this list is assigned: a second label saying so adds nothing.
    expect(document.querySelectorAll(".assignment-roster__item .status-badge")).toHaveLength(1);
    expect(screen.queryByText(/link response does not verify/i)).not.toBeInTheDocument();
  });

  it("adds a selected Cleaner's checklist link only after explicit preparation and uses the same message for Copy and WhatsApp", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const capability = { state: "NONE" };
    const url = "https://cleanflow.example/checklist?t=synthetic-token";
    const onPrepareChecklistReminder = vi.fn().mockImplementation(async (cleanerId) => {
      Object.assign(capability, { state: "ACTIVE", cleanerId, issuedAt: "2026-09-29T12:00:00Z" });
      return { url, capability: { ...capability }, checklistRefresh: "work-started" };
    });
    renderJobDetail("ASSIGNED", {
      schemaVersion: 2, propertyId: "property-a", assignedCleanerIds: ["cleaner-a"],
      scheduledDate: "2026-09-29",
    }, { onPrepareChecklistReminder }, {
      knownCleaners: [{ id: "cleaner-a", name: "Ana", phone: "+14155550123", preferredLanguage: "pt" }],
      assignments: [{ id: "assignment-a", cleanerId: "cleaner-a", cleanerNameSnapshot: "Ana",
        source: "MANAGER_DIRECT", isActive: true, executionStatus: "ASSIGNED" }],
      capability,
      run: { id: "initial", status: "DRAFT" },
    }, { id: "property-a", keyCodeInfo: "private-code" });

    fireEvent.click(screen.getByRole("button", { name: "Prepare message" }));
    expect(onPrepareChecklistReminder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Include checklist link" }));
    expect(screen.getByRole("button", { name: "Copy reminder" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: "Open in WhatsApp" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Prepare checklist link" }));
    await waitFor(() => expect(onPrepareChecklistReminder).toHaveBeenCalledWith("cleaner-a"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Copy reminder" })).toBeEnabled());
    expect(screen.getByText(/The cleaner already started, so the checklist on this job was kept/)).toBeVisible();
    const whatsappLink = screen.getByRole("link", { name: "Open in WhatsApp" });
    const message = screen.getByText(/Checklist da limpeza:/).textContent;
    expect(message).toContain(url);
    expect(message).not.toContain("private-code");
    expect(decodeURIComponent(whatsappLink.getAttribute("href"))).toContain(message);
    fireEvent.click(screen.getByRole("button", { name: "Copy reminder" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(message));
  });

  it("keeps handoff disabled after checklist preparation fails", async () => {
    const onPrepareChecklistReminder = vi.fn().mockRejectedValue(new Error("unavailable"));
    renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["cleaner-a"] },
      { onPrepareChecklistReminder }, {
        knownCleaners: [{ id: "cleaner-a", name: "Ana" }],
        assignments: [{ id: "assignment-a", cleanerId: "cleaner-a", isActive: true }],
      });
    fireEvent.click(screen.getByRole("button", { name: "Prepare message" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Include checklist link" }));
    fireEvent.click(screen.getByRole("button", { name: "Prepare checklist link" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Nothing was sent"));
    expect(screen.getByRole("button", { name: "Copy reminder" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: "Open in WhatsApp" })).not.toBeInTheDocument();
  });

  it("does not enable a reminder link without a confirmed capability issuance identity", async () => {
    const capability = { state: "NONE" };
    const onPrepareChecklistReminder = vi.fn().mockImplementation(async (cleanerId) => {
      Object.assign(capability, { state: "ACTIVE", cleanerId });
      return { url: "https://cleanflow.example/checklist?t=synthetic-token", capability: { ...capability } };
    });
    renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["cleaner-a"] },
      { onPrepareChecklistReminder }, {
        knownCleaners: [{ id: "cleaner-a", name: "Ana" }],
        assignments: [{ id: "assignment-a", cleanerId: "cleaner-a", isActive: true }],
        capability,
        run: { id: "initial", status: "DRAFT" },
      });
    fireEvent.click(screen.getByRole("button", { name: "Prepare message" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Include checklist link" }));
    fireEvent.click(screen.getByRole("button", { name: "Prepare checklist link" }));
    await waitFor(() => expect(onPrepareChecklistReminder).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Copy reminder" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: "Open in WhatsApp" })).not.toBeInTheDocument();
  });

  it("does not silently replace another assigned Cleaner's active checklist link", () => {
    const onPrepareChecklistReminder = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderJobDetail("ASSIGNED", { schemaVersion: 2, assignedCleanerIds: ["cleaner-a", "cleaner-b"] },
      { onPrepareChecklistReminder }, {
        knownCleaners: [{ id: "cleaner-a", name: "Ana" }, { id: "cleaner-b", name: "Beatriz" }],
        assignments: [
          { id: "assignment-a", cleanerId: "cleaner-a", isActive: true },
          { id: "assignment-b", cleanerId: "cleaner-b", isActive: true },
        ],
        capability: { state: "ACTIVE", cleanerId: "cleaner-a", issuedAt: "2026-09-29T12:00:00Z" },
      });
    fireEvent.click(within(screen.getByText("Beatriz").closest("article"))
      .getByRole("button", { name: "Prepare message" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Include checklist link" }));
    fireEvent.click(screen.getByRole("button", { name: "Prepare checklist link" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onPrepareChecklistReminder).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Copy reminder" })).toBeDisabled();
    confirm.mockRestore();
  });

  it("shows no lifecycle mutation actions for a completed Job and handles optional data", () => {
    renderJobDetail("COMPLETED");

    expect(screen.queryByRole("button", { name: /start cleaning/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Complete job" })).not.toBeInTheDocument();
    expect(screen.getByText("No offers created yet.")).toBeVisible();
    expect(screen.getByText("No issues reported.")).toBeVisible();
    expect(screen.queryByText("common.notProvided")).not.toBeInTheDocument();
  });

  it("shows the manager-only guest name only when the Job has one", () => {
    const { rerender } = renderJobDetail("UNASSIGNED", {
      guestName: "Taylor Morgan",
      scheduledStart: "10:00",
    });

    expect(screen.getByText("Guest name (optional)")).toBeVisible();
    expect(screen.getByText("Taylor Morgan")).toBeVisible();
    expect(screen.getByText("Scheduled time")).toBeVisible();
    expect(screen.getAllByText(/^10:00\sAM$/).some((node) => node.closest(".job-detail__context"))).toBe(true);

    rerender(
      <TranslationProvider>
        <JobDetail
          job={{
            id: "job-1",
            propertyName: "Pacific Beach Condo",
            operationalStatus: "UNASSIGNED",
          }}
          knownCleaners={[]}
          offers={[]}
          isLoadingOffers={false}
          hasOffersError={false}
          assignments={[]}
          isLoadingAssignments={false}
          hasAssignmentsError={false}
          issues={[]}
          isLoadingIssues={false}
          hasIssuesError={false}
          onBack={vi.fn()}
          onOfferToCleaners={vi.fn()}
          onRefreshOffers={vi.fn()}
          onRefreshIssues={vi.fn()}
          onCreatePublicOfferLink={vi.fn()}
          onAssignCleaner={vi.fn()}
          onRemoveAssignment={vi.fn()}
          onReplaceAssignment={vi.fn()}
          onStartCleaning={vi.fn()}
          onCompleteCleaning={vi.fn()}
          onSimulateAssignedCleaner={vi.fn()}
          onResolveIssue={vi.fn()}
        />
      </TranslationProvider>,
    );

    expect(screen.queryByText("Guest name (optional)")).not.toBeInTheDocument();
    expect(screen.queryByText("Taylor Morgan")).not.toBeInTheDocument();
    expect(screen.queryByText("Scheduled time")).not.toBeInTheDocument();
  });

  it("shows a v2 team roster and adds another interested cleaner only through an explicit extra spot", async () => {
    const onAssignCleaner = vi.fn();
    renderExpanded(
      <TranslationProvider>
        <JobDetail
          job={{
            id: "team-job",
            propertyName: "Team Property",
            operationalStatus: "ASSIGNED",
            schemaVersion: 2,
            assignedCleanerIds: ["cleaner-a"],
          }}
          knownCleaners={[
            { id: "cleaner-a", name: "Ana" },
            { id: "cleaner-b", name: "Beatriz" },
          ]}
          offers={[
            { id: "offer-a", cleanerId: "cleaner-a", cleanerName: "Ana", status: "INTERESTED" },
            { id: "offer-b", cleanerId: "cleaner-b", cleanerName: "Beatriz", status: "INTERESTED" },
          ]}
          assignments={[{ id: "assignment-a", cleanerId: "cleaner-a", cleanerNameSnapshot: "Ana", sourceOfferId: "offer-a", isActive: true, executionStatus: "ASSIGNED" }]}
          isLoadingOffers={false}
          hasOffersError={false}
          isLoadingAssignments={false}
          hasAssignmentsError={false}
          issues={[]}
          isLoadingIssues={false}
          hasIssuesError={false}
          onBack={vi.fn()}
          onOfferToCleaners={vi.fn()}
          onRefreshOffers={vi.fn()}
          onRefreshIssues={vi.fn()}
          onCreatePublicOfferLink={vi.fn()}
          onAssignCleaner={onAssignCleaner}
          onRemoveAssignment={vi.fn()}
          onReplaceAssignment={vi.fn()}
          onStartCleaning={vi.fn()}
          onCompleteCleaning={vi.fn()}
          onSimulateAssignedCleaner={vi.fn()}
          onResolveIssue={vi.fn()}
        />
      </TranslationProvider>,
    );

    expect(screen.getByText("Assigned cleaners")).toBeVisible();
    expect(screen.getByText("1 cleaner assigned")).toBeVisible();
    expect(screen.queryByText("Cleaners needed")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit cleaners needed" })).not.toBeInTheDocument();
    expect(screen.queryByText("Team is currently full.")).not.toBeInTheDocument();
    expect(screen.getByTestId("assignment-acknowledgment-assignment-a")).toHaveTextContent("Awaiting confirmation");
    expect(screen.getByText("A link response does not verify who is holding or using the link.")).toBeVisible();
    expect(screen.queryByText("Assigned cleaner")).not.toBeInTheDocument();
    // FB08: one spot (the default) is filled, so the other answer is not an open decision.
    expect(screen.getByTestId("offer-spots")).toHaveTextContent("1 of 1 cleaners confirmed — job filled");
    expect(screen.queryByRole("button", { name: "Confirm" })).not.toBeInTheDocument();
    expect(screen.getByText("Spot filled")).toBeVisible();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole("button", { name: "Add as another cleaner" }));
    expect(confirm).toHaveBeenCalledWith("Add another spot? This job will need 2 cleaners.");
    await waitFor(() => expect(onAssignCleaner).toHaveBeenCalledWith(expect.objectContaining({ id: "offer-b" }), { addSpot: true }));
    confirm.mockRestore();
  });

  it("shows a cleaner acknowledgment as confirmed only on its matching Assignment", () => {
    renderJobDetail("ASSIGNED", {
      schemaVersion: 2,
      assignedCleanerIds: ["cleaner-a"],
      offers: [{ id: "offer-a", cleanerId: "cleaner-a", status: "INTERESTED" }],
    }, {}, {
      assignments: [{
        id: "assignment-a",
        cleanerId: "cleaner-a",
        cleanerNameSnapshot: "Ana",
        sourceOfferId: "offer-a",
        cleanerAcknowledgedOfferId: "offer-a",
        cleanerAcknowledgedAt: { seconds: 10 },
        isActive: true,
        executionStatus: "ASSIGNED",
      }],
    });

    expect(screen.getByTestId("assignment-acknowledgment-assignment-a")).toHaveTextContent("Confirmed through link");
  });

  it("creates a recipient-specific reminder for an assigned cleaner in a team Job", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    renderExpanded(
      <TranslationProvider>
        <JobDetail
          job={{
            id: "team-job",
            propertyName: "Team Property",
            scheduledDate: "2026-09-08",
            operationalStatus: "ASSIGNED",
            schemaVersion: 2,
            assignedCleanerIds: ["cleaner-a", "cleaner-b"],
          }}
          knownCleaners={[
            { id: "cleaner-a", name: "Ana" },
            { id: "cleaner-b", name: "Beatriz" },
          ]}
          offers={[]}
          isLoadingOffers={false}
          hasOffersError={false}
          assignments={[
            { id: "assignment-a", cleanerId: "cleaner-a", cleanerNameSnapshot: "Ana", isActive: true, executionStatus: "ASSIGNED" },
            { id: "assignment-b", cleanerId: "cleaner-b", cleanerNameSnapshot: "Beatriz", isActive: true, executionStatus: "ASSIGNED" },
          ]}
          isLoadingAssignments={false}
          hasAssignmentsError={false}
          issues={[]}
          isLoadingIssues={false}
          hasIssuesError={false}
          onBack={vi.fn()}
          onOfferToCleaners={vi.fn()}
          onRefreshOffers={vi.fn()}
          onRefreshIssues={vi.fn()}
          onCreatePublicOfferLink={vi.fn()}
          onAssignCleaner={vi.fn()}
          onRemoveAssignment={vi.fn()}
          onReplaceAssignment={vi.fn()}
          onStartCleaning={vi.fn()}
          onCompleteCleaning={vi.fn()}
          onSimulateAssignedCleaner={vi.fn()}
          onResolveIssue={vi.fn()}
        />
      </TranslationProvider>,
    );

    fireEvent.click(within(screen.getByText("Ana").closest("article")).getByRole("button", { name: "Prepare message" }));
    expect(writeText).not.toHaveBeenCalled();
    const reminderPreview = screen.getByRole("region", { name: "Review reminder for Ana" });
    expect(reminderPreview).toBeVisible();
    expect(within(reminderPreview).queryByRole("link", { name: "Open in WhatsApp" })).not.toBeInTheDocument();
    expect(within(reminderPreview).getByText("Add a valid international WhatsApp phone number for this Cleaner.")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Review reminder for Beatriz" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy reminder" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Hi Ana! 😊"));
    });
    expect(writeText).toHaveBeenCalledWith(expect.not.stringContaining("Beatriz"));

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });
});
