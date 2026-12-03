import { useEffect, useState } from "react";
import { RecordEditButton, RecordPage, RecordServiceRow } from "../../components/RecordPage.jsx";
import { DetailItem } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { assignedCleanerSummary } from "../jobs/assignmentPresentation.js";
import {
  formatPrice,
  hasValue,
} from "../../lib/presentation.js";
import { getPropertyJobHistory } from "../jobs/jobService.js";
import { PropertyChecklistEditor } from "./PropertyChecklistEditor.jsx";
import { PropertyCleanerAccess } from "./PropertyCleanerAccess.jsx";
import { PropertyServiceRates } from "./PropertyServiceRates.jsx";

export function PropertyDetail({
  property,
  onBack,
  onCreateCleaning,
  onEdit,
  onOpenJob,
  onLinkClient,
  onSaveDataProvenance,
  onArchive,
  onRestore,
  canRestore,
  onViewAllUpcoming,
  onSaveChecklistSettings,
  onSaveCleanerAccess,
}) {
  const { language, translate } = useTranslation();
  const propertyName = property.name || translate("properties.unnamed");
  const clientName = property.clientName || translate("common.notProvided");
  let activeStatus = translate("common.notProvided");

  if (property.active === true) {
    activeStatus = translate("common.active");
  }

  if (property.active === false) {
    activeStatus = translate("common.inactive");
  }

  return (
    <RecordPage
      titleId="property-detail-title"
      title={propertyName}
      status={activeStatus}
      isActive={property.active === true}
      record={property}
      onBack={onBack}
      onSaveDataProvenance={onSaveDataProvenance}
      onArchive={onArchive}
      onRestore={onRestore}
      canRestore={canRestore}
      actions={<>
        <RecordEditButton label={translate("properties.edit", { property: propertyName })} onClick={onEdit} />
        <button className="button" type="button" onClick={onLinkClient}>
          {translate(property.clientId ? "properties.changeClient" : "properties.linkClient")}
        </button>
        <button className="button button--primary" type="button" onClick={onCreateCleaning}>
          {translate("properties.createCleaning")}
        </button>
      </>}
      services={<PropertyOperationalHistory
        propertyId={property.id}
        onOpenJob={onOpenJob}
        onViewAllUpcoming={onViewAllUpcoming}
      />}
    >
      <div className="record-page__stack">
        <section className="record-card" aria-labelledby="property-facts-title">
          <h3 id="property-facts-title">{translate("properties.details")}</h3>
          <dl className="detail-list">
            <DetailItem label={translate("common.client")} value={clientName} />
            {property.address && <DetailItem label={translate("properties.address")} value={property.address} />}
            {property.defaultClientPrice !== undefined && (
              <DetailItem
                label={translate("properties.defaultClientPrice")}
                value={formatPrice(property.defaultClientPrice, translate, language)}
              />
            )}
            {property.defaultCleanerPrice !== undefined && (
              <DetailItem
                label={translate("properties.defaultCleanerPrice")}
                value={formatPrice(property.defaultCleanerPrice, translate, language)}
              />
            )}
          </dl>
        </section>

        {(property.garageParking || property.cleanerInstructions || property.additionalNotes) && (
          <section className="record-card record-card--text" aria-labelledby="property-cleaner-info-title">
            <h3 id="property-cleaner-info-title">{translate("properties.cleanerInformation")}</h3>
            <dl className="detail-list">
              {property.garageParking && (
                <DetailItem label={translate("properties.garageParking")} value={property.garageParking} />
              )}
              {property.cleanerInstructions && (
                <DetailItem label={translate("properties.cleanerInstructions")} value={property.cleanerInstructions} />
              )}
              {property.additionalNotes && (
                <DetailItem label={translate("properties.additionalNotes")} value={property.additionalNotes} />
              )}
            </dl>
          </section>
        )}

        {(property.keyCodeInfo || property.accessInstructions) && (
          <section className="record-card record-card--text" aria-labelledby="property-access-info-title">
            <h3 id="property-access-info-title">{translate("properties.accessInformation")}</h3>
            <dl className="detail-list">
              {property.keyCodeInfo && (
                <DetailItem label={translate("properties.keyCodeInfo")} value={property.keyCodeInfo} />
              )}
              {property.accessInstructions && (
                <DetailItem label={translate("properties.accessInstructions")} value={property.accessInstructions} />
              )}
            </dl>
          </section>
        )}
      </div>

      <div className="record-page__stack">
        <PropertyServiceRates property={property} />
        {onSaveCleanerAccess && <PropertyCleanerAccess property={property} onSave={onSaveCleanerAccess} />}
        {onSaveChecklistSettings && <PropertyChecklistEditor property={property} onSave={onSaveChecklistSettings} />}
      </div>
    </RecordPage>
  );
}

