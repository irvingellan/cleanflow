import { NotificationInbox } from "../../notifications/NotificationInbox.jsx";
import { notificationInboxEnabled } from "../../notifications/notificationInboxMode.js";
import { Dashboard } from "../../dashboard/Dashboard.jsx";
import { useDashboardEarnings } from "../../dashboard/useDashboardEarnings.js";

/** The home screens of the manager application: the Inbox and the Dashboard. */
export function HomeViews({
  view,
  inbox,
  language,
  showDashboard,
  openInboxTarget,
  inboxReturn,
  rememberInboxPosition,
  clearInboxReturn,
  dashboardData,
  isLoadingDashboard,
  hasDashboardError,
  translate,
  refreshDashboard,
  openDashboardJob,
  showJobs,
  showJobsWithFilter,
  openInboxItemFromHome,
  setView,
  showWeeklyCloseFor,
}) {
  // Earnings read only after the dashboard's own read has landed, so the queue
  // a manager acts on always loads first.
  const earnings = useDashboardEarnings({ enabled: view === "dashboard" && Boolean(dashboardData) });
  const refreshHome = () => {
    refreshDashboard();
    earnings.reload();
  };
  return (
    <>
      {notificationInboxEnabled() && view === "notification-inbox" && (
        <NotificationInbox inbox={inbox} language={language} onBack={showDashboard} onOpen={openInboxTarget}
          restore={inboxReturn} onRestored={clearInboxReturn} onPosition={rememberInboxPosition} />
      )}

      {view === "dashboard" && (
        <Dashboard
          dashboardData={dashboardData}
          isLoading={isLoadingDashboard}
          hasError={hasDashboardError}
          translate={translate}
          onRefresh={refreshHome}
          onOpenJob={openDashboardJob}
          onShowJobs={showJobs}
          onShowJobsWithFilter={showJobsWithFilter}
          notices={notificationInboxEnabled() && inbox.state === "ready" ? inbox.items : []}
          onOpenNotice={openInboxItemFromHome}
          onShowInbox={notificationInboxEnabled() ? () => setView("notification-inbox") : null}
          earnings={earnings}
          onOpenEarnings={showWeeklyCloseFor}
        />
      )}
    </>
  );
}
