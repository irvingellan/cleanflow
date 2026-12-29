import { useEffect, useRef } from "react";
import { NotificationInbox } from "../../notifications/NotificationInbox.jsx";
import { notificationInboxEnabled } from "../../notifications/notificationInboxMode.js";
import { Dashboard } from "../../dashboard/Dashboard.jsx";
import { useDashboardEarnings } from "../../dashboard/useDashboardEarnings.js";
import { useEndingRepeats } from "../../repeating-services/useEndingRepeats.js";
import { useReturnRefresh } from "../../../lib/returnRefresh.js";
import { PullToRefresh } from "../PullToRefresh.jsx";

/** The home screens of the manager application: the Inbox and the Dashboard. */
export function HomeViews({
  view,
  inbox,
  language,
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
  const isHome = view === "dashboard";
  // Earnings read only after the dashboard's own read has landed, so the queue
  // a manager acts on always loads first.
  const earnings = useDashboardEarnings({ enabled: isHome && Boolean(dashboardData) });
  const endingRepeats = useEndingRepeats({ enabled: isHome && Boolean(dashboardData) });
  const refreshHome = () => {
    refreshDashboard();
    earnings.reload();
    endingRepeats.reload();
    void inbox.refresh();
  };
  // The notices already read themselves again on the way back to the app.
  useReturnRefresh(() => {
    refreshDashboard();
    earnings.refresh();
  }, isHome);
  // The app reads the notices once on arrival. Coming back to Home reads them again,
  // so a review approved meanwhile leaves the list.
  const wasHome = useRef(true);
  const refreshNotices = inbox.refresh;
  useEffect(() => {
    if (isHome && !wasHome.current) void refreshNotices();
    wasHome.current = isHome;
  }, [isHome, refreshNotices]);
  return (
    <>
      {notificationInboxEnabled() && view === "notification-inbox" && (
        <>
          <PullToRefresh onRefresh={inbox.refresh} />
          <NotificationInbox inbox={inbox} language={language} onOpen={openInboxTarget}
            restore={inboxReturn} onRestored={clearInboxReturn} onPosition={rememberInboxPosition} />
        </>
      )}

      {isHome && <PullToRefresh onRefresh={refreshHome} isRefreshing={isLoadingDashboard} />}
      {isHome && (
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
          endingRepeats={endingRepeats.services}
          earnings={earnings}
          onOpenEarnings={showWeeklyCloseFor}
        />
      )}
    </>
  );
}
