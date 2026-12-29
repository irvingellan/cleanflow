import { isJobFilled, manualOfferAvailability, rosterCleanerIds } from "../jobs/offerSlots.js";
import { jobReminderState } from "../jobs/cleanerReminderLog.js";
import { pendingScheduleConfirmationCount, scheduleConfirmationMessage } from "../jobs/scheduleConfirmation.js";
import { DayHeading } from "../../components/DayHeading.jsx";
import { Icon } from "../../components/Icon.jsx";
import { OperationalIcon } from "../../components/OperationalIcon.jsx";
import { ScrollToTopButton } from "../../components/ScrollToTopButton.jsx";
import { LoadError } from "../../components/LoadError.jsx";
import { LoadingList } from "../../components/LoadingList.jsx";
import { ServiceTime } from "../../components/ServiceTime.jsx";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { currentCleanerName } from "../cleaners/cleanerIdentity.js";
import { assignedCleanerSummary, cleanerBesideStatus } from "../jobs/assignmentPresentation.js";
import { CompactServiceLifecycle } from "../jobs/CompactServiceLifecycle.jsx";
import {
  formatIssueCategory,
  issueIconName,
} from "../issues/issuePresentation.js";
import {
  dayHeading,
  formatCreatedAt,
  formatDate,
  formatOperationalStatus,
  formatServiceTime,
  formatShortWeekday,
  formatTimeOfDay,
} from "../../lib/presentation.js";
import { useTranslation } from "../../i18n/translations.js";
import { EndingRepeats } from "../repeating-services/EndingRepeats.jsx";
import { normalizeRepeat } from "../repeating-services/repeatDates.js";
import { repeatLabel, repeatMessage } from "../repeating-services/repeatMessages.js";
import { DashboardEarnings } from "./DashboardEarnings.jsx";

