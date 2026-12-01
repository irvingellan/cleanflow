import { RecordEditButton, RecordPage, RecordServiceRow } from "../../components/RecordPage.jsx";
import { DetailItem } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { assignedCleanerSummary } from "../jobs/assignmentPresentation.js";
import { ClientPortalAccess } from "../client-portal/ClientPortalAccess.jsx";
import {
  formatPrice,
  hasValue,
} from "../../lib/presentation.js";

export function ClientDetail({
  client,
  properties,
  isLoadingProperties,
  hasPropertiesError,
  jobHistory,
  hasJobHistoryError,
  onBack,
  onOpenProperty,
  onCreateProperty,
  onEdit,
  onOpenJob,
  onViewAllUpcoming,
  onSaveDataProvenance,
  onArchive,
  onRestore,
  canRestore,
}) {
  const { language, translate } = useTranslation();
  const clientName = client.name || translate("common.notProvided");
  const clientStatus = client.active === false
    ? translate("common.inactive")
    : translate("common.active");
  const sortedProperties = [...properties].sort((firstProperty, secondProperty) =>
    (firstProperty.name || "").localeCompare(secondProperty.name || ""),
  );

  const hasContact = client.email || client.phone || client.whatsapp
    || client.preferredCommunicationChannel || client.notes;

  return (
    <RecordPage
      titleId="client-detail-title"
      title={clientName}
      status={clientStatus}
      isActive={client.active !== false}
      record={client}
      onBack={onBack}
      onSaveDataProvenance={onSaveDataProvenance}
      onArchive={onArchive}
      onRestore={onRestore}
      canRestore={canRestore}
      actions={<>
        <RecordEditButton label={translate("clients.edit", { client: clientName })} onClick={onEdit} />
        <button className="button button--primary" type="button" onClick={onCreateProperty}>
          {translate("properties.new")}
        </button>
      </>}
      services={<ClientOperationalHistory
        history={jobHistory}
        hasError={hasJobHistoryError}
        onOpenJob={onOpenJob}
        onViewAllUpcoming={onViewAllUpcoming}
      />}
    >
      <div className="record-page__stack">
        {hasContact && (
          <section className="record-card" aria-labelledby="client-facts-title">
            <h3 id="client-facts-title">{translate("clients.details")}</h3>
            <dl className="detail-list">
              {client.email && <DetailItem label={translate("clients.email")} value={client.email} />}
              {client.phone && <DetailItem label={translate("clients.phone")} value={client.phone} />}
              {client.whatsapp && <DetailItem label={translate("clients.whatsapp")} value={client.whatsapp} />}
              {client.preferredCommunicationChannel && (
                <DetailItem
                  label={translate("clients.preferredCommunicationChannel")}
                  value={translate(`clients.communication${toTitleCase(client.preferredCommunicationChannel)}`)}
                />
              )}
              {client.notes && <DetailItem label={translate("clients.notes")} value={client.notes} />}
            </dl>
          </section>
        )}

        {client.id && !client.archivedAt && <ClientPortalAccess clientId={client.id} />}
      </div>

      <section className="client-properties" aria-labelledby="client-properties-title">
        <h3 id="client-properties-title">{translate("clients.linkedProperties")}</h3>

        {isLoadingProperties && (
          <p className="property-history-state">{translate("clients.propertiesLoading")}</p>
        )}

        {hasPropertiesError && (
          <p className="property-history-state property-history-state--error" role="alert">
            {translate("clients.propertiesError")}
          </p>
        )}

        {!isLoadingProperties && !hasPropertiesError && sortedProperties.length === 0 && (
          <p className="property-history-state">{translate("clients.noLinkedProperties")}</p>
        )}

        {!isLoadingProperties && !hasPropertiesError && sortedProperties.length > 0 && (
          <div className="client-properties__list">
            {sortedProperties.map((property) => {
              const propertyName = property.name || translate("properties.unnamed");
              const propertyStatus = property.active === false
                ? translate("common.inactive")
                : translate("common.active");

              return (
                <article key={property.id} className="client-property-card">
                  <div className="client-property-card__summary">
                    <strong>{propertyName}</strong>
                  </div>
                  <span className="status-badge">{propertyStatus}</span>
                  <div className="client-property-card__prices">
                    <span>
                      {translate("properties.defaultClientPrice")}: {hasValue(
                        property.defaultClientPrice,
                      )
                        ? formatPrice(property.defaultClientPrice, translate, language)
                        : "—"}
                    </span>
                    <span>
                      {translate("properties.defaultCleanerPrice")}: {hasValue(
                        property.defaultCleanerPrice,
                      )
                        ? formatPrice(property.defaultCleanerPrice, translate, language)
                        : "—"}
                    </span>
                  </div>
                  <button
                    className="button"
                    type="button"
                    onClick={() => onOpenProperty(property)}
                  >
                    {translate("clients.openProperty")}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </RecordPage>
  );
}

function toTitleCase(value) {
  return value.charAt(0) + value.slice(1).toLowerCase();
}

function ClientOperationalHistory({ history, hasError, onOpenJob, onViewAllUpcoming }) {
  const { translate } = useTranslation();
  const upcomingJobs = history?.upcomingJobs ?? (
    history?.upcomingJob ? [history.upcomingJob] : []
  );
  const displayedUpcomingJobs = upcomingJobs.slice(0, 3);
  const hasMoreUpcoming = Boolean(history?.hasMoreUpcoming) || upcomingJobs.length > 3;

  return (
    <div className="property-history client-history">
      <section className="property-history-section" aria-labelledby="client-upcoming-job-title">
        <h3 id="client-upcoming-job-title">{translate("clients.upcomingServices")}</h3>

        {!history && !hasError && (
          <p className="property-history-state">{translate("clients.historyLoading")}</p>
        )}

        {hasError && (
          <p className="property-history-state property-history-state--error" role="alert">
            {translate("clients.historyError")}
          </p>
        )}

        {history && displayedUpcomingJobs.length === 0 && (
          <p className="property-history-state">{translate("clients.noUpcomingService")}</p>
        )}

        {displayedUpcomingJobs.length > 0 && (
          <div className="property-history-list">
            {displayedUpcomingJobs.map((job) => (
              <ClientHistoryJob key={job.id} job={job} onOpen={onOpenJob} />
            ))}
          </div>
        )}

        {hasMoreUpcoming && (
          <button className="button" type="button" onClick={onViewAllUpcoming}>
            {translate("jobs.viewAllUpcoming")}
          </button>
        )}
      </section>

      <section className="property-history-section" aria-labelledby="client-recent-history-title">
        <h3 id="client-recent-history-title">{translate("clients.recentHistory")}</h3>

        {history && history.recentJobs.length === 0 && (
          <p className="property-history-state">{translate("clients.noRecentHistory")}</p>
        )}

        {history && history.recentJobs.length > 0 && (
          <div className="property-history-list">
            {history.recentJobs.map((job) => (
              <ClientHistoryJob key={job.id} job={job} onOpen={onOpenJob} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ClientHistoryJob({ job, onOpen }) {
  const { language, translate } = useTranslation();

  return (
    <RecordServiceRow
      job={job}
      lines={[
        job.propertyName || translate("properties.unnamed"),
        assignedCleanerSummary(job, {}, translate, translate("dashboard.notAssigned")),
      ]}
      amount={hasValue(job.clientPrice)
        && `${translate("jobs.clientPrice")}: ${formatPrice(job.clientPrice, translate, language)}`}
      onOpen={onOpen}
    />
  );
}
