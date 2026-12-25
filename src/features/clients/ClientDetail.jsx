import { Icon } from "../../components/Icon.jsx";
import { RecordEditButton, RecordPage } from "../../components/RecordPage.jsx";
import { DetailItem } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { hasValue } from "../../lib/presentation.js";
import { useCleanerNames } from "../cleaners/useCleanerNames.js";
import { ClientPortalAccess } from "../client-portal/ClientPortalAccess.jsx";
import { cleanerBesideStatus } from "../jobs/assignmentPresentation.js";
import { RecordServiceRow } from "../jobs/RecordServiceRow.jsx";
import { formatCleanerRate, formatPricingRate, pricingMessage } from "../pricing/pricingMessages.js";
import { resolveJobPricing } from "../pricing/pricingModel.js";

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
  onOpenStatement,
  onViewAllUpcoming,
  onSaveDataProvenance,
  onArchive,
  onRestore,
  canRestore,
}) {
  const { translate } = useTranslation();
  const clientName = client.name || translate("common.notProvided");
  const sortedProperties = [...properties].sort((firstProperty, secondProperty) =>
    (firstProperty.name || "").localeCompare(secondProperty.name || ""),
  );

  const hasContact = client.email || client.phone || client.whatsapp
    || client.preferredCommunicationChannel || client.notes;

  return (
    <RecordPage
      titleId="client-detail-title"
      title={clientName}
      record={client}
      onBack={onBack}
      onSaveDataProvenance={onSaveDataProvenance}
      onArchive={onArchive}
      onRestore={onRestore}
      canRestore={canRestore}
      actions={<>
        <RecordEditButton label={translate("clients.edit", { client: clientName })} onClick={onEdit} />
        <button className="button" type="button" onClick={onOpenStatement}>{translate("clientStatement.open")}</button>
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
              {client.email && <DetailItem isWide label={translate("clients.email")} value={client.email} />}
              {client.phone && <DetailItem label={translate("clients.phone")} value={client.phone} />}
              {client.whatsapp && <DetailItem label={translate("clients.whatsapp")} value={client.whatsapp} />}
              {client.preferredCommunicationChannel && (
                <DetailItem
                  label={translate("clients.preferredCommunicationChannel")}
                  value={translate(`clients.communication${toTitleCase(client.preferredCommunicationChannel)}`)}
                />
              )}
              {client.notes && <DetailItem isWide label={translate("clients.notes")} value={client.notes} />}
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
            {sortedProperties.map((property) => (
              <ClientProperty key={property.id} property={property} onOpen={onOpenProperty} />
            ))}
          </div>
        )}
      </section>
    </RecordPage>
  );
}

function ClientProperty({ property, onOpen }) {
  const { language, translate } = useTranslation();
  const standard = resolveJobPricing({}, { property, cleanerCount: null }); // the price that applies, not the default it may have replaced
  const prices = [["client", formatPricingRate], ["cleaner", formatCleanerRate]].filter(([side]) => standard[side].state === "ready");

  return (
    <button className="record-service" type="button" onClick={() => onOpen(property)}>
      <strong className="record-service__when">{property.name || translate("properties.unnamed")}</strong>{" "}
      {property.active === false && <span className="status-badge">{translate("common.inactive")}</span>}{" "}
      {prices.length > 0 && (
        <span className="record-service__detail record-service__detail--lines">
          {prices.map(([side, format]) => (
            <span key={side}>{pricingMessage(language, side)}: <b>{format(standard[side], language, translate)}</b></span>
          ))}
        </span>
      )}
      <Icon name="chevronR" size={18} className="record-service__open" />
    </button>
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
  const cleanerNames = useCleanerNames([...displayedUpcomingJobs, ...(history?.recentJobs ?? [])]);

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
              <ClientHistoryJob key={job.id} job={job} cleanerNames={cleanerNames} onOpen={onOpenJob} />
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
              <ClientHistoryJob key={job.id} job={job} cleanerNames={cleanerNames} usualStatus="COMPLETED" onOpen={onOpenJob} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ClientHistoryJob({ job, cleanerNames, usualStatus, onOpen }) {
  const { translate } = useTranslation();

  return (
    <RecordServiceRow
      job={job}
      who={[
        job.propertyName || translate("properties.unnamed"),
        cleanerNames && cleanerBesideStatus(job, cleanerNames, translate),
      ]}
      amount={hasValue(job.clientPrice) ? job.clientPrice : null}
      amountLabel={translate("jobs.clientPrice")}
      isAmountObvious
      usualStatus={usualStatus}
      onOpen={onOpen}
    />
  );
}
