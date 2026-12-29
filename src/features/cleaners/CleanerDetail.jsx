import { useEffect, useMemo, useState } from "react";
import { RecordEditButton, RecordPage } from "../../components/RecordPage.jsx";
import { DetailItem } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { AvailabilityPanel } from "../availability/AvailabilityPanel.jsx";
import { availabilityMessage } from "../availability/availabilityMessages.js";
import { managerAvailabilityForCleaner } from "../availability/managerAvailabilityService.js";
import { localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { cleanerHistoryPay } from "../jobs/jobCompatibility.js";
import { getCleanerJobHistory } from "../jobs/jobService.js";
import { RecordServiceRow } from "../jobs/RecordServiceRow.jsx";
import {
  cleanerTeamTypeLabel,
  paymentMethodLabel,
  preferredLanguageLabel,
} from "./cleanerPresentation.js";
import { CleanerHubAccessPanel } from "./CleanerHubAccessPanel.jsx";

export function CleanerDetail({ cleaner, onBack, onEdit, onOpenJob, onSaveDataProvenance, onArchive, onRestore, canRestore }) {
  const { language, translate } = useTranslation();
  const availability = useMemo(() => managerAvailabilityForCleaner(cleaner.id), [cleaner.id]);
  const [history, setHistory] = useState(null);
  const [hasHistoryError, setHasHistoryError] = useState(false);
  const cleanerName = cleaner.name || translate("common.notProvided");

  useEffect(() => {
    let isCurrent = true;
    setHistory(null);
    setHasHistoryError(false);

    async function loadJobHistory() {
      try {
        const loadedHistory = await getCleanerJobHistory(cleaner.id);

        if (isCurrent) {
          setHistory(loadedHistory);
        }
      } catch {
        if (isCurrent) {
          setHasHistoryError(true);
        }
      }
    }

    loadJobHistory();

    return () => {
      isCurrent = false;
    };
  }, [cleaner.id]);

  return (
    <RecordPage
      titleId="cleaner-detail-title"
      title={cleanerName}
      record={cleaner}
      onBack={onBack}
      onSaveDataProvenance={onSaveDataProvenance}
      onArchive={onArchive}
      onRestore={onRestore}
      canRestore={canRestore}
      actions={<RecordEditButton primary label={translate("cleaners.edit", { cleaner: cleanerName })} onClick={onEdit} />}
      services={<CleanerOperationalHistory
        cleanerId={cleaner.id}
        history={history}
        hasError={hasHistoryError}
        onOpenJob={onOpenJob}
      />}
    >
      <div className="record-page__stack">
        <section className="record-card" aria-labelledby="cleaner-facts-title">
          <h3 id="cleaner-facts-title">{translate("cleaners.details")}</h3>
          <dl className="detail-list">
            <DetailItem label={translate("cleaners.phone")} value={cleaner.phone || translate("cleaners.noPhone")} />
            <DetailItem
              label={translate("cleaners.preferredLanguage")}
              value={preferredLanguageLabel(cleaner.preferredLanguage, translate)}
            />
          </dl>

          <h4>{translate("cleaners.operations")}</h4>
          <dl className="detail-list">
            <DetailItem
              label={translate("cleaners.cityOrRegion")}
              value={cleaner.cityOrRegion || translate("common.notProvided")}
            />
            <DetailItem
              label={translate("cleaners.teamType")}
              value={cleanerTeamTypeLabel(cleaner.teamType, translate)}
            />
          </dl>

          <h4>{translate("cleaners.payment")}</h4>
          <dl className="detail-list">
            <DetailItem
              label={translate("cleaners.preferredPaymentMethod")}
              value={paymentMethodLabel(cleaner.preferredPaymentMethod, translate)}
            />
            <DetailItem
              label={translate("cleaners.paymentContact")}
              value={cleaner.paymentContact || translate("common.notProvided")}
            />
          </dl>

          {cleaner.internalNotes && <>
            <h4>{translate("cleaners.internalNotes")}</h4>
            <p className="record-card__note">{cleaner.internalNotes}</p>
          </>}
        </section>
      </div>

      <div className="record-page__stack">
        <AvailabilityPanel
          entries={hasHistoryError ? [] : history?.upcomingJobs.map(job => ({
            jobId: job.id, kind: "ASSIGNED", jobStatus: job.operationalStatus,
            scheduledDate: job.scheduledDate, scheduledStart: job.scheduledStart, propertyName: job.propertyName,
          }))}
          onOpenJob={id => onOpenJob?.(history.upcomingJobs.find(job => job.id === id))}
          key={cleaner.id}
          service={availability}
          language={language}
          title={availabilityMessage(language, "managerTitle")}
          today={localDateKey()}
        />
        <CleanerHubAccessPanel cleaner={cleaner} />
      </div>
    </RecordPage>
  );
}

function CleanerOperationalHistory({ cleanerId, history, hasError, onOpenJob }) {
  const { translate } = useTranslation();

  return (
    <div className="property-history">
      <section className="property-history-section" aria-labelledby="cleaner-upcoming-services-title">
        <h3 id="cleaner-upcoming-services-title">{translate("cleaners.upcomingServices")}</h3>
        <p className="property-history-state">{translate("cleaners.upcomingMirrorsHub")}</p>

        {!history && !hasError && (
          <p className="property-history-state">{translate("cleaners.historyLoading")}</p>
        )}

        {hasError && (
          <p className="property-history-state property-history-state--error" role="alert">
            {translate("cleaners.historyError")}
          </p>
        )}

        {history && history.upcomingJobs.length === 0 && (
          <p className="property-history-state">{translate("cleaners.noUpcomingServices")}</p>
        )}

        {history && history.upcomingJobs.length > 0 && (
          <div className="property-history-list">
            {history.upcomingJobs.map((job) => (
              <CleanerHistoryJob key={job.id} cleanerId={cleanerId} job={job} usualStatus="ASSIGNED" onOpen={onOpenJob} />
            ))}
          </div>
        )}
      </section>

      <section className="property-history-section" aria-labelledby="cleaner-recent-history-title">
        <h3 id="cleaner-recent-history-title">{translate("cleaners.recentHistory")}</h3>

        {history && history.recentJobs.length === 0 && (
          <p className="property-history-state">{translate("cleaners.noRecentHistory")}</p>
        )}

        {history && history.recentJobs.length > 0 && (
          <div className="property-history-list">
            {history.recentJobs.map((job) => (
              <CleanerHistoryJob key={job.id} cleanerId={cleanerId} job={job} usualStatus="COMPLETED" onOpen={onOpenJob} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function CleanerHistoryJob({ job, cleanerId, usualStatus, onOpen }) {
  const { translate } = useTranslation();

  return (
    <RecordServiceRow
      job={job}
      who={[job.propertyName || translate("properties.unnamed")]}
      amount={cleanerHistoryPay(job, cleanerId)}
      amountLabel={translate("jobs.cleanerPayout")}
      isAmountObvious
      usualStatus={usualStatus}
      onOpen={onOpen}
    />
  );
}