export function Dashboard({
  dashboardData,
  isLoading,
  hasError,
  translate,
  onRefresh,
  onOpenJob,
  onShowJobs,
  onShowJobsWithFilter,
  notices,
  onOpenNotice,
  onShowInbox,
  endingRepeats = [],
  earnings,
  onOpenEarnings,
}) {
  const { language } = useTranslation();

  // Loaded information stays on screen while it refreshes: going back to Home does not blank it.
  if (isLoading && !dashboardData) {
    return (
      <LoadingList message={translate("dashboard.loading")} rows={5}>
        <span className="cf-loading__title" aria-hidden="true" />
        <span className="cf-loading__bar" aria-hidden="true" />
      </LoadingList>
    );
  }

  if (hasError && !dashboardData) {
    return (
      <section className="dashboard-state" aria-live="polite">
        <StateCard message={translate("dashboard.error")} status="alert" isError />
        <button className="button" type="button" onClick={onRefresh}>
          {translate("dashboard.refresh")}
        </button>
      </section>
    );
  }

  const counts = dashboardData?.counts || {};
  const attentionJobs = dashboardData?.attentionJobs || [];
  const openIssues = dashboardData?.openIssues || [];
  const offersByJob = dashboardData?.offersByJob || {};
  const pendingOffersByJob = dashboardData?.pendingOffersByJob || {};
  const openInRepeat = dashboardData?.openInRepeat || {};
  const cleanerNamesById = dashboardData?.cleanerNamesById || {};
  const next48HoursJobs = dashboardData?.next48HoursJobs || [];
  const recentlyCompletedJobs = dashboardData?.recentlyCompletedJobs || [];
  const weeklySummary = dashboardData?.weeklySummary;
  // Services without a cleaner beyond the 14-day horizon are planning: one line,
  // not cards that push today's decisions down (they stay in Jobs and the count).
  const laterAssignment = dashboardData?.laterAssignment;
  const withinHorizon = (job) => !laterAssignment?.after || !job.scheduledDate || job.scheduledDate <= laterAssignment.after;
  // FB08/FB09: an interested answer is an open decision only while a spot is
  // free and the manager has not closed that invitation.
  const openInterest = (job) => (offersByJob[job.id] || []).filter(
    (offer) => offer.status === "INTERESTED" && manualOfferAvailability(job, offer) === "open",
  );
  const offeredJobsWithInterest = attentionJobs.filter(
    (job) =>
      (job.operationalStatus === "OFFERED" || (job.operationalStatus === "ASSIGNED" && !isJobFilled(job))) &&
      !job.assignedCleanerId &&
      openInterest(job).length > 0,
  );
  const offeredJobsAwaitingResponse = attentionJobs.filter(
    (job) =>
      job.operationalStatus === "OFFERED" &&
      !job.assignedCleanerId &&
      openInterest(job).length === 0 &&
      pendingOffersByJob[job.id],
  );
  const jobsNeedingAssignment = attentionJobs.filter(withinHorizon).filter(
    (job) =>
      job.operationalStatus === "UNASSIGNED" ||
      (job.operationalStatus === "OFFERED" &&
        !job.assignedCleanerId &&
        openInterest(job).length === 0 &&
        !pendingOffersByJob[job.id]),
  );
  const buildAssignmentAttentionItem = (job, isUrgent = false) => ({
    id: `needs-assignment-${job.id}`,
    type: "assignment",
    icon: "assignment",
    isUrgent,
    job,
    label: assignmentAttentionLabel(job, translate),
    detail: openInRepeat[job.id]
      ? repeatMessage(language, "homeOpen", { rule: repeatLabel(normalizeRepeat(job.repeat), language), count: openInRepeat[job.id] })
      : job.operationalStatus === "UNASSIGNED"
        ? translate("dashboard.noOffers")
        : translate("dashboard.noInterestedCleaners"),
    status: formatOperationalStatus(job.operationalStatus, translate),
    action:
      job.operationalStatus === "UNASSIGNED"
        ? translate("dashboard.sendOffers")
        : translate("dashboard.reviewOffers"),
  });
  const urgentAssignmentItems = sortByScheduledDate(
    jobsNeedingAssignment.filter(isNearTermJob),
  ).map((job) => buildAssignmentAttentionItem(job, true));
  const otherAssignmentItems = sortByScheduledDate(
    jobsNeedingAssignment.filter((job) => !isNearTermJob(job)),
  ).map((job) => buildAssignmentAttentionItem(job));
  const priorityGroups = [
    urgentAssignmentItems,
    sortByScheduledDate(offeredJobsWithInterest).map((job) => {
      const interestedNames = openInterest(job)
        .map((offer) =>
          currentCleanerName(
            offer.cleanerId,
            offer.cleanerName,
            cleanerNamesById,
            "",
          ),
        )
        .filter(Boolean)
        .join(", ");

      return {
        id: `interest-${job.id}`,
        type: "interested",
        icon: "user-check",
        job,
        label: translate("dashboard.cleanerInterested"),
        detail: interestedNames || translate("dashboard.cleanerInterestedDescription"),
        status: formatOperationalStatus(job.operationalStatus, translate),
        action: translate("jobs.intentReviewInterested"),
      };
    }),
    sortIssuesByJobScheduledDate(openIssues).map((issue) => ({
      id: `issue-${issue.job.id}-${issue.id}`,
      type: "issue",
      icon: issueIconName(issue.category),
      job: issue.job,
      label: formatIssueCategory(issue.category, translate),
      detail: `${translate("dashboard.openIssue")} — ${issue.description}`,
      status: formatOperationalStatus(issue.job.operationalStatus, translate),
      action: translate("dashboard.reviewIssue"),
    })),
    sortByScheduledDate(offeredJobsAwaitingResponse).map((job) => ({
      id: `awaiting-response-${job.id}`,
      type: "awaiting",
      icon: "mail",
      job,
      label: translate("dashboard.offersAwaitingResponse"),
      detail: translate("dashboard.noInterestedCleaners"),
      status: formatOperationalStatus(job.operationalStatus, translate),
      action: translate("dashboard.reviewOffers"),
    })),
    otherAssignmentItems,
  ];
  const attentionItems = priorityGroups.flat();
  const visibleAttentionItems = selectPriorityAttentionItems(priorityGroups, 5);
  const hasMoreAttention =
    attentionItems.length > visibleAttentionItems.length ||
    counts.needsAssignment > attentionJobs.length ||
    visibleAttentionItems.length === 5;
  const today = localDateKeyForDashboard(new Date());
  const next48HourGroups = groupNext48HourJobs(next48HoursJobs, translate);
  const upcomingAwaitingConfirmation = next48HoursJobs.filter((job) => pendingScheduleConfirmationCount(job) > 0).length;

  const todayLabel = new Intl.DateTimeFormat(localeFor(language), {
    weekday: "long", day: "numeric", month: "long",
  }).format(new Date());
  // Opening a review does not finish it: the service leaves the list once it is approved.
  const reviewNotices = (notices || []).filter((notice) => notice.openable
    && reviewNoticeTypes.includes(notice.type) && (notice.reviewPending ?? !notice.read));
  const toneFor = (item) => item.type === "issue" ? "risk"
    : item.type === "interested" ? "attention"
      : item.type === "awaiting" ? "info"
        : item.isUrgent ? "warning" : "neutral";

  return (
    <section className="dashboard cf-home" aria-labelledby="dashboard-title">
      <header className="cf-page-header">
        <div className="cf-page-header__text">
          <h2 id="dashboard-title" className="cf-page-title">
            {translate("dashboard.title")}
          </h2>
          <p className="cf-page-context">
            <span className="cf-page-context__date">{capitalize(todayLabel)}</span>
            <span>{translate("dashboard.subtitle")}</span>
          </p>
        </div>
        <button className="button button--small" type="button" aria-busy={isLoading || undefined} onClick={onRefresh}>
          <Icon name="refresh" size={16} />
          <span>{translate("dashboard.refresh")}</span>
        </button>
      </header>

      {hasError && <LoadError hasLoaded />}

      <div className="dashboard-summary cf-pulse" aria-label={translate("dashboard.operation")}>
        <SummaryCard
          label={translate("dashboard.today")}
          count={counts.today || 0}
          icon="calendar"
          onClick={() => onShowJobsWithFilter("today")}
        />
        <SummaryCard
          label={translate("dashboard.needsAssignment")}
          count={counts.needsAssignment || 0}
          icon="assignment"
          tone={(counts.needsAssignmentSoon ?? counts.needsAssignment) ? "warning" : undefined}
          onClick={() => onShowJobsWithFilter("needs-assignment")}
        />
        <SummaryCard
          label={translate("dashboard.inProgress")}
          count={counts.inProgress || 0}
          icon="clock"
          onClick={() => onShowJobsWithFilter("in-progress")}
        />
        <SummaryCard
          label={translate("dashboard.completedToday")}
          count={counts.completedToday || 0}
          icon="check-circle"
          onClick={() => onShowJobsWithFilter("completed-today")}
        />
        <SummaryCard
          label={translate("dashboard.openIssues")}
          count={counts.openIssues || 0}
          icon="alert"
          tone={counts.openIssues ? "risk" : undefined}
        />
      </div>

      <div className="dashboard-grid cf-home__grid">
        <div className="cf-home__primary">
          <section className="dashboard-panel cf-block" aria-labelledby="attention-title">
            <div className="cf-block__header">
              <div>
                <h3 id="attention-title">{translate("dashboard.needsAttention")}</h3>
                <p className="cf-block__subtitle cf-block__subtitle--help">{translate("dashboard.needsAttentionDescription")}</p>
              </div>
              {hasMoreAttention && (
                <button className="button button--small" type="button" onClick={onShowJobs}>
                  {translate("dashboard.viewAll")}
                </button>
              )}
            </div>

            {visibleAttentionItems.length === 0 ? (
              <p className="dashboard-empty cf-empty">
                <Icon name="checkCircle" size={20} />
                {translate("dashboard.noAttention")}
              </p>
            ) : (
              <div className="attention-list cf-queue">
                {visibleAttentionItems.map((item) => (
                  <button
                    key={item.id}
                    className={`attention-item attention-item--${item.type}${
                      item.isUrgent ? " attention-item--urgent" : ""
                    } cf-queue-row cf-tone--${toneFor(item)}`}
                    type="button"
                    onClick={() => onOpenJob(item.job, item.type === "interested" ? "interest" : null)}
                  >
                    <span className="attention-item__label cf-state">
                      <OperationalIcon name={item.icon || "assignment"} size={16} />
                      {item.label}
                    </span>
                    <strong className="cf-queue-row__title">{item.job.propertyName || translate("properties.unnamed")}</strong>
                    <span className="cf-queue-row__detail">{item.detail}</span>
                    <small className="cf-queue-row__when">
                      {[formatDate(item.job.scheduledDate, translate, language), formatServiceTime(item.job.scheduledStart, language), item.status]
                        .filter(Boolean).join(" · ")}
                    </small>
                    <span className="attention-item__action cf-queue-row__action">
                      {item.action} <Icon name="arrowR" size={16} />
                    </span>
                  </button>
                ))}
              </div>
            )}

            {laterAssignment?.count > 0 && (
              <button className="cf-queue-row dashboard-later cf-tone--neutral" type="button"
                onClick={() => onShowJobsWithFilter("needs-assignment")}>
                <strong className="cf-queue-row__title">
                  {translate(laterAssignment.count === 1 ? "dashboard.laterAssignmentOne" : "dashboard.laterAssignment", {
                    count: laterAssignment.count, date: formatDate(laterAssignment.after, translate, language),
                  })}
                </strong>
                {laterAssignment.firstDate && (
                  <span className="cf-queue-row__detail">
                    {translate("dashboard.laterAssignmentNext", { date: formatDate(laterAssignment.firstDate, translate, language) })}
                  </span>
                )}
                <span className="cf-queue-row__action">
                  {translate("dashboard.laterAssignmentAction")} <Icon name="arrowR" size={16} />
                </span>
              </button>
            )}
          </section>

          <EndingRepeats services={endingRepeats} onOpen={onOpenJob} />

          {reviewNotices.length > 0 && (
            <section className="cf-block" aria-labelledby="home-notices-title">
              <div className="cf-block__header">
                <div>
                  <h3 id="home-notices-title">{translate("home.noticesTitle")}</h3>
                  <p className="cf-block__subtitle">{translate("home.noticesSubtitle")}</p>
                </div>
                {onShowInbox && (
                  <button className="button button--small" type="button" onClick={onShowInbox}>
                    {translate("home.openInbox")}
                  </button>
                )}
              </div>
              <div className="cf-queue">
                {reviewNotices.slice(0, shownReviews).map((notice) => (
                  <button key={notice.id} className="cf-queue-row cf-tone--attention" type="button"
                    onClick={() => onOpenNotice?.(notice)}>
                    <span className="cf-state"><Icon name="clipCheck" size={16} />{translate("home.notice.checklist")}</span>
                    <strong className="cf-queue-row__title">{notice.serviceLabel || translate("properties.unnamed")}</strong>
                    <small className="cf-queue-row__when">{formatCreatedAt(notice.createdAtMs, language)}</small>
                    <span className="cf-queue-row__action">{translate("jobs.intentReview")} <Icon name="arrowR" size={16} /></span>
                  </button>
                ))}
              </div>
              {onShowInbox && reviewNotices.length > shownReviews && (
                <button className="cf-queue-row dashboard-later cf-tone--neutral" type="button" onClick={onShowInbox}>
                  <strong className="cf-queue-row__title">
                    {translate("home.moreReviews", { count: reviewNotices.length - shownReviews })}
                  </strong>
                  <span className="cf-queue-row__action">{translate("dashboard.viewAll")} <Icon name="arrowR" size={16} /></span>
                </button>
              )}
            </section>
          )}
          {/* Earnings and the week summary sit where the columns balance best: here on
              laptops (two columns), last on phones and wide screens (see workspace.css). */}
          <DashboardEarnings earnings={earnings} placement="laptop" onOpen={onOpenEarnings} />
          <DashboardWeekSummary summary={weeklySummary} placement="laptop" />
        </div>

        <div className="cf-home__secondary">
          <section className="dashboard-panel cf-block" aria-labelledby="next-48-hours-title">
            <div className="cf-block__header">
              <div>
                <h3 id="next-48-hours-title">{translate("dashboard.next48Hours")}</h3>
                {upcomingAwaitingConfirmation > 0 && (
                  <p className="cf-block__subtitle">
                    {scheduleConfirmationMessage(language, "upcomingCount", { count: upcomingAwaitingConfirmation })}
                  </p>
                )}
              </div>
              <button className="button button--small" type="button" onClick={onShowJobs}>
                {translate("dashboard.viewAll")}
              </button>
            </div>

            {next48HourGroups.length === 0 ? (
              <p className="dashboard-empty cf-empty">{translate("dashboard.noNext48Hours")}</p>
            ) : (
              <div className="dashboard-next-list cf-timeline">
                {next48HourGroups.map(({ day, date, jobs }) => (
                  <section key={day} className="dashboard-next-group cf-timeline__day" aria-label={day}>
                    <DayHeading level="h4" isHeld={false} {...dayHeading(date, today, language)}
                      count={translate(jobs.length === 1 ? "jobs.resultsOne" : "jobs.results", { count: jobs.length })} />
                    {jobs.map((job) => (
                      <DashboardNextJob
                        key={job.id}
                        job={job}
                        cleanerNamesById={cleanerNamesById}
                        offers={offersByJob[job.id]}
                        onOpen={onOpenJob}
                      />
                    ))}
                  </section>
                ))}
              </div>
            )}
          </section>

          <section className="dashboard-panel cf-block" aria-labelledby="completed-title">
            <div className="cf-block__header">
              <h3 id="completed-title">{translate("dashboard.recentlyCompleted")}</h3>
              <button className="button button--small" type="button" onClick={onShowJobs}>
                {translate("dashboard.viewAll")}
              </button>
            </div>

            {recentlyCompletedJobs.length === 0 ? (
              <p className="dashboard-empty cf-empty">{translate("dashboard.noCompleted")}</p>
            ) : (
              <div className="recent-list cf-compact-list">
                {recentlyCompletedJobs.map((job) => (
                  <button
                    key={job.id}
                    className="recent-item cf-compact-row"
                    type="button"
                    onClick={() => onOpenJob(job)}
                  >
                    <Icon name="checkCircle" size={16} className="cf-compact-row__icon" />
                    <strong>{job.propertyName || translate("properties.unnamed")}</strong>
                    <span>{formatDate(job.scheduledDate, translate, language)}</span>
                    <span>
                      {assignedCleanerSummary(
                        job,
                        cleanerNamesById,
                        translate,
                        translate("common.notProvided"),
                      )}
                    </span>
                    <small>
                      {finishedAt(job, language) || translate("dashboard.completionUnavailable")}
                    </small>
                  </button>
                ))}
              </div>
            )}
          </section>

          <DashboardEarnings earnings={earnings} placement="end" onOpen={onOpenEarnings} />
          <DashboardWeekSummary summary={weeklySummary} placement="end" />
        </div>
      </div>

      <ScrollToTopButton />
    </section>
  );
}

