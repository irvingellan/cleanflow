import { useCallback, useEffect, useRef, useState } from "react";
import { content } from "../../app/content.js";
import { AppShell } from "../../components/shell/AppShell.jsx";
import { useBackGesture } from "../../components/shell/screenNavigation.js";
import { useMediaQuery } from "../../components/shell/useMediaQuery.js";
import { NotificationInboxBadge, useNotificationInbox } from "../notifications/NotificationInbox.jsx";
import { inboxMessage } from "../notifications/notificationInboxMessages.js";
import { notificationInboxEnabled } from "../notifications/notificationInboxMode.js";
import { getJobById } from "../jobs/jobService.js";
import { useOneSignalIdentity } from "../notifications/useOneSignalIdentity.js";
import { PwaUpdatePrompt } from "../pwa/PwaUpdatePrompt.jsx";
import { usePayoutsController } from "../payouts/usePayoutsController.js";
import { startManagerFunctionWarmup } from "../../services/firebase/managerFunctionWarmup.js";
import { useCleanersController } from "../cleaners/useCleanersController.js";
import { useClientsController } from "../clients/useClientsController.js";
import { previousServiceWeek } from "../weekly-close/weeklyCloseModel.js";
import { useDashboardController } from "../dashboard/useDashboardController.js";
import { useDevCenterController } from "../dev-center/useDevCenterController.js";
import { canShowEnvironmentNavigation } from "../../environment.js";
import {
  createJobListFilters,
  dashboardJobListFilters,
} from "../jobs/jobListFilters.js";
import { useJobDetailController } from "../jobs/useJobDetailController.js";
import { useJobsWorklist } from "../jobs/useJobsWorklist.js";
import { useTranslation } from "../../i18n/translations.js";
import { useManagerPageLoadTelemetry } from "../telemetry/useManagerPageLoadTelemetry.js";
import { usePropertiesController } from "../properties/usePropertiesController.js";
import { useRecordServices } from "../jobs/useRecordServices.js";
import { ManagerAccountPanel } from "./ManagerAccountPanel.jsx";
import { screenLevel, useManagerNavigation } from "./useManagerNavigation.js";
import { PropertyViews } from "./views/PropertyViews.jsx";
import { CleanerViews } from "./views/CleanerViews.jsx";
import { PayoutViews } from "./views/PayoutViews.jsx";
import { ClientViews } from "./views/ClientViews.jsx";
import { HomeViews } from "./views/HomeViews.jsx";
import { InstallInviteCard, InstallSheet, useInstallInvite } from "../install/InstallInvite.jsx";
import { installText } from "../install/installCopy.js";
import { detectPlatform } from "../install/installEnvironment.js";
import { DeveloperViews } from "./views/DeveloperViews.jsx";
import { JobViews } from "./views/JobViews.jsx";

