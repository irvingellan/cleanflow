import { useMemo, useState } from "react";
import { LoadError } from "../../components/LoadError.jsx";
import { LoadingList } from "../../components/LoadingList.jsx";
import { nameSearchProps } from "../../components/nameSearch.js";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { DataProvenanceBadge } from "../../components/DataProvenanceBadge.jsx";
import { ScrollToTopButton } from "../../components/ScrollToTopButton.jsx";
import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { filterCleanersByName as filterByName } from "../cleaners/cleanerSearch.js";
import { RecordServicesLine } from "../jobs/RecordServicesLine.jsx";
import { servicesByRecord } from "../jobs/recordServices.js";

export function ClientDirectory({ clients, isLoading, hasError, onRetry, onCreate, onSelect, canManageExcluded, showExcluded, onToggleExcluded, properties = null, services = null }) {
  const { translate } = useTranslation();
  const [search, setSearch] = useState("");
  const propertyCounts = useMemo(() => properties && properties.reduce((counts, { clientId, archivedAt }) =>
    (clientId && !archivedAt ? counts.set(clientId, (counts.get(clientId) ?? 0) + 1) : counts), new Map()), [properties]);
  // The client who has the house today; the one saved in the service only when the house is gone.
  const servicesByClient = useMemo(() => {
    const clientOf = new Map((properties ?? []).map(({ id, clientId }) => [id, clientId]));
    return servicesByRecord(services?.jobs ?? [], services?.today, (job) => [clientOf.get(job.propertyId) || job.clientId]);
  }, [properties, services]);

  if (isLoading) {
    return <LoadingList message={translate("clients.loading")} />;
  }

  const sortedClients = [...clients].sort((firstClient, secondClient) =>
    (firstClient.name || "").localeCompare(secondClient.name || ""),
  );
  const filteredClients = filterByName(sortedClients, search);

  return (
    <section aria-labelledby="clients-title">
      <header className="cf-page-header directory-heading">
        <div className="cf-page-header__text">
          <h2 id="clients-title" className="list-title">
            {translate("clients.title")}
          </h2>
        </div>
        <div className="cf-page-header__actions">
          {canManageExcluded && <button className="button button--small" type="button" onClick={onToggleExcluded}>{translate(showExcluded ? "archive.hideExcluded" : "archive.showExcluded")}</button>}
          <button className="button button--primary" type="button" onClick={onCreate}>
            <Icon name="plus" size={18} />
            {translate("clients.new")}
          </button>
        </div>
      </header>

      {hasError && <LoadError message={translate("clients.error")} hasLoaded={clients.length > 0} onRetry={onRetry} />}

      {sortedClients.length === 0 ? (
        !hasError && <StateCard message={translate("clients.empty")} />
      ) : (
        <>
          <label className="job-filters__search directory-search">
            <Icon name="search" size={18} className="job-filters__search-icon" />
            <input
              id="client-directory-search"
              {...nameSearchProps}
              aria-label={translate("clients.search")}
              placeholder={translate("clients.searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {filteredClients.length === 0 ? (
            <StateCard message={translate("clients.noMatchingSearch")} />
          ) : (
            <div className="client-directory">
              {filteredClients.map((client) => {
                const clientName = client.name || translate("common.notProvided");
                const propertyCount = propertyCounts?.get(client.id) ?? 0;

                return (
                  <button
                    key={client.id}
                    className="client-card"
                    type="button"
                    aria-label={translate("clients.view", { client: clientName })}
                    aria-describedby={`client-properties-${client.id} client-services-${client.id}`}
                    onClick={() => onSelect(client)}
                  >
                    <span className="client-card__text">
                      <strong>{clientName}</strong>
                      {propertyCounts && (
                        <span className="client-card__properties" id={`client-properties-${client.id}`}>
                          {propertyCount === 0 ? translate("clients.noProperties") : translate("clients.propertyCount", { count: propertyCount })}
                        </span>
                      )}
                    </span>
                    <RecordServicesLine id={`client-services-${client.id}`} services={services}
                      record={servicesByClient.get(client.id)} detailOf={(job) => job.propertyName} />
                    <span className="directory-row__meta">
                      {client.archivedAt && <span className="record-archive-badge">{translate("archive.excluded")}</span>}
                      {client.active === false && <span className="status-badge">{translate("common.inactive")}</span>}
                      <DataProvenanceBadge record={client} />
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