const reviewNoticeTypes = ["CHECKLIST_READY_FOR_REVIEW"];
const shownReviews = 4;

function localeFor(language) {
  return { pt: "pt-BR", es: "es-US" }[language] || "en-US";
}

function capitalize(text) {
  return text ? text.charAt(0).toLocaleUpperCase() + text.slice(1) : text;
}

/** The row already shows the day of the job: finished on that same day, only the time is news. */
function finishedAt(job, language) {
  const finished = job.completedAt?.toDate?.();
  if (!finished || localDateKeyForDashboard(finished) !== job.scheduledDate) return formatCreatedAt(job.completedAt, language);
  return formatTimeOfDay(finished, language);
}

const reminderTexts = {
  confirmed: "dashboard.visitConfirmed", sent: "dashboard.reminderSent", pending: "dashboard.reminderPending",
};

function DashboardNextJob({ job, cleanerNamesById, offers, onOpen }) {
  const { language, translate } = useTranslation();
  const pendingConfirmations = pendingScheduleConfirmationCount(job);
  const reminder = jobReminderState(job);
  const cleaner = cleanerBesideStatus(job, cleanerNamesById, translate);
  const schedule = [
    formatDate(job.scheduledDate, translate, language),
    formatServiceTime(job.scheduledStart, language),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button className="dashboard-next-item dashboard-next-item--lifecycle cf-timeline__row" type="button"
      aria-describedby={`dashboard-lifecycle-${job.id}`} onClick={() => onOpen(job)}>
      <span className="cf-timeline__time" data-numeric>
        {job.scheduledStart ? <ServiceTime value={job.scheduledStart} language={language} /> : "—"}
      </span>
      <span className="cf-timeline__body">
        <strong>{job.propertyName || translate("properties.unnamed")}</strong>
        {cleaner && <span className="dashboard-next-item__cleaner">{cleaner}</span>}
        <span className="visually-hidden">{schedule}</span>
        {pendingConfirmations > 0 && <span className="dashboard-next-item__reminder is-pending">
          {scheduleConfirmationMessage(language, "awaiting")} ·{" "}
          {scheduleConfirmationMessage(language, "pendingCount", { count: pendingConfirmations })}
        </span>}
        {reminder && <span className={`dashboard-next-item__reminder is-${reminder}`}>
          {translate(reminderTexts[reminder], { count: rosterCleanerIds(job).length })}
        </span>}
        {/* Dashboard Offers are filtered: empty cannot prove no Offer history. */}
        <CompactServiceLifecycle job={job} offers={offers?.length ? offers : undefined} descriptionId={`dashboard-lifecycle-${job.id}`} />
      </span>
    </button>
  );
}

