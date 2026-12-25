import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useJobPhotoCounts } from "./jobPhotoCountService.js";
import { DayHeading } from "../../components/DayHeading.jsx";
import { LoadError } from "../../components/LoadError.jsx";
import { LoadingList } from "../../components/LoadingList.jsx";
import { nameSearchProps } from "../../components/nameSearch.js";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { Icon } from "../../components/Icon.jsx";
import { ScrollToTopButton } from "../../components/ScrollToTopButton.jsx";
import { dayHeading, formatDate } from "../../lib/presentation.js";
import { useTranslation } from "../../i18n/translations.js";
import { applyJobFilterUpdates, createJobListFilters, jobFiltersAreNarrowed } from "./jobListFilters.js";
import { getAssignedCleanerIds } from "./jobCompatibility.js";
import { groupJobsByDay } from "./jobDayGroups.js";
import { JobRow } from "./JobRow.jsx";
import { schedulePasteMessage } from "../schedule-paste/schedulePasteMessages.js";
import { serviceToday } from "../weekly-close/weeklyCloseModel.js";
import "./jobArchiveControl.css";

export { createJobListFilters, dashboardJobListFilters } from "./jobListFilters.js";

/** Room for the day title held at the top of the list beside an open Job. */
const paneHeadingHeight = 44;

function jobCompletedAtSortValue(job) {
  if (job.completedAt?.toMillis) return job.completedAt.toMillis();

  const scheduledAt = new Date(`${job.scheduledDate || ""}T00:00:00`).getTime();
  return Number.isNaN(scheduledAt) ? 0 : scheduledAt;
}

export function sortJobWorklist(firstJob, secondJob) {
  const firstIsCompleted = firstJob.operationalStatus === "COMPLETED";
  const secondIsCompleted = secondJob.operationalStatus === "COMPLETED";

  if (firstIsCompleted && secondIsCompleted) {
    return jobCompletedAtSortValue(secondJob) - jobCompletedAtSortValue(firstJob);
  }

  if (firstIsCompleted) return 1;
  if (secondIsCompleted) return -1;

  return `${firstJob.scheduledDate || ""}T${firstJob.scheduledStart || ""}`.localeCompare(
    `${secondJob.scheduledDate || ""}T${secondJob.scheduledStart || ""}`,
  );
}

/** Deleted services: the most recently deleted first. */
function sortDeletedJobs(firstJob, secondJob) {
  return (secondJob.archivedAt?.toMillis?.() || 0) - (firstJob.archivedAt?.toMillis?.() || 0);
}

