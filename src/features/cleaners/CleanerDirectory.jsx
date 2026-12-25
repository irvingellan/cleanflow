import { useState } from "react";
import { LoadError } from "../../components/LoadError.jsx";
import { LoadingList } from "../../components/LoadingList.jsx";
import { nameSearchProps } from "../../components/nameSearch.js";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { DataProvenanceBadge } from "../../components/DataProvenanceBadge.jsx";
import { ScrollToTopButton } from "../../components/ScrollToTopButton.jsx";
import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { preferredLanguageLabel } from "./cleanerPresentation.js";
import { filterCleanersByName } from "./cleanerSearch.js";
import { agendaText } from "../cleaner-agenda/cleanerAgendaMessages.js";
import { alertsText } from "../cleaner-alerts/cleanerAlertsMessages.js";
import { isOffNow, nextServiceLabel, timeOffLabel, weekLabel } from "./cleanerDirectoryActivity.js";

const languageCodes = { en: "EN", pt: "PT", es: "ES" };

/** Next service, services this week and time off. Nothing while loading or when it could not be read. */
function CleanerActivity({ cleanerId, activity, language }) {
  if (activity?.loading) {
    return (
      <span className="directory-activity directory-activity--loading" aria-hidden="true">
        <span className="directory-activity__placeholder" />
        <span className="directory-activity__placeholder directory-activity__placeholder--short" />
      </span>
    );
  }
  if (!activity?.byCleaner) return <span className="directory-activity" />;
  const summary = activity.byCleaner.get(cleanerId);
  const off = summary?.off;
  return (
    <span className="directory-activity">
      <span className={summary?.next ? "directory-activity__next" : "directory-activity__next directory-activity__next--empty"}>
        <Icon name="calendar" size={15} />
        <span>{nextServiceLabel(summary?.next, activity.today, language)}</span>
      </span>
      <span className="directory-activity__line">
        <span className="directory-activity__week">{weekLabel(summary?.weekCount, language)}</span>
        {off && (
          <span className={isOffNow(off, activity.today) ? "directory-activity__off directory-activity__off--now" : "directory-activity__off"}>
            <Icon name="moon" size={13} />
            {timeOffLabel(off, activity.today, language)}
          </span>
        )}
      </span>
    </span>
  );
}

function InformationIcon({ name }) {
  if (name === "phone") {
    return (
      <svg className="information-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5.5 3.5h3l1.5 4-2 1.75a16.5 16.5 0 0 0 6.75 6.75l1.75-2 4 1.5v3a2 2 0 0 1-2.1 2A16.9 16.9 0 0 1 3.5 5.6a2 2 0 0 1 2-2.1Z" />
      </svg>
    );
  }

  return (
    <svg className="information-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.1 2.3 3.2 5.1 3.2 8.5S14.1 18.2 12 20.5C9.9 18.2 8.8 15.4 8.8 12S9.9 5.8 12 3.5Z" />
    </svg>
  );
}

export function CleanerDirectory({ cleaners, isLoading, hasError, onRetry, onSelect, onCreate, canManageExcluded, showExcluded, onToggleExcluded, onAgenda, onAlerts, activity = null }) {
  const { language, translate } = useTranslation();
  const [search, setSearch] = useState("");

  if (isLoading) {
    return <LoadingList message={translate("cleaners.loading")} />;
  }

  const sortedCleaners = [...cleaners].sort((firstCleaner, secondCleaner) =>
    (firstCleaner.name || "").localeCompare(secondCleaner.name || ""),
  );
  const filteredCleaners = filterCleanersByName(sortedCleaners, search);

  return (
    <section aria-labelledby="cleaners-title">
      <header className="cf-page-header directory-heading">
        <div className="cf-page-header__text">
          <h2 id="cleaners-title" className="list-title">
            {translate("cleaners.title")}
          </h2>
        </div>
        <div className="cf-page-header__actions">
          {onAgenda && <button className="button button--secondary" type="button" onClick={onAgenda}>
            <Icon name="calendar" size={18} />
            {agendaText(language, "open")}
          </button>}
          {onAlerts && <button className="button button--secondary" type="button" onClick={onAlerts}>
            <Icon name="bell" size={18} />
            {alertsText(language, "open")}
          </button>}
          {canManageExcluded && <button className="button button--small" type="button" onClick={onToggleExcluded}>{translate(showExcluded ? "archive.hideExcluded" : "archive.showExcluded")}</button>}
          <button className="button button--primary" type="button" onClick={onCreate}>
            <Icon name="plus" size={18} />
            {translate("cleaners.new")}
          </button>
        </div>
      </header>

      {hasError && <LoadError message={translate("cleaners.error")} hasLoaded={cleaners.length > 0} onRetry={onRetry} />}

      {sortedCleaners.length === 0 ? (
        !hasError && <StateCard message={translate("cleaners.empty")} />
      ) : (
        <>
          <label className="job-filters__search directory-search">
            <Icon name="search" size={18} className="job-filters__search-icon" />
            <input
              id="cleaner-directory-search"
              {...nameSearchProps}
              aria-label={translate("cleaners.search")}
              placeholder={translate("cleaners.search")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {filteredCleaners.length === 0 ? (
            <StateCard message={translate("cleaners.searchNoResults")} />
          ) : (
            <div className="cleaner-directory">
              {filteredCleaners.map((cleaner) => (
                <button
                  key={cleaner.id}
                  className="cleaner-directory-card"
                  type="button"
                  aria-label={translate("cleaners.view", {
                    cleaner: cleaner.name || translate("common.notProvided"),
                  })}
                  onClick={() => onSelect(cleaner)}
                >
                  <span className="cleaner-directory-card__identity">
                    <strong>{cleaner.name || translate("common.notProvided")}</strong>
                    <span className="cleaner-directory-card__detail">
                      <InformationIcon name="phone" />
                      {cleaner.phone || translate("cleaners.noPhone")}
                    </span>
                  </span>
                  <CleanerActivity cleanerId={cleaner.id} activity={activity} language={language} />
                  <span className="directory-row__meta">
                    {cleaner.archivedAt && <span className="record-archive-badge">{translate("archive.excluded")}</span>}
                    {cleaner.active === false && (
                      <span className="status-badge cleaner-directory-card__status-badge">{translate("common.inactive")}</span>
                    )}
                    {languageCodes[cleaner.preferredLanguage] && (
                      <span className="cleaner-directory-card__language" title={preferredLanguageLabel(cleaner.preferredLanguage, translate)}>
                        <InformationIcon name="language" />
                        {languageCodes[cleaner.preferredLanguage]}
                      </span>
                    )}
                    <DataProvenanceBadge record={cleaner} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <ScrollToTopButton />
    </section>
  );
}