function DashboardWeekSummary({ summary, placement }) {
  const { language, translate } = useTranslation();

  if (!summary) {
    return null;
  }

  const metrics = [
    { key: "scheduled", icon: "calendar", label: translate("dashboard.weeklyScheduled") },
    { key: "assigned", icon: "user-check", label: translate("dashboard.weeklyAssigned") },
    {
      key: "needsAssignment",
      icon: "assignment",
      label: translate("dashboard.weeklyNeedsAssignment"),
    },
    { key: "completed", icon: "check-circle", label: translate("dashboard.weeklyCompleted") },
  ];
  const maxDailyLoad = Math.max(1, ...summary.dailyLoad.map(({ count }) => count));
  const today = localDateKeyForDashboard(new Date());

  return (
    <section className={`dashboard-week dashboard-week--${placement}`} aria-labelledby={`this-week-title-${placement}`}>
      <div className="dashboard-week__header">
        <h3 id={`this-week-title-${placement}`}>
          <OperationalIcon name="calendar" />
          {translate("dashboard.thisWeek")}
        </h3>
      </div>

      <div className="dashboard-week__metrics">
        {metrics.map(({ key, icon, label }) => (
          <div key={key} className="dashboard-week__metric">
            <span>
              <OperationalIcon name={icon} />
              {label}
            </span>
            <strong>{summary[key] || 0}</strong>
          </div>
        ))}
      </div>

      <div className="dashboard-week__load" aria-label={translate("dashboard.dailyLoad")}>
        <span className="dashboard-week__load-title">{translate("dashboard.dailyLoad")}</span>
        <div className="dashboard-week__days">
          {summary.dailyLoad.map(({ date, count }) => (
            <div key={date} className="dashboard-week__day" aria-current={date === today ? "date" : undefined}>
              <strong>{count}</strong>
              <span className="dashboard-week__bar" aria-hidden="true">
                {count > 0 && <span style={{ height: `${(count / maxDailyLoad) * 100}%` }} />}
              </span>
              <span>{formatShortWeekday(date, language)}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function groupNext48HourJobs(jobs, translate) {
  const today = localDateKeyForDashboard(new Date());
  const tomorrow = localDateKeyForDashboard(
    new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + 1),
  );
  const followingDay = localDateKeyForDashboard(
    new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + 2),
  );
  const groups = new Map();

  for (const job of jobs) {
    const groupKey = job.scheduledDate === today
      ? "dashboard.today"
      : job.scheduledDate === tomorrow
        ? "dashboard.tomorrow"
        : job.scheduledDate === followingDay
          ? "dashboard.followingDay"
          : null;

    if (groupKey) {
      const currentJobs = groups.get(groupKey) || [];
      currentJobs.push(job);
      groups.set(groupKey, currentJobs);
    }
  }

  return ["dashboard.today", "dashboard.tomorrow", "dashboard.followingDay"]
    .filter((groupKey) => groups.has(groupKey))
    .map((groupKey) => ({
      day: translate(groupKey),
      date: groups.get(groupKey)[0].scheduledDate,
      jobs: groups.get(groupKey),
    }));
}

function localDateKeyForDashboard(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function SummaryCard({ label, count, icon, tone, isActive, onClick }) {
  const className = [
    "summary-card",
    tone ? `summary-card--${tone}` : "",
    isActive ? "summary-card--active" : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (!onClick) {
    return (
      <article className={className}>
        <span className="summary-card__label">
          <OperationalIcon name={icon} />
          {label}
        </span>
        <strong>{count}</strong>
      </article>
    );
  }

  return (
    <button
      className={className}
      type="button"
      aria-pressed={isActive}
      onClick={onClick}
    >
      <span className="summary-card__label">
        <OperationalIcon name={icon} />
        {label}
      </span>
      <strong>{count}</strong>
    </button>
  );
}

function sortByScheduledDate(items) {
  return [...items].sort((firstItem, secondItem) =>
    (firstItem.scheduledDate || "").localeCompare(secondItem.scheduledDate || ""),
  );
}

function sortIssuesByJobScheduledDate(issues) {
  return [...issues].sort((firstIssue, secondIssue) =>
    (firstIssue.job.scheduledDate || "").localeCompare(
      secondIssue.job.scheduledDate || "",
    ),
  );
}

function isNearTermJob(job) {
  if (!job.scheduledDate) {
    return false;
  }

  const scheduledAt = new Date(
    `${job.scheduledDate}T${job.scheduledStart || "00:00:00"}`,
  );

  if (Number.isNaN(scheduledAt.getTime())) {
    return false;
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // A Job without an exact time is still urgent for its scheduled calendar day.
  // Older open work remains generic attention, rather than competing as near-term.
  return (
    scheduledAt.getTime() >= todayStart.getTime() &&
    scheduledAt.getTime() <= now.getTime() + 48 * 60 * 60 * 1000
  );
}

function assignmentAttentionLabel(job, translate) {
  const today = localDateKeyForDashboard(new Date());
  const tomorrow = localDateKeyForDashboard(
    new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + 1),
  );

  if (job.scheduledDate === today) {
    return translate("dashboard.todayWithoutCleaner");
  }

  if (job.scheduledDate === tomorrow) {
    return translate("dashboard.tomorrowWithoutCleaner");
  }

  return translate("dashboard.needsAssignment");
}

function selectPriorityAttentionItems(priorityGroups, maximumItems) {
  const visibleItems = [];
  const selectedIds = new Set();
  const addItem = (item) => {
    if (!item || selectedIds.has(item.id) || visibleItems.length >= maximumItems) {
      return;
    }

    selectedIds.add(item.id);
    visibleItems.push(item);
  };

  // Today/tomorrow assignment gaps are the pilot's most time-sensitive action.
  // Keep them ahead of generic open work before retaining the mixed queue.
  for (const item of priorityGroups[0] || []) {
    addItem(item);
  }

  for (const group of priorityGroups.slice(1)) {
    addItem(group[0]);
  }

  for (const group of priorityGroups) {
    for (const item of group) {
      addItem(item);
    }
  }

  return visibleItems;
}