export function JobsPage({
  jobs,
  isLoading,
  hasError,
  onRetry,
  onSelect,
  onCreate,
  onPasteSchedule,
  filters,
  cleaners,
  properties,
  onFiltersChange,
  onClearFilters,
  hasMore,
  isLoadingMore,
  isRefreshing = false,
  onLoadMore,
  restoreScroll,
  onScrollRestored,
  currentUid,
  canManageExcluded,
  showExcluded,
  onToggleExcluded,
  variant = "page",
  selectedJobId = null,
  loadPhotoCounts,
}) {
  const { language, translate } = useTranslation();
  const isPane = variant === "pane";
  const [isAdvancedFiltersOpen, setIsAdvancedFiltersOpen] = useState(false);
  const jobCardElements = useRef(new Map());
  const quickFilters = useRef(null);
  const propertiesById = useMemo(
    () => Object.fromEntries(properties.map((property) => [property.id, property])),
    [properties],
  );
  const cleanerNamesById = useMemo(
    () => Object.fromEntries(cleaners.map((cleaner) => [cleaner.id, cleaner.name])),
    [cleaners],
  );
  const { counts: photoCounts, isLoading: isLoadingPhotoCounts } = useJobPhotoCounts(jobs, loadPhotoCounts);
  // The list order only depends on photo counts while the "With photos" filter is on.
  const photoFilterCounts = filters.withPhotos ? photoCounts : null;
  const normalizedSearch = filters.search.trim().toLocaleLowerCase(language);
  const sortedJobs = useMemo(
    () =>
      jobs
        .filter(
          (job) =>
            !filters.cleanerId ||
            job.assignedCleanerId === filters.cleanerId ||
            getAssignedCleanerIds(job).includes(filters.cleanerId),
        )
        // The read already covers the chosen day; this keeps a rescheduled row from lingering.
        .filter((job) => !filters.date || job.scheduledDate === filters.date)
        .filter(
          (job) => !filters.propertyId || job.propertyId === filters.propertyId,
        )
        .filter(
          (job) =>
            !filters.clientId ||
            job.clientId === filters.clientId ||
            propertiesById[job.propertyId]?.clientId === filters.clientId,
        )
        .filter((job) => {
          if (!normalizedSearch) return true;

          const currentPropertyName = propertiesById[job.propertyId]?.name || "";
          return `${job.propertyName || ""} ${currentPropertyName}`
            .toLocaleLowerCase(language)
            .includes(normalizedSearch);
        })
        .filter((job) => !photoFilterCounts || photoFilterCounts[job.id] > 0)
        .sort(filters.status === "deleted" ? sortDeletedJobs : sortJobWorklist),
    [
      filters.status,
      photoFilterCounts,
      filters.cleanerId,
      filters.clientId,
      filters.date,
      filters.propertyId,
      jobs,
      language,
      normalizedSearch,
      propertiesById,
    ],
  );

  useEffect(() => {
    if (!restoreScroll || isLoading) return;

    const anchorElement = jobCardElements.current.get(restoreScroll.anchorJobId);
    if (!anchorElement) return;

    const anchorTop = anchorElement.getBoundingClientRect().top;
    const targetScrollY = Math.max(
      0,
      window.scrollY + anchorTop - restoreScroll.anchorViewportOffset,
    );
    window.scrollTo({ top: targetScrollY, behavior: "auto" });
    onScrollRestored?.();
  }, [isLoading, onScrollRestored, restoreScroll, sortedJobs]);

  // Beside an open Job, the list opens where that Job is. Only the list scrolls, never the page.
  useLayoutEffect(() => {
    if (!isPane || isLoading) return;
    const row = jobCardElements.current.get(selectedJobId);
    const pane = row?.closest("[data-scroll-pane]");
    if (!pane) return;

    const rowBox = row.getBoundingClientRect();
    const paneBox = pane.getBoundingClientRect();
    const isInView = rowBox.top >= paneBox.top + paneHeadingHeight && rowBox.bottom <= paneBox.bottom;
    if (!isInView) pane.scrollTop += rowBox.top - paneBox.top - paneBox.height / 3;
  }, [isLoading, isPane, selectedJobId]);

  // On phones the quick filters are one line that scrolls sideways: show the chosen one.
  useLayoutEffect(() => {
    const strip = quickFilters.current;
    const chosen = strip?.querySelector('[aria-pressed="true"], .job-filter-chip--active');
    if (!chosen) return;
    const stripBox = strip.getBoundingClientRect();
    const box = chosen.getBoundingClientRect();
    if (box.left >= stripBox.left && box.right <= stripBox.right) return;
    strip.scrollLeft += (box.left + box.right - stripBox.left - stripBox.right) / 2;
  }, [filters.status, filters.datePreset, filters.date, filters.withPhotos]);

  // Services already on screen stay there when a refresh fails.
  const isUnavailable = hasError && jobs.length === 0;

  // Deleted services follow the deletion order, so their rows carry their own date.
  const dayGroups = useMemo(
    () => (filters.status === "deleted" ? null : groupJobsByDay(sortedJobs)),
    [filters.status, sortedJobs],
  );

  function describeDay(group, index) {
    const heading = dayHeading(group.date, serviceToday(), language);
    const title = heading?.title || group.date || translate("jobs.withoutDate");
    // Open and finished services load separately, and the last day of each may continue in what is still to load.
    const isWhole = !hasMore
      || dayGroups.slice(index + 1).some((later) => later.date && later.isCompleted === group.isCompleted);
    return {
      title: group.isCompleted && filters.status !== "completed" ? `${translate("jobs.filterCompleted")} · ${title}` : title,
      detail: heading?.detail,
      note: group.isCompleted ? "" : heading?.ago,
      count: isWhole && translate(group.jobs.length === 1 ? "jobs.resultsOne" : "jobs.results", { count: group.jobs.length }),
    };
  }

  function renderRow(job, group) {
    return (
      <JobRow
        key={job.id}
        job={job}
        dayLabelId={group && `jobs-day-${group.key}`}
        otherDate={group && job.scheduledDate !== group.date ? job.scheduledDate : ""}
        isSelected={job.id === selectedJobId}
        photoCount={photoCounts[job.id]}
        cleanerNamesById={cleanerNamesById}
        currentUid={currentUid}
        onSelect={onSelect}
        rowRef={(element) => {
          if (element) jobCardElements.current.set(job.id, element);
          else jobCardElements.current.delete(job.id);
        }}
      />
    );
  }

  // Current properties and historical Jobs both supply IDs the filter matches.
  const clientOptions = useMemo(() => {
    const names = new Map();
    for (const { clientId, clientName } of [...properties, ...jobs]) {
      if (clientId && !names.get(clientId)) names.set(clientId, clientName);
    }
    if (filters.clientId && !names.get(filters.clientId)) names.set(filters.clientId, filters.clientName);
    return [...names]
      .map(([id, name]) => [id, name || translate("common.notProvided")])
      .sort(([, first], [, second]) => first.localeCompare(second, language));
  }, [properties, jobs, filters.clientId, filters.clientName, language, translate]);
  const defaultFilters = createJobListFilters();
  const hasActiveFilters = Object.entries(filters).some(
    ([key, value]) => value !== defaultFilters[key],
  );
  const statusOptions = [
    ["open", translate("jobs.filterOpen")],
    ["all", translate("jobs.filterAll")],
    ["needs-assignment", translate("jobs.filterNeedsAssignment")],
    ["offered", translate("jobs.filterOffered")],
    ["assigned", translate("jobs.filterAssigned")],
    ["in-progress", translate("jobs.filterInProgress")],
    ["completed", translate("jobs.filterCompleted")],
    ["deleted", translate("jobs.filterDeleted")],
  ];
  const dateOptions = [
    ["any", translate("jobs.dateAny")],
    ["today", translate("jobs.dateToday")],
    ["next-7-days", translate("jobs.dateNext7Days")],
    ["past-7-days", translate("jobs.datePast7Days")],
    ["past-30-days", translate("jobs.datePast30Days")],
  ];
  const quickStatusValues = ["needs-assignment", "in-progress", "completed"];
  const advancedFilterCount = [
    !["any", "today"].includes(filters.datePreset),
    Boolean(filters.cleanerId),
    Boolean(filters.propertyId),
    Boolean(filters.clientId),
    !["open", "all", ...quickStatusValues].includes(filters.status),
  ].filter(Boolean).length;

  function toggleQuickStatus(status) {
    const unselected = jobFiltersAreNarrowed(filters) ? "all" : "open";
    onFiltersChange({ status: filters.status === status ? unselected : status });
  }

  function change(updates) {
    onFiltersChange(applyJobFilterUpdates(filters, updates));
  }

  // A chosen day and a period exclude each other.
  function changeWhen({ datePreset = "any", date = "" }) {
    change({ datePreset, date });
  }

  function toggleToday() {
    changeWhen({ datePreset: filters.datePreset === "today" ? "any" : "today" });
  }

  return (
    <section className={`cf-services${isPane ? " cf-services--pane" : ""}`} aria-labelledby={isPane ? "jobs-pane-title" : "jobs-title"}>
      {isPane ? (
        <div className="cf-services__pane-header">
          <h2 id="jobs-pane-title">{translate("navigation.jobs")}</h2>
          {!isLoading && !isUnavailable && <span className="cf-services__count" data-numeric>{sortedJobs.length}</span>}
        </div>
      ) : (
        <header className="cf-page-header directory-heading">
          <div className="cf-page-header__text">
            <h2 id="jobs-title" className="list-title">
              {translate("jobs.title")}
            </h2>
            {!isLoading && !isUnavailable && (
              <p className="cf-page-context">{translate(sortedJobs.length === 1 ? "jobs.resultsOne" : "jobs.results", { count: sortedJobs.length })}</p>
            )}
          </div>
          <div className="cf-page-header__actions">
            {canManageExcluded && <button className="button button--small" type="button" onClick={onToggleExcluded}>{translate(showExcluded ? "archive.hideExcluded" : "archive.showExcluded")}</button>}
            <button className="button" type="button" onClick={onPasteSchedule}>
              <Icon name="clipboard" size={18} />
              {schedulePasteMessage(language, "title")}
            </button>
            <button className="button button--primary" type="button" onClick={onCreate}>
              <Icon name="plus" size={18} />
              {translate("jobs.newService")}
            </button>
          </div>
        </header>
      )}

      <div className="job-filters" aria-label={translate("jobs.filters")}>
        <label className="job-filters__search">
          <Icon name="search" size={18} className="job-filters__search-icon" />
          <input
            {...nameSearchProps}
            aria-label={translate("jobs.search")}
            value={filters.search}
            placeholder={translate("jobs.searchPlaceholder")}
            onChange={(event) => onFiltersChange({ search: event.target.value })}
          />
        </label>
        <div className="job-filters__quick-actions">
          <div
            ref={quickFilters}
            className="job-filter-chips"
            aria-label={translate("jobs.quickFilters")}
          >
            <button
              className={`job-filter-chip${
                filters.datePreset === "today" ? " job-filter-chip--active" : ""
              }`}
              type="button"
              aria-pressed={filters.datePreset === "today"}
              onClick={toggleToday}
            >
              <Icon name="calendar" size={16} />{translate("jobs.quickToday")}
            </button>
            <span className={`job-filter-chip job-filter-day${filters.date ? " job-filter-chip--active" : ""}`}>
              <Icon name="calendar" size={16} />
              {/* Safari shows today's date in an empty date field, so the chip carries the text. */}
              <span aria-hidden="true">
                {filters.date ? formatDate(filters.date, translate, language) : translate("jobs.chooseDay")}
              </span>
              <input
                type="date"
                aria-label={translate("jobs.chooseDay")}
                value={filters.date}
                onChange={(event) => changeWhen({ date: event.target.value })}
                onClick={(event) => {
                  try { event.currentTarget.showPicker?.(); } catch { /* The field still opens natively. */ }
                }}
              />
            </span>
            {filters.date && (
              <button
                className="job-filter-chip job-filter-day__clear"
                type="button"
                aria-label={translate("jobs.clearDay")}
                onClick={() => changeWhen({})}
              >
                <Icon name="x" size={16} />
              </button>
            )}
            <button
              className={`job-filter-chip${
                filters.status === "needs-assignment"
                  ? " job-filter-chip--active"
                  : ""
              }`}
              type="button"
              aria-pressed={filters.status === "needs-assignment"}
              onClick={() => toggleQuickStatus("needs-assignment")}
            >
              <Icon name="userX" size={16} />{translate("jobs.filterNeedsAssignment")}
            </button>
            <button
              className={`job-filter-chip${
                filters.status === "in-progress" ? " job-filter-chip--active" : ""
              }`}
              type="button"
              aria-pressed={filters.status === "in-progress"}
              onClick={() => toggleQuickStatus("in-progress")}
            >
              <Icon name="bubbles" size={16} />{translate("jobs.filterInProgress")}
            </button>
            <button
              className={`job-filter-chip${
                filters.status === "completed" ? " job-filter-chip--active" : ""
              }`}
              type="button"
              aria-pressed={filters.status === "completed"}
              onClick={() => toggleQuickStatus("completed")}
            >
              <Icon name="checkCircle" size={16} />{translate("jobs.filterCompleted")}
            </button>
            <button
              className={`job-filter-chip${filters.withPhotos ? " job-filter-chip--active" : ""}`}
              type="button"
              aria-pressed={Boolean(filters.withPhotos)}
              onClick={() => change({ withPhotos: !filters.withPhotos })}
            >
              <Icon name="camera" size={16} />{translate("jobs.filterWithPhotos")}
            </button>
          </div>
          <div className="job-filters__utility-actions">
            <button
              className={`job-filters__advanced-toggle${
                advancedFilterCount > 0
                  ? " job-filters__advanced-toggle--active"
                  : ""
              }`}
              type="button"
              aria-expanded={isAdvancedFiltersOpen}
              onClick={() => setIsAdvancedFiltersOpen((isOpen) => !isOpen)}
            >
              {advancedFilterCount > 0
                ? translate("jobs.advancedFiltersCount", {
                    count: advancedFilterCount,
                  })
                : translate("jobs.advancedFilters")}
            </button>
            {hasActiveFilters && (
              <button
                className="job-filters__clear"
                type="button"
                onClick={onClearFilters}
              >
                {translate("jobs.clearFilters")}
              </button>
            )}
          </div>
        </div>
        {filters.clientName && (
          <p className="job-filters__context">
            {translate("jobs.clientContext", { client: filters.clientName })}
          </p>
        )}
        {isAdvancedFiltersOpen && (
          <div className="job-filters__advanced">
            <label>
              {translate("jobs.statusFilter")}
              <select
                value={filters.status}
                onChange={(event) =>
                  onFiltersChange({ status: event.target.value })
                }
              >
                {statusOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {translate("jobs.dateFilter")}
              <select
                value={filters.datePreset}
                onChange={(event) =>
                  changeWhen({ datePreset: event.target.value })
                }
              >
                {dateOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {translate("jobs.cleanerFilter")}
              <select
                value={filters.cleanerId}
                onChange={(event) =>
                  onFiltersChange({ cleanerId: event.target.value })
                }
              >
                <option value="">{translate("jobs.anyCleaner")}</option>
                {[...cleaners]
                  .sort((firstCleaner, secondCleaner) =>
                    (firstCleaner.name || "").localeCompare(
                      secondCleaner.name || "",
                    ),
                  )
                  .map((cleaner) => (
                    <option key={cleaner.id} value={cleaner.id}>
                      {cleaner.name || translate("common.notProvided")}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {translate("jobs.clientFilter")}
              <select
                value={filters.clientId}
                onChange={(event) =>
                  onFiltersChange({ clientId: event.target.value, clientName: "" })
                }
              >
                <option value="">{translate("jobs.anyClient")}</option>
                {clientOptions.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              {translate("jobs.propertyFilter")}
              <select
                value={filters.propertyId}
                onChange={(event) =>
                  onFiltersChange({ propertyId: event.target.value })
                }
              >
                <option value="">{translate("jobs.anyProperty")}</option>
                {[...properties]
                  .sort((firstProperty, secondProperty) =>
                    (firstProperty.name || "").localeCompare(
                      secondProperty.name || "",
                    ),
                  )
                  .map((property) => (
                    <option key={property.id} value={property.id}>
                      {property.name || translate("properties.unnamed")}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        )}
      </div>

      {isLoading && (
        <LoadingList message={translate("jobs.loading")} rows={6} />
      )}
      {!isLoading && filters.withPhotos && isLoadingPhotoCounts && (
        <p className="job-list__context" role="status">{translate("jobs.lookingForPhotos")}</p>
      )}
      {!isLoading && filters.withPhotos && hasMore && (
        <p className="job-list__context">{translate("jobs.withPhotosLoadedOnly")}</p>
      )}
      {!isLoading && hasError && (
        <LoadError message={translate("jobs.error")} hasLoaded={!isUnavailable} onRetry={onRetry} />
      )}
      {!isLoading && !isUnavailable && sortedJobs.length === 0 && (
        <>
          <StateCard
            message={
              jobs.length === 0
                ? translate("jobs.empty")
                : translate("jobs.noMatchingFilters")
            }
          />
          {hasMore && (
            <button
              className="button job-list__load-more"
              type="button"
              disabled={isLoadingMore || isRefreshing}
              onClick={onLoadMore}
            >
              {isLoadingMore
                ? translate("jobs.loadingMore")
                : translate("jobs.loadMore")}
            </button>
          )}
        </>
      )}
      {!isLoading && !isUnavailable && sortedJobs.length > 0 && (
        <>
          {!isPane && <p className="job-list__context visually-hidden">
            {translate(sortedJobs.length === 1 ? "jobs.resultsOne" : "jobs.results", { count: sortedJobs.length })}
          </p>}
          {dayGroups
            ? (
              <div className="cf-job-days">
                {dayGroups.map((group, index) => (
                  <section key={group.key} className="cf-job-day" aria-labelledby={`jobs-day-${group.key}`}>
                    <DayHeading id={`jobs-day-${group.key}`} {...describeDay(group, index)} />
                    <div className="job-list cf-job-list">
                      {group.jobs.map((job) => renderRow(job, group))}
                    </div>
                  </section>
                ))}
              </div>
            )
            : <div className="job-list cf-job-list">{sortedJobs.map((job) => renderRow(job))}</div>}
          {hasMore && (
            <button
              className="button job-list__load-more"
              type="button"
              disabled={isLoadingMore || isRefreshing}
              onClick={onLoadMore}
            >
              {isLoadingMore
                ? translate("jobs.loadingMore")
                : translate("jobs.loadMore")}
            </button>
          )}
        </>
      )}
      {!isPane && <ScrollToTopButton />}
    </section>
  );
}
