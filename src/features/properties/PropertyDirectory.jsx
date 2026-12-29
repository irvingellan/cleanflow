import { useMemo, useState } from "react";
import { LoadError } from "../../components/LoadError.jsx";
import { LoadingList } from "../../components/LoadingList.jsx";
import { nameSearchProps } from "../../components/nameSearch.js";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { DataProvenanceBadge } from "../../components/DataProvenanceBadge.jsx";
import { ScrollToTopButton } from "../../components/ScrollToTopButton.jsx";
import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { normalizeCleanerSearchText as searchText } from "../cleaners/cleanerSearch.js";
import { assignedCleanerSummary } from "../jobs/assignmentPresentation.js";
import { RecordServicesLine } from "../jobs/RecordServicesLine.jsx";
import { servicesByRecord } from "../jobs/recordServices.js";
import { propertyPasteMessage } from "../property-paste/propertyPasteMessages.js";

export function PropertyDirectory({ properties, isLoading, hasError, onRetry, onSelect, onCreate, onPasteList, canManageExcluded, showExcluded, onToggleExcluded, services = null }) {
  const { language, translate } = useTranslation();
  const [search, setSearch] = useState("");
  const servicesByProperty = useMemo(
    () => servicesByRecord(services?.jobs ?? [], services?.today, (job) => [job.propertyId]),
    [services],
  );

  if (isLoading) {
    return <LoadingList message={translate("properties.loading")} />;
  }

  const filteredProperties = properties.filter((property) =>
    searchText(`${property.name || ""} ${property.address || ""}`).includes(searchText(search)));
  const cleanerOf = (job, isNext) => isNext && (assignedCleanerSummary(job, services.cleanerNames, translate, "")
    || <span className="directory-activity__missing">{translate("jobs.noCleanerYet")}</span>);

  return (
    <section aria-labelledby="properties-title">
      <header className="cf-page-header directory-heading">
        <div className="cf-page-header__text">
          <h2 id="properties-title" className="list-title">
            {translate("properties.title")}
          </h2>
        </div>
        <div className="cf-page-header__actions">
          {canManageExcluded && <button className="button button--small" type="button" onClick={onToggleExcluded}>{translate(showExcluded ? "archive.hideExcluded" : "archive.showExcluded")}</button>}
          <button className="button" type="button" onClick={onPasteList}>
            <Icon name="clipboard" size={18} />
            {propertyPasteMessage(language, "open")}
          </button>
          <button className="button button--primary" type="button" onClick={onCreate}>
            <Icon name="plus" size={18} />
            {translate("properties.new")}
          </button>
        </div>
      </header>

      {hasError && <LoadError message={translate("properties.error")} hasLoaded={properties.length > 0} onRetry={onRetry} />}

      {properties.length === 0 ? (
        !hasError && <StateCard message={translate("properties.empty")} />
      ) : (
        <>
          <label className="job-filters__search directory-search">
            <Icon name="search" size={18} className="job-filters__search-icon" />
            <input
              id="property-directory-search"
              {...nameSearchProps}
              aria-label={translate("properties.search")}
              placeholder={translate("properties.searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {filteredProperties.length === 0 ? (
            <StateCard message={translate("properties.noMatchingSearch")} />
          ) : (
            <div className="property-list">
              {filteredProperties.map((property) => {
                const propertyName = property.name || translate("properties.unnamed");

                return (
                  <button
                    key={property.id}
                    className="property-card"
                    type="button"
                    aria-label={translate("properties.view", { property: propertyName })}
                    aria-describedby={`property-services-${property.id}`}
                    onClick={() => onSelect(property)}
                  >
                    <span className="property-card__text">
                      <span className="property-card__title">{propertyName}</span>
                      {property.address && property.address.trim() !== propertyName.trim() && (
                        <span className="property-card__address">{property.address}</span>
                      )}
                    </span>
                    <RecordServicesLine id={`property-services-${property.id}`} services={services}
                      record={servicesByProperty.get(property.id)} detailOf={cleanerOf} />
                    <span className="directory-row__meta">
                      {property.archivedAt && <span className="record-archive-badge">{translate("archive.excluded")}</span>}
                      <DataProvenanceBadge record={property} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
      <ScrollToTopButton />
    </section>
  );
}
