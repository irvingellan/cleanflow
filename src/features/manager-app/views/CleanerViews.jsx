import { useRef } from "react";
import { CleanerDetail } from "../../cleaners/CleanerDetail.jsx";
import { CleanerDirectory } from "../../cleaners/CleanerDirectory.jsx";
import { CleanerProfileForm, CleanerProfileSuccess } from "../../cleaners/CleanerProfileForm.jsx";
import { CleanerAgendaView } from "../../cleaner-agenda/CleanerAgendaView.jsx";
import { CleanerAlertsView } from "../../cleaner-alerts/CleanerAlertsView.jsx";
import { useCleanerDirectoryActivity } from "../../cleaners/useCleanerDirectoryActivity.js";
import { PullToRefresh } from "../PullToRefresh.jsx";

/** The cleaner screens of the manager application: list, agenda, alerts, detail, create, edit and saved. */
export function CleanerViews({
  view,
  directoryCleaners,
  isLoadingDirectoryCleaners,
  hasDirectoryCleanersError,
  isRefreshingDirectoryCleaners,
  retryCleaners,
  openCleaner,
  showNewCleaner,
  canManageExcludedRecords,
  showExcludedRecords,
  setShowExcludedRecords,
  showCleanerAgenda,
  showCleanerAlerts,
  showCleaners,
  openCleanerAgendaJob,
  selectedCleaner,
  showEditCleaner,
  openCleanerJob,
  saveCleanerDataProvenance,
  archiveCleanerRecord,
  restoreCleanerRecord,
  saveCleaner,
  setView,
  isStillOpen,
  showCleanerDetail,
  savedCleaner,
}) {
  // The uid-keyed manager access boundary discards this memory on sign-out or account change.
  const copiedSchedules = useRef(new Map());
  const directoryActivity = useCleanerDirectoryActivity(view === "cleaner-list");

  async function saveCleanerForm(cleaner, values) {
    await saveCleaner(cleaner, values);
    if (isStillOpen()) setView("cleaner-success");
  }

  return (
    <>
      {view === "cleaner-list" && <PullToRefresh onRefresh={retryCleaners} isRefreshing={isRefreshingDirectoryCleaners} />}
      {view === "cleaner-list" && (
        <CleanerDirectory
          cleaners={directoryCleaners}
          isLoading={isLoadingDirectoryCleaners}
          hasError={hasDirectoryCleanersError}
          onRetry={retryCleaners}
          onSelect={openCleaner}
          onCreate={showNewCleaner}
          canManageExcluded={canManageExcludedRecords}
          showExcluded={showExcludedRecords}
          onToggleExcluded={() => setShowExcludedRecords((current) => !current)}
          onAgenda={showCleanerAgenda}
          onAlerts={showCleanerAlerts}
          activity={directoryActivity}
        />
      )}

      {view === "cleaner-agenda" && <CleanerAgendaView onBack={showCleaners} onOpenJob={openCleanerAgendaJob} copiedSchedules={copiedSchedules.current} />}

      {view === "cleaner-alerts" && <CleanerAlertsView onBack={showCleaners} onOpenCleaner={openCleaner} />}

      {view === "cleaner-detail" && selectedCleaner && (
        <CleanerDetail
          cleaner={selectedCleaner}
          onBack={showCleaners}
          onEdit={showEditCleaner}
          onOpenJob={openCleanerJob}
          onSaveDataProvenance={(dataProvenance) =>
            saveCleanerDataProvenance(selectedCleaner, dataProvenance)
          }
          canRestore={canManageExcludedRecords}
          onArchive={async () => { await archiveCleanerRecord(selectedCleaner); if (isStillOpen()) showCleaners(); }}
          onRestore={() => restoreCleanerRecord(selectedCleaner)}
        />
      )}

      {view === "cleaner-create" && (
        <CleanerProfileForm
          key="new-cleaner"
          onBack={showCleaners}
          onSave={saveCleanerForm}
        />
      )}

      {view === "cleaner-edit" && selectedCleaner && (
        <CleanerProfileForm
          key={selectedCleaner.id}
          cleaner={selectedCleaner}
          onBack={showCleanerDetail}
          onSave={saveCleanerForm}
        />
      )}

      {view === "cleaner-success" && savedCleaner && (
        <CleanerProfileSuccess
          cleaner={savedCleaner}
          onBack={savedCleaner.wasCreated ? showCleaners : showCleanerDetail}
          backLabel={
            savedCleaner.wasCreated
              ? "cleaners.backToDirectory"
              : "cleaners.backToDetail"
          }
        />
      )}
    </>
  );
}
