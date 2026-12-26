import { ClientStatementPage } from "../../billing/ClientStatementPage.jsx";
import { PayoutDirectory, PayoutReview } from "../../payouts/PayoutViews.jsx";
import { WeeklyClosePreview } from "../../weekly-close/WeeklyClosePreview.jsx";
import { formatCreatedAt, formatDate, formatPrice } from "../../../lib/presentation.js";
import { PullToRefresh } from "../PullToRefresh.jsx";

/** The money screens of the manager application: weekly close, a client's statement, payout list and review. */
export function PayoutViews({
  view,
  showPayouts,
  payoutGroups,
  pendingHoursJobs, missingAgreementJobs,
  recentPayouts,
  isLoadingPayouts,
  isRefreshingPayouts,
  hasLoadedPayouts,
  hasPayoutsError,
  paidPayoutSummary,
  refreshPayouts,
  showWeeklyClose,
  weeklyCloseSelection,
  openWeeklyCloseJob,
  openWeeklyCloseStatement,
  clientStatement,
  leaveClientStatement,
  openStatementJob,
  openPayoutJob,
  openPayoutReview,
  attachProof,
  getProofUrl,
  translate,
  language,
  selectedPayoutGroup,
  recordPayout,
  showRecordedPayout,
}) {
  return (
    <>
      {view === "weekly-close-preview" && (
        <WeeklyClosePreview onBack={showPayouts} initialSelection={weeklyCloseSelection} onOpenJob={openWeeklyCloseJob}
          onOpenStatement={openWeeklyCloseStatement} />
      )}

      {view === "client-statement" && clientStatement && (
        <ClientStatementPage statement={clientStatement} onBack={leaveClientStatement} onOpenJob={openStatementJob} />
      )}

      {view === "payout-list" && <PullToRefresh onRefresh={refreshPayouts} isRefreshing={isLoadingPayouts || isRefreshingPayouts} />}
      {view === "payout-list" && (
        <PayoutDirectory
          payoutGroups={payoutGroups}
          pendingHoursJobs={pendingHoursJobs}
          missingAgreementJobs={missingAgreementJobs}
          recentPayouts={recentPayouts}
          isLoading={isLoadingPayouts}
          isRefreshing={isRefreshingPayouts}
          hasLoaded={hasLoadedPayouts}
          hasError={hasPayoutsError}
          paidSummary={paidPayoutSummary}
          onRefresh={refreshPayouts}
          onWeeklyClose={showWeeklyClose}
          onOpenJob={openPayoutJob}
          onReview={openPayoutReview}
          onUploadProof={attachProof}
          onOpenProof={getProofUrl}
          formatPrice={(amount) => formatPrice(amount, translate)}
          formatCreatedAt={(date) => formatCreatedAt(date, language)}
        />
      )}

      {view === "payout-review" && selectedPayoutGroup && (
        <PayoutReview
          cleaner={selectedPayoutGroup.cleaner}
          jobs={selectedPayoutGroup.jobs}
          onBack={showPayouts}
          onRecord={recordPayout}
          onUploadProof={attachProof}
          onRecorded={showRecordedPayout}
          formatDate={(date) => formatDate(date, translate, language)}
          formatCreatedAt={(date) => formatCreatedAt(date, language)}
          formatPrice={(amount) => formatPrice(amount, translate)}
        />
      )}
    </>
  );
}