export function ManagerApplication({ authUser, hasSignOutError, isSigningOut, onSignOut }) {
  const { language, translate } = useTranslation();
  const [installSheetOpen, setInstallSheetOpen] = useState(false);
  const closeInstallSheet = useCallback(() => setInstallSheetOpen(false), []);
  const isWideWorkspace = useMediaQuery("(min-width: 1280px)");
  useOneSignalIdentity(authUser?.uid);
  useEffect(() => startManagerFunctionWarmup(), []);
  const inbox = useNotificationInbox({ role: "MANAGER", sessionKey: authUser.uid });
  const {
    activeSection,
    setActiveSection,
    view,
    setView,
    homeNoticeRequest,
    currentView,
    isStillOpen,
    jobDetailOrigin,
    setJobDetailOrigin,
    jobDetailInitialFocus,
    setJobDetailInitialFocus,
    jobsScrollRestore,
    setJobsScrollRestore,
    propertyDetailOrigin,
    setPropertyDetailOrigin,
    newJobOrigin,
    setNewJobOrigin,
    showPropertyClientLink,
    showEditProperty,
    showEditClient,
  } = useManagerNavigation();
  const [showExcludedRecords, setShowExcludedRecords] = useState(false);
  // Where the Inbox was (scroll and filter) when a notice was opened, plus a one-time notice.
  const [inboxReturn, setInboxReturn] = useState(null);
  // Set while a checklist was opened straight from a notice: { jobId, origin }.
  const [checklistReview, setChecklistReview] = useState(null);
  const inboxPosition = useRef(null);
  const [weeklyCloseSelection, setWeeklyCloseSelection] = useState(null);
  // The statement on screen: `{ clientId, clientName, period, origin }` and what was typed in it.
  const [clientStatement, setClientStatement] = useState(null);
  const devCenterController = useDevCenterController({ view });
  const canManageExcludedRecords = devCenterController.access.authorized;
  const includeArchived = canManageExcludedRecords && showExcludedRecords;
  const canPreviewLifecycle = import.meta.env.MODE === "sandbox"
    && canShowEnvironmentNavigation(authUser, "sandbox");
  const showServicesPane = isWideWorkspace && jobDetailOrigin === "jobs" && Boolean(jobsScrollRestore);

  const jobWorklist = useJobsWorklist({
    view,
    detailPaneActive: showServicesPane,
    preserveLoadedJobs: Boolean(jobsScrollRestore),
    includeArchived,
  });
  const jobDetail = useJobDetailController({
    view,
    onJobUpdated: jobWorklist.replaceJob,
    actorUid: authUser?.uid,
  });
  const cleanersController = useCleanersController({ view, actorUid: authUser?.uid, includeArchived });
  const clientsController = useClientsController({ view, actorUid: authUser?.uid, includeArchived });
  const payoutsController = usePayoutsController({ view });
  const propertiesController = usePropertiesController({ actorUid: authUser?.uid, includeArchived });
  const recordServices = useRecordServices(view === "property-list" || view === "client-list");
  const dashboardController = useDashboardController({ view });
  const {
    dashboardData,
    isLoading: isLoadingDashboard,
    hasError: hasDashboardError,
    refresh: refreshDashboard,
  } = dashboardController;
  const {
    jobs,
    isLoading: isLoadingJobs,
    isRefreshing: isRefreshingJobs,
    hasError: hasJobError,
    refresh: refreshJobs,
    retry: retryJobs,
    filters: jobListFilters,
    cleaners: jobFilterCleaners,
    hasMore: hasMoreJobs,
    isLoadingMore: isLoadingMoreJobs,
    setFilters: setJobListFilters,
    resetPagination: resetJobPagination,
    loadMore: loadMoreJobs,
    removeJob: removeJobFromWorklist,
  } = jobWorklist;
  const {
    job: selectedJob,
    detail: {
      offers: jobOffers,
      isLoadingOffers,
      hasOffersError,
      assignments: jobAssignments,
      isLoadingAssignments,
      hasAssignmentsError,
      issues: jobIssues,
      isLoadingIssues,
      hasIssuesError,
      refreshOffers: refreshJobOffers,
      refreshIssues: refreshJobIssues,
      checklistRun,
      isLoadingChecklistRun,
      isRefreshingChecklistRun,
      hasChecklistRunError,
      isCreatingChecklistRun,
      hasCreateChecklistRunError,
      refreshChecklistRun,
      refreshWorkedTime,
      retryTeam,
      checklistCapability,
      isLoadingChecklistCapability,
      hasChecklistCapabilityError,
      isIssuingChecklistCapability,
      hasIssueChecklistCapabilityError,
      isRevokingChecklistCapability,
      hasRevokeChecklistCapabilityError,
      refreshChecklistCapability,
    },
    offerFlow: {
      offersCreatedCount,
      availableCleaners: cleaners,
      isLoadingCleaners,
      hasCleanerError,
      clearOffersCreatedCount,
      recordOffersCreated,
      createCleanerOfferLink,
      revokeCleanerOffer,
      decideCleanerOffer,
      reopenCleanerOffer,
    },
    actions: {
      setCleanerSpots,
      markReminderSent,
      assignCleaner,
      assignCleanerDirectly,
      removeCleanerAssignment,
      replaceCleanerAssignment,
      startCleaning,
      completeCleaning,
      approveChecklistRun,
      submitChecklistRunForReview,
      abandonChecklistRunAndCompleteJob,
      saveJobPrices,
      saveJobPriceCorrection,
      saveJobDetails,
      saveJobSchedule,
      offerManualReplacement,
      resolveJobIssue,
      saveDataProvenance: saveJobDataProvenance,
      archive: archiveJobRecord,
      restore: restoreJobRecord,
      createChecklistRun: createJobChecklistRun,
      issueChecklistCapability: issueJobChecklistCapability,
      prepareChecklistReminder,
      revokeChecklistCapability: revokeJobChecklistCapability,
    },
    openJob: openJobDetail,
    closeJob: closeJobDetail,
    prepareJobDetailRefresh,
  } = jobDetail;
  const {
    directory: {
      cleaners: directoryCleaners,
      isLoading: isLoadingDirectoryCleaners,
      isRefreshing: isRefreshingDirectoryCleaners,
      hasError: hasDirectoryCleanersError,
      retry: retryCleaners,
    },
    profile: {
      selectedCleaner,
      savedCleaner,
      clearCleaner,
      openCleaner: selectCleaner,
      clearSavedCleaner,
      saveCleaner,
      saveDataProvenance: saveCleanerDataProvenance,
      archive: archiveCleanerRecord,
      restore: restoreCleanerRecord,
    },
  } = cleanersController;
  const {
    directory: {
      clients,
      isLoading: isLoadingClients,
      isRefreshing: isRefreshingClients,
      hasError: hasClientsError,
      retry: retryClients,
    },
    detail: {
      selectedClient,
      properties: clientProperties,
      isLoadingProperties: isLoadingClientProperties,
      hasPropertiesError: hasClientPropertiesError,
      jobHistory: clientJobHistory,
      hasJobHistoryError: hasClientJobHistoryError,
      clearClient,
      openClient: selectClient,
    },
    saveClient,
    saveClientEdit,
    saveDataProvenance: saveClientDataProvenance,
    archive: archiveClientRecord,
    restore: restoreClientRecord,
  } = clientsController;
  const {
    directory: {
      payoutGroups,
      pendingHoursJobs, missingAgreementJobs,
      recentPayouts,
      isLoading: isLoadingPayouts,
      isRefreshing: isRefreshingPayouts,
      hasLoaded: hasLoadedPayouts,
      hasError: hasPayoutsError,
      refresh: refreshPayouts,
    },
    review: {
      selectedGroup: selectedPayoutGroup,
      paidSummary: paidPayoutSummary,
      resetPayoutView,
      openReview,
      recordPayout,
      recordPayoutComplete,
    },
    proof: {
      attachProof,
      getProofUrl,
    },
  } = payoutsController;
  const {
    directory: {
      properties,
      isLoading: isLoadingProperties,
      isRefreshing: isRefreshingProperties,
      hasError: hasPropertyError,
      retry: retryProperties,
    },
    selection: {
      selectedProperty,
      clearProperty,
      openProperty: selectProperty,
    },
    saveProperty,
    savePropertyEdit,
    linkClient,
    saveDataProvenance: savePropertyDataProvenance,
    saveChecklistSettings: savePropertyChecklistSettings,
    saveCleanerAccess: savePropertyCleanerAccess,
    archive: archivePropertyRecord,
    restore: restorePropertyRecord,
  } = propertiesController;

  useManagerPageLoadTelemetry({
    user: authUser,
    view,
    pageStates: {
      dashboard: { isLoading: isLoadingDashboard, hasError: hasDashboardError },
      jobs: { isLoading: isLoadingJobs || isRefreshingJobs, hasError: hasJobError },
      properties: { isLoading: isLoadingProperties || isRefreshingProperties, hasError: hasPropertyError },
      clients: { isLoading: isLoadingClients || isRefreshingClients, hasError: hasClientsError },
      cleaners: { isLoading: isLoadingDirectoryCleaners || isRefreshingDirectoryCleaners, hasError: hasDirectoryCleanersError },
      payouts: { isLoading: isLoadingPayouts || isRefreshingPayouts, hasError: hasPayoutsError },
    },
  });

  useEffect(() => {
    if (!checklistReview) return;
    if (view !== "checklist-run" || selectedJob?.id !== checklistReview.jobId) {
      setChecklistReview(null);
      return;
    }
    // Opening a service starts the checklist load at once. No checklist: show the service instead.
    if (!checklistRun && !isLoadingChecklistRun) {
      setChecklistReview(null);
      setView("job-detail");
    }
  }, [checklistReview, view, selectedJob?.id, checklistRun, isLoadingChecklistRun]);

  // Names that Home and the services already brought: a service shows its cleaner before its own reads end.
  const loadedCleanerNames = {
    ...dashboardData?.cleanerNamesById,
    ...Object.fromEntries(jobFilterCleaners.map(({ id, name }) => [id, name])),
  };

  function showProperties() {
    setActiveSection("properties");
    setPropertyDetailOrigin("properties");
    clearProperty();
    clearClient();
    closeJobDetail();
    clearOffersCreatedCount();
    setView("property-list");
  }

  function showNewProperty() {
    setPropertyDetailOrigin("properties");
    clearProperty();
    clearClient();
    setView("property-create");
  }

  function showDashboard() {
    setActiveSection("dashboard");
    clearProperty();
    closeJobDetail();
    setView("dashboard");
  }

  function showDevCenter() {
    if (!devCenterController.access.authorized) {
      return;
    }

    setActiveSection("dev-center");
    clearProperty();
    closeJobDetail();
    setView("dev-center");
  }

  function showJobList(filters = createJobListFilters()) {
    setJobsScrollRestore(null);
    setActiveSection("jobs");
    clearProperty();
    closeJobDetail();
    clearOffersCreatedCount();
    resetJobPagination();
    setJobListFilters(createJobListFilters(filters));
    setView("job-list");
  }

  function showJobs() {
    showJobList();
  }

  function showNewJob() {
    // Pressed again on the form it opened, it keeps the place that form returns to.
    if (view !== "create-cleaning" || selectedProperty) {
      setNewJobOrigin(screenLevel(view) === 0 && view !== "job-list" ? { view, section: activeSection } : null);
    }
    setActiveSection("jobs");
    clearProperty();
    setView("create-cleaning");
  }

  // The form, the schedule pasted from it and the service it creates all lead back to where it was opened.
  function leaveNewJob() {
    if (!newJobOrigin) {
      returnToJobs();
      return;
    }
    setActiveSection(newJobOrigin.section);
    closeJobDetail();
    setView(newJobOrigin.view);
  }

  function openCreatedJob(job) {
    // Saving can end after the manager left the form.
    if (currentView.current !== "create-cleaning") return;
    if (selectedProperty) {
      openPropertyJob(job);
      return;
    }
    openJob(job);
    if (newJobOrigin) setJobDetailOrigin("new-job");
  }

  function showPasteSchedule() {
    if (view === "job-list") setNewJobOrigin(null);
    setActiveSection("jobs");
    clearProperty();
    closeJobDetail();
    setView("paste-schedule");
  }

  function showJobsWithFilter(filter) {
    showJobList(dashboardJobListFilters(filter));
  }

  function showJobsForClient(client) {
    showJobList(createJobListFilters({
      clientId: client.id,
      clientName: client.name || "",
    }));
  }

  function showJobsForProperty(property) {
    showJobList(createJobListFilters({ propertyId: property.id }));
  }

  function returnToJobs() {
    setActiveSection("jobs");
    clearProperty();
    closeJobDetail();
    clearOffersCreatedCount();
    setView("job-list");
  }

  function showCleaners() {
    setActiveSection("cleaners");
    clearProperty();
    closeJobDetail();
    clearCleaner();
    setView("cleaner-list");
  }

  function showPayouts() {
    setActiveSection("payouts");
    clearProperty();
    closeJobDetail();
    clearCleaner();
    resetPayoutView();
    setView("payout-list");
  }

  function openPayoutReview(group) {
    setActiveSection("payouts");
    openReview(group);
    setView("payout-review");
  }

  function showWeeklyClose() {
    setWeeklyCloseSelection(null);
    showPayouts();
    setView("weekly-close-preview");
  }

  /** Home earnings: open the Weekly close on the same dates the card summed. */
  function showWeeklyCloseFor(period) {
    showWeeklyClose();
    setWeeklyCloseSelection({ period });
  }

  function openWeeklyCloseJob(job, selection) {
    setWeeklyCloseSelection(selection);
    setJobDetailInitialFocus(null);
    setActiveSection("payouts");
    setJobDetailOrigin("weekly-close");
    openJobDetail(job);
    setView("job-detail");
  }

  function openWeeklyCloseStatement(statement, selection) {
    setWeeklyCloseSelection(selection);
    setClientStatement({ ...statement, origin: "weekly-close" });
    setView("client-statement");
  }

  function openClientStatement() {
    setClientStatement({ clientId: selectedClient.id, clientName: selectedClient.name, period: previousServiceWeek(), origin: "client" });
    setView("client-statement");
  }

  function leaveClientStatement() {
    if (clientStatement.origin === "client") returnToClientDetail();
    else setView("weekly-close-preview");
  }

  function openStatementJob(job, choices) {
    setClientStatement((statement) => ({ ...statement, ...choices }));
    setJobDetailInitialFocus(null);
    setJobDetailOrigin("client-statement");
    openJobDetail(job);
    setView("job-detail");
  }

  function returnToClientStatement() {
    closeJobDetail();
    setView("client-statement");
  }

  function openPayoutJob(job) {
    setJobDetailInitialFocus(null);
    setActiveSection("payouts");
    setJobDetailOrigin("payouts");
    openJobDetail(job);
    setView("job-detail");
  }

  function returnToWeeklyClose() {
    closeJobDetail();
    setView("weekly-close-preview");
  }

  function showRecordedPayout(payout) {
    const isBackOnList = currentView.current === "payout-list";
    if (!isStillOpen() && !isBackOnList) return;
    recordPayoutComplete(payout);
    if (isBackOnList) refreshPayouts(); // It was read before the payment was recorded.
    else setView("payout-list");
  }

  function showClients() {
    setActiveSection("clients");
    clearProperty();
    clearClient();
    closeJobDetail();
    clearCleaner();
    setView("client-list");
  }

  function openCleaner(cleaner) {
    setActiveSection("cleaners");
    selectCleaner(cleaner);
    setView("cleaner-detail");
  }

  function showCleanerDetail() {
    clearSavedCleaner();
    setView("cleaner-detail");
  }

  function showEditCleaner() {
    clearSavedCleaner();
    setView("cleaner-edit");
  }

  function showNewCleaner() {
    clearCleaner();
    setView("cleaner-create");
  }

  function showNewClient() {
    clearClient();
    setView("client-create");
  }

  /** A new company's Home opens the form of the step it still has to do. */
  function openFirstStep(step) {
    if (step === "job") {
      showNewJob();
      return;
    }
    const [section, showForm] = {
      client: ["clients", showNewClient],
      property: ["properties", showNewProperty],
      cleaner: ["cleaners", showNewCleaner],
    }[step];
    setActiveSection(section);
    showForm();
  }

  function openClient(client) {
    setActiveSection("clients");
    clearProperty();
    selectClient(client);
    setView("client-detail");
  }

  function openProperty(property) {
    setActiveSection("properties");
    setPropertyDetailOrigin("properties");
    clearClient();
    selectProperty(property);
    setView("property-detail");
  }

  function openClientProperty(property) {
    setActiveSection("clients");
    setPropertyDetailOrigin("client");
    selectProperty(property);
    setView("property-detail");
  }

  function openClientJob(job) {
    setJobDetailInitialFocus(null);
    setActiveSection("clients");
    setJobDetailOrigin("client");
    openJobDetail(job);
    setView("job-detail");
  }

  function openCleanerJob(job) {
    setJobDetailInitialFocus(null);
    setActiveSection("cleaners");
    setJobDetailOrigin("cleaner");
    openJobDetail(job);
    setView("job-detail");
  }

  function returnToCleanerDetail() {
    closeJobDetail();
    setView("cleaner-detail");
  }

  function showCleanerAgenda() {
    setActiveSection("cleaners");
    clearProperty();
    closeJobDetail();
    setView("cleaner-agenda");
  }

  function showCleanerAlerts() {
    setActiveSection("cleaners");
    clearProperty();
    closeJobDetail();
    setView("cleaner-alerts");
  }

  function openCleanerAgendaJob(job) {
    setJobDetailInitialFocus(null);
    setActiveSection("cleaners");
    setJobDetailOrigin("cleaner-agenda");
    openJobDetail(job);
    setView("job-detail");
  }

  function returnToCleanerAgenda() {
    closeJobDetail();
    setView("cleaner-agenda");
  }

  function returnToClientDetail() {
    clearProperty();
    setView("client-detail");
  }

  function showNewPropertyForClient() {
    setPropertyDetailOrigin("client");
    clearProperty();
    setView("property-create");
  }

  function openJob(job, jobsOrigin) {
    setJobDetailInitialFocus(null);
    if (view === "job-list") {
      setJobsScrollRestore(
        jobsOrigin || {
          anchorJobId: job.id,
          anchorViewportOffset: 0,
        },
      );
    }
    setActiveSection("jobs");
    setJobDetailOrigin("jobs");
    openJobDetail(job);
    setView("job-detail");
  }

  function openPastedJob(job) {
    setJobDetailInitialFocus(null);
    setJobDetailOrigin("paste-schedule");
    openJobDetail(job);
    setView("job-detail");
  }

  // Another service of the same house: "Back" keeps leading to the original place.
  function openRelatedJob(job) {
    setJobDetailInitialFocus(null);
    openJobDetail(job);
    setView("job-detail");
  }

  function openPropertyJob(job) {
    setJobDetailInitialFocus(null);
    setActiveSection("properties");
    setJobDetailOrigin("property");
    openJobDetail(job);
    setView("job-detail");
  }

  function returnToPropertyDetail() {
    closeJobDetail();
    setView("property-detail");
  }

  function returnToInbox(notice = null) {
    setInboxReturn((current) => (current || notice ? { ...current, notice } : null));
    setChecklistReview(null);
    setActiveSection("dashboard");
    clearProperty();
    closeJobDetail();
    setView("notification-inbox");
  }

  // A checklist opened straight from a notice goes back to where the manager was.
  function leaveChecklistReview(approved = false) {
    if (approved && checklistReview?.noticeId) inbox.settleReview(checklistReview.noticeId);
    if (checklistReview?.origin === "inbox") returnToInbox(approved ? "inbox.checklistApproved" : null);
    else showDashboard();
  }

  async function openInboxTarget(destination, presentation, canNavigate = () => true) {
    if (!canNavigate()) return false;
    if (destination?.kind === "DASHBOARD") {
      showDashboard();
      return true;
    }
    if (destination?.kind === "JOB" && typeof destination.jobId === "string") {
      try {
        const job = await getJobById(destination.jobId, { serverOnly: true });
        if (!canNavigate()) return false;
        const fromInbox = currentView.current === "notification-inbox";
        openDashboardJob(job, presentation?.initialFocus);
        if (fromInbox) {
          setInboxReturn(inboxPosition.current);
          setJobDetailOrigin("inbox");
        }
        if (presentation?.initialFocus === "checklist") {
          // The review screen opens at once; it falls back to the service if there is no checklist.
          setChecklistReview({ jobId: job.id, origin: fromInbox ? "inbox" : "dashboard", noticeId: presentation.noticeId });
          setView("checklist-run");
        }
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  async function openInboxItemFromHome(item) {
    const request = ++homeNoticeRequest.current;
    const canNavigate = () => homeNoticeRequest.current === request && currentView.current === "dashboard";
    try {
      const result = await inbox.open(item.id);
      if (!canNavigate()) return;
      if (result?.state === "opened") {
        const opened = await openInboxTarget(result.destination, {
          CLEANER_INTERESTED: { initialFocus: "interest" },
          CHECKLIST_READY_FOR_REVIEW: { initialFocus: "checklist", noticeId: item.id },
        }[item.type], canNavigate);
        if (opened !== false) return;
      }
    } catch {
      // Fall through to the Inbox, which explains unavailable items.
    }
    if (canNavigate()) setView("notification-inbox");
  }

  function openDashboardJob(job, initialFocus = null) {
    setJobDetailInitialFocus(initialFocus === "interest" ? "interest" : null);
    setActiveSection("dashboard");
    setJobDetailOrigin("dashboard");
    openJobDetail(job);
    setView("job-detail");
  }

  function showOfferCleaners() {
    clearOffersCreatedCount();
    setView("offer-cleaners");
  }

  function openAssignedCleanerJob() {
    clearOffersCreatedCount();
    setView("cleaner-job");
  }

  function returnToJobDetail() {
    prepareJobDetailRefresh();
    setView("job-detail");
  }

  function showSentOffers(count, updatedJob) {
    if (recordOffersCreated(count, updatedJob)) returnToJobDetail();
  }

  async function createAndOpenChecklistRun() {
    const checklistRun = await createJobChecklistRun();
    if (checklistRun) {
      clearOffersCreatedCount();
      setView("checklist-run");
    }
  }

  function openChecklistRun() {
    clearOffersCreatedCount();
    setView("checklist-run");
  }

  const shellWidth = view === "dashboard" ? "dashboard"
    : view === "job-detail" && jobDetailOrigin === "jobs" ? "workspace"
      : ["job-list", "property-list", "cleaner-list", "client-list", "payout-list", "notification-inbox", "dev-center",
        "load-time-diagnostics", "weekly-close-preview", "client-statement", "cleaner-agenda", "payout-review", "job-detail", "checklist-run",
        "property-detail", "client-detail", "cleaner-detail",
        "property-create", "property-edit", "create-cleaning", "paste-schedule"].includes(view) ? "wide"
        : "standard";
  const level = screenLevel(view);
  const openRecord = level === 0 ? null
    : view.startsWith("property-") ? selectedProperty
      : view.startsWith("client-") ? selectedClient
        : view === "cleaner-detail" || view === "cleaner-edit" ? selectedCleaner
          : level > 2 ? selectedJob : null;
  // On a menu screen the phone's back gesture goes Home first, as phone apps do.
  useBackGesture(view === "dashboard" ? null : showDashboard);
  const isInboxView = view === "notification-inbox";
  const installInvite = useInstallInvite("manager", { busy: view !== "dashboard" });
  const installPlatform = detectPlatform();
  // Wide screens keep the Services list beside the open Job, so search, filters
  // and position survive switching between services.
  const navigationItems = [
    { key: "dashboard", icon: "home", label: translate("navigation.dashboard"), active: activeSection === "dashboard" && !isInboxView, onSelect: showDashboard },
    { key: "jobs", icon: "calendar", label: translate("navigation.jobs"), active: activeSection === "jobs" && !isInboxView, onSelect: showJobs },
    { key: "properties", icon: "building", label: translate("navigation.properties"), active: activeSection === "properties" && !isInboxView, onSelect: showProperties },
    { key: "cleaners", icon: "users", label: translate("navigation.cleaners"), active: activeSection === "cleaners" && !isInboxView, onSelect: showCleaners },
    { key: "clients", icon: "briefcase", label: translate("navigation.clients"), active: activeSection === "clients" && !isInboxView, onSelect: showClients },
    { key: "payouts", icon: "wallet", label: translate("navigation.payouts"), active: activeSection === "payouts" && !isInboxView, onSelect: showPayouts },
    ...(devCenterController.access.authorized ? [{
      key: "dev-center", icon: "code", subtle: true, label: translate("navigation.devCenter"),
      active: activeSection === "dev-center" && !isInboxView, onSelect: showDevCenter,
    }] : []),
  ];
  const identityName = authUser.displayName?.trim() || authUser.email || translate("auth.managerAccess");
  const identityDetail = authUser.displayName?.trim() && authUser.email ? authUser.email : translate("auth.managerAccess");

  return (
    <AppShell
      brandName={content.productName}
      navigationLabel={translate("common.mainNavigation")}
      items={navigationItems}
      mobileTabKeys={["dashboard", "jobs"]}
      moreLabel={translate("shell.more")}
      closeLabel={translate("shell.close")}
      width={shellWidth}
      screen={view}
      record={openRecord?.id}
      level={level}
      home="dashboard"
      primaryAction={{ label: translate("jobs.newService"), onSelect: showNewJob }}
      inbox={notificationInboxEnabled() ? {
        label: inboxMessage(language, "inbox.title"),
        active: isInboxView,
        // Opening the Inbox from the menu starts at the top; only "Back" restores the place.
        onSelect: () => { setInboxReturn(null); setView("notification-inbox"); },
        badge: <NotificationInboxBadge inbox={inbox} language={language} className="cf-count" />,
      } : null}
      account={{
        label: translate("shell.accountMenu", { name: identityName }),
        name: identityName,
        detail: identityDetail === identityName ? null : identityDetail,
        initials: initialsFor(identityName),
      }}
      accountPanel={(
        <ManagerAccountPanel
          user={authUser}
          screen={view}
          onInstall={installInvite.standalone ? undefined : () => setInstallSheetOpen(true)}
          onPreviewLifecycle={canPreviewLifecycle ? () => setView("sandbox-lifecycle-preview") : undefined}
          isSigningOut={isSigningOut}
          onSignOut={onSignOut}
        />
      )}
    >
        {hasSignOutError && (
          <p className="header-auth-error" role="alert">
            {translate("auth.signOutError")}
          </p>
        )}
        <PwaUpdatePrompt />
        {view === "dashboard" && (
          <InstallInviteCard language={language} audience="manager" invite={installInvite} iconSrc="/icon-192.png"
            onOpenGuide={() => setInstallSheetOpen(true)} />
        )}
        <InstallSheet open={installSheetOpen} onClose={closeInstallSheet} language={language} audience="manager"
          install={installInvite.install} iconSrc="/icon-192.png" appName="CleanFlow" onDone={installInvite.done}
          note={["ios", "mac"].includes(installPlatform) ? installText(language, "note.managerSignIn") : ""} />
        <DeveloperViews
          view={view}
          canPreviewLifecycle={canPreviewLifecycle}
          showDashboard={showDashboard}
          devCenterController={devCenterController}
          authUser={authUser}
          translate={translate}
          setActiveSection={setActiveSection}
          setView={setView}
        />
        <PayoutViews
          view={view}
          showPayouts={showPayouts}
          payoutGroups={payoutGroups}
          pendingHoursJobs={pendingHoursJobs}
          missingAgreementJobs={missingAgreementJobs}
          recentPayouts={recentPayouts}
          isLoadingPayouts={isLoadingPayouts}
          isRefreshingPayouts={isRefreshingPayouts}
          hasLoadedPayouts={hasLoadedPayouts}
          hasPayoutsError={hasPayoutsError}
          paidPayoutSummary={paidPayoutSummary}
          refreshPayouts={refreshPayouts}
          showWeeklyClose={showWeeklyClose}
          weeklyCloseSelection={weeklyCloseSelection}
          openWeeklyCloseJob={openWeeklyCloseJob}
          openWeeklyCloseStatement={openWeeklyCloseStatement}
          clientStatement={clientStatement}
          leaveClientStatement={leaveClientStatement}
          openStatementJob={openStatementJob}
          openPayoutJob={openPayoutJob}
          openPayoutReview={openPayoutReview}
          attachProof={attachProof}
          getProofUrl={getProofUrl}
          translate={translate}
          language={language}
          selectedPayoutGroup={selectedPayoutGroup}
          recordPayout={recordPayout}
          showRecordedPayout={showRecordedPayout}
        />
        <HomeViews
          view={view}
          inbox={inbox}
          language={language}
          openInboxTarget={openInboxTarget}
          inboxReturn={inboxReturn}
          rememberInboxPosition={(position) => { inboxPosition.current = position; }}
          clearInboxReturn={() => setInboxReturn(null)}
          dashboardData={dashboardData}
          isLoadingDashboard={isLoadingDashboard}
          hasDashboardError={hasDashboardError}
          translate={translate}
          refreshDashboard={refreshDashboard}
          openDashboardJob={openDashboardJob}
          showJobs={showJobs}
          showJobsWithFilter={showJobsWithFilter}
          openInboxItemFromHome={openInboxItemFromHome}
          setView={setView}
          showWeeklyCloseFor={showWeeklyCloseFor}
          openFirstStep={openFirstStep}
        />

        <PropertyViews
          view={view}
          properties={properties}
          isLoadingProperties={isLoadingProperties}
          isRefreshingProperties={isRefreshingProperties}
          hasPropertyError={hasPropertyError}
          retryProperties={retryProperties}
          recordServices={recordServices}
          openProperty={openProperty}
          showNewProperty={showNewProperty}
          canManageExcludedRecords={canManageExcludedRecords}
          showExcludedRecords={showExcludedRecords}
          setShowExcludedRecords={setShowExcludedRecords}
          propertyDetailOrigin={propertyDetailOrigin}
          selectedClient={selectedClient}
          returnToClientDetail={returnToClientDetail}
          showProperties={showProperties}
          saveProperty={saveProperty}
          clearProperty={clearProperty}
          setView={setView}
          isStillOpen={isStillOpen}
          selectProperty={selectProperty}
          selectedProperty={selectedProperty}
          showEditProperty={showEditProperty}
          openPropertyJob={openPropertyJob}
          showPropertyClientLink={showPropertyClientLink}
          savePropertyDataProvenance={savePropertyDataProvenance}
          archivePropertyRecord={archivePropertyRecord}
          restorePropertyRecord={restorePropertyRecord}
          showJobsForProperty={showJobsForProperty}
          savePropertyChecklistSettings={savePropertyChecklistSettings}
          savePropertyCleanerAccess={savePropertyCleanerAccess}
          savePropertyEdit={savePropertyEdit}
          linkClient={linkClient}
        />

        <JobViews
          view={view}
          selectedProperty={selectedProperty}
          properties={properties}
          isLoadingProperties={isLoadingProperties}
          // A new service can still choose from a list that only failed to refresh.
          hasPropertyError={hasPropertyError && properties.length === 0}
          setView={setView}
          isStillOpen={isStillOpen}
          returnToJobs={returnToJobs}
          leaveNewJob={leaveNewJob}
          openCreatedJob={openCreatedJob}
          openJob={openJob}
          openRelatedJob={openRelatedJob}
          jobs={jobs}
          isLoadingJobs={isLoadingJobs}
          hasJobError={hasJobError}
          refreshJobs={refreshJobs}
          retryJobs={retryJobs}
          showNewJob={showNewJob}
          showPasteSchedule={showPasteSchedule}
          openPastedJob={openPastedJob}
          jobListFilters={jobListFilters}
          cleaners={cleaners}
          jobFilterCleaners={jobFilterCleaners}
          loadedCleanerNames={loadedCleanerNames}
          setJobListFilters={setJobListFilters}
          hasMoreJobs={hasMoreJobs}
          isLoadingMoreJobs={isLoadingMoreJobs}
          isRefreshingJobs={isRefreshingJobs}
          loadMoreJobs={loadMoreJobs}
          jobsScrollRestore={jobsScrollRestore}
          setJobsScrollRestore={setJobsScrollRestore}
          canManageExcludedRecords={canManageExcludedRecords}
          showExcludedRecords={showExcludedRecords}
          setShowExcludedRecords={setShowExcludedRecords}
          selectedJob={selectedJob}
          showServicesPane={showServicesPane}
          translate={translate}
          jobDetailInitialFocus={jobDetailInitialFocus}
          directoryCleaners={directoryCleaners}
          isLoadingCleaners={isLoadingCleaners}
          hasCleanerError={hasCleanerError}
          offersCreatedCount={offersCreatedCount}
          jobOffers={jobOffers}
          isLoadingOffers={isLoadingOffers}
          hasOffersError={hasOffersError}
          jobAssignments={jobAssignments}
          isLoadingAssignments={isLoadingAssignments}
          hasAssignmentsError={hasAssignmentsError}
          jobIssues={jobIssues}
          isLoadingIssues={isLoadingIssues}
          hasIssuesError={hasIssuesError}
          checklistRun={checklistRun}
          isLoadingChecklistRun={isLoadingChecklistRun}
          hasChecklistRunError={hasChecklistRunError}
          isCreatingChecklistRun={isCreatingChecklistRun}
          hasCreateChecklistRunError={hasCreateChecklistRunError}
          checklistCapability={checklistCapability}
          isLoadingChecklistCapability={isLoadingChecklistCapability}
          hasChecklistCapabilityError={hasChecklistCapabilityError}
          isIssuingChecklistCapability={isIssuingChecklistCapability}
          hasIssueChecklistCapabilityError={hasIssueChecklistCapabilityError}
          isRevokingChecklistCapability={isRevokingChecklistCapability}
          hasRevokeChecklistCapabilityError={hasRevokeChecklistCapabilityError}
          jobDetailOrigin={jobDetailOrigin}
          showDashboard={showDashboard}
          returnToPropertyDetail={returnToPropertyDetail}
          returnToClientDetail={returnToClientDetail}
          returnToCleanerDetail={returnToCleanerDetail}
          returnToCleanerAgenda={returnToCleanerAgenda}
          returnToWeeklyClose={returnToWeeklyClose}
          returnToClientStatement={returnToClientStatement}
          showPayouts={showPayouts}
          showOfferCleaners={showOfferCleaners}
          refreshJobOffers={refreshJobOffers}
          refreshJobIssues={refreshJobIssues}
          refreshChecklistRun={refreshChecklistRun}
          refreshWorkedTime={refreshWorkedTime}
          retryTeam={retryTeam}
          createAndOpenChecklistRun={createAndOpenChecklistRun}
          openChecklistRun={openChecklistRun}
          refreshChecklistCapability={refreshChecklistCapability}
          issueJobChecklistCapability={issueJobChecklistCapability}
          prepareChecklistReminder={prepareChecklistReminder}
          revokeJobChecklistCapability={revokeJobChecklistCapability}
          createCleanerOfferLink={createCleanerOfferLink}
          revokeCleanerOffer={revokeCleanerOffer}
          assignCleaner={assignCleaner}
          decideCleanerOffer={decideCleanerOffer}
          reopenCleanerOffer={reopenCleanerOffer}
          setCleanerSpots={setCleanerSpots}
          markReminderSent={markReminderSent}
          assignCleanerDirectly={assignCleanerDirectly}
          removeCleanerAssignment={removeCleanerAssignment}
          replaceCleanerAssignment={replaceCleanerAssignment}
          startCleaning={startCleaning}
          completeCleaning={completeCleaning}
          saveJobPrices={saveJobPrices}
          saveJobPriceCorrection={saveJobPriceCorrection}
          saveJobDetails={saveJobDetails}
          saveJobSchedule={saveJobSchedule}
          offerManualReplacement={offerManualReplacement}
          openAssignedCleanerJob={openAssignedCleanerJob}
          resolveJobIssue={resolveJobIssue}
          saveJobDataProvenance={saveJobDataProvenance}
          currentUid={authUser?.uid}
          archiveJobRecord={archiveJobRecord}
          removeJobFromWorklist={removeJobFromWorklist}
          restoreJobRecord={restoreJobRecord}
          isRefreshingChecklistRun={isRefreshingChecklistRun}
          approveChecklistRun={approveChecklistRun}
          submitChecklistRunForReview={submitChecklistRunForReview}
          abandonChecklistRunAndCompleteJob={abandonChecklistRunAndCompleteJob}
          returnToJobDetail={returnToJobDetail}
          returnToInbox={returnToInbox}
          leaveChecklistReview={checklistReview ? leaveChecklistReview : null}
          showSentOffers={showSentOffers}
        />

        <CleanerViews
          view={view}
          directoryCleaners={directoryCleaners}
          isLoadingDirectoryCleaners={isLoadingDirectoryCleaners}
          hasDirectoryCleanersError={hasDirectoryCleanersError}
          isRefreshingDirectoryCleaners={isRefreshingDirectoryCleaners}
          retryCleaners={retryCleaners}
          openCleaner={openCleaner}
          showNewCleaner={showNewCleaner}
          canManageExcludedRecords={canManageExcludedRecords}
          showExcludedRecords={showExcludedRecords}
          setShowExcludedRecords={setShowExcludedRecords}
          showCleanerAgenda={showCleanerAgenda}
          showCleanerAlerts={showCleanerAlerts}
          showCleaners={showCleaners}
          openCleanerAgendaJob={openCleanerAgendaJob}
          selectedCleaner={selectedCleaner}
          showEditCleaner={showEditCleaner}
          openCleanerJob={openCleanerJob}
          saveCleanerDataProvenance={saveCleanerDataProvenance}
          archiveCleanerRecord={archiveCleanerRecord}
          restoreCleanerRecord={restoreCleanerRecord}
          saveCleaner={saveCleaner}
          setView={setView}
          isStillOpen={isStillOpen}
          showCleanerDetail={showCleanerDetail}
          savedCleaner={savedCleaner}
        />

        <ClientViews
          view={view}
          clients={clients}
          isLoadingClients={isLoadingClients}
          hasClientsError={hasClientsError}
          isRefreshingClients={isRefreshingClients}
          retryClients={retryClients}
          properties={isLoadingProperties || (hasPropertyError && properties.length === 0) ? null : properties}
          recordServices={recordServices}
          showNewClient={showNewClient}
          openClient={openClient}
          canManageExcludedRecords={canManageExcludedRecords}
          showExcludedRecords={showExcludedRecords}
          setShowExcludedRecords={setShowExcludedRecords}
          selectedClient={selectedClient}
          clientProperties={clientProperties}
          isLoadingClientProperties={isLoadingClientProperties}
          hasClientPropertiesError={hasClientPropertiesError}
          clientJobHistory={clientJobHistory}
          hasClientJobHistoryError={hasClientJobHistoryError}
          showClients={showClients}
          openClientProperty={openClientProperty}
          showNewPropertyForClient={showNewPropertyForClient}
          showEditClient={showEditClient}
          openClientStatement={openClientStatement}
          openClientJob={openClientJob}
          saveClientDataProvenance={saveClientDataProvenance}
          archiveClientRecord={archiveClientRecord}
          restoreClientRecord={restoreClientRecord}
          showJobsForClient={showJobsForClient}
          setView={setView}
          isStillOpen={isStillOpen}
          saveClientEdit={saveClientEdit}
          saveClient={saveClient}
        />

    </AppShell>
  );
}

function initialsFor(name) {
  const words = String(name || "").replace(/@.*$/, "").split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] || "C") + (words[1]?.[0] || "")).toUpperCase();
}