function PropertyOperationalHistory({ propertyId, onOpenJob, onViewAllUpcoming }) {
  const { translate } = useTranslation();
  const [history, setHistory] = useState(null);
  const [hasHistoryError, setHasHistoryError] = useState(false);
  const upcomingJobs = history?.upcomingJobs ?? (
    history?.upcomingJob ? [history.upcomingJob] : []
  );
  const hasMoreUpcoming = Boolean(history?.hasMoreUpcoming);

  useEffect(() => {
    let isCurrent = true;

    async function loadHistory() {
      setHistory(null);
      setHasHistoryError(false);

      try {
        const loadedHistory = await getPropertyJobHistory(propertyId);

        if (isCurrent) {
          setHistory(loadedHistory);
        }
      } catch {
        if (isCurrent) {
          setHasHistoryError(true);
        }
      }
    }

    loadHistory();

    return () => {
      isCurrent = false;
    };
  }, [propertyId]);

  return (
    <div className="property-history">
      <section className="property-history-section" aria-labelledby="property-upcoming-job-title">
        <h3 id="property-upcoming-job-title">{translate("properties.upcomingServices")}</h3>

        {!history && !hasHistoryError && (
          <p className="property-history-state">{translate("properties.historyLoading")}</p>
        )}

        {hasHistoryError && (
          <p className="property-history-state property-history-state--error" role="alert">
            {translate("properties.historyError")}
          </p>
        )}

        {history && upcomingJobs.length === 0 && (
          <p className="property-history-state">{translate("properties.noUpcomingService")}</p>
        )}

        {upcomingJobs.length > 0 && (
          <div className="property-history-list">
            {upcomingJobs.map((job) => (
              <PropertyHistoryJob key={job.id} job={job} onOpen={onOpenJob} />
            ))}
          </div>
        )}

        {hasMoreUpcoming && (
          <button className="button" type="button" onClick={onViewAllUpcoming}>
            {translate("jobs.viewAllUpcoming")}
          </button>
        )}
      </section>

      <section className="property-history-section" aria-labelledby="property-cleaning-history-title">
        <h3 id="property-cleaning-history-title">{translate("properties.cleaningHistory")}</h3>

        {history && history.recentJobs.length === 0 && (
          <p className="property-history-state">{translate("properties.noCleaningHistory")}</p>
        )}

        {history && history.recentJobs.length > 0 && (
          <div className="property-history-list">
            {history.recentJobs.map((job) => (
              <PropertyHistoryJob key={job.id} job={job} onOpen={onOpenJob} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function PropertyHistoryJob({ job, onOpen }) {
  const { language, translate } = useTranslation();

  return (
    <RecordServiceRow
      job={job}
      lines={[assignedCleanerSummary(job, {}, translate, translate("dashboard.notAssigned"))]}
      amount={hasValue(job.cleanerPayout) && job.hasPayAdjustments !== true
        && `${translate("jobs.cleanerPayout")}: ${formatPrice(job.cleanerPayout, translate, language)}`}
      onOpen={onOpen}
    />
  );
}
