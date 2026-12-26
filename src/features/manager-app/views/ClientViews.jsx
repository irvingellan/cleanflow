import { ClientDetail } from "../../clients/ClientDetail.jsx";
import { ClientDirectory } from "../../clients/ClientDirectory.jsx";
import { ClientForm } from "../../clients/ClientForm.jsx";
import { PullToRefresh } from "../PullToRefresh.jsx";

/** The client screens of the manager application: list, detail, edit and create. */
export function ClientViews({
  view,
  clients,
  isLoadingClients,
  hasClientsError,
  isRefreshingClients,
  retryClients,
  properties,
  recordServices,
  showNewClient,
  openClient,
  canManageExcludedRecords,
  showExcludedRecords,
  setShowExcludedRecords,
  selectedClient,
  clientProperties,
  isLoadingClientProperties,
  hasClientPropertiesError,
  clientJobHistory,
  hasClientJobHistoryError,
  showClients,
  openClientProperty,
  showNewPropertyForClient,
  showEditClient,
  openClientStatement,
  openClientJob,
  saveClientDataProvenance,
  archiveClientRecord,
  restoreClientRecord,
  showJobsForClient,
  setView,
  isStillOpen,
  saveClientEdit,
  saveClient,
}) {
  return (
    <>
      {view === "client-list" && <PullToRefresh onRefresh={() => { retryClients(); recordServices.refresh(); }} isRefreshing={isRefreshingClients} />}
      {view === "client-list" && (
        <ClientDirectory
          clients={clients}
          isLoading={isLoadingClients}
          hasError={hasClientsError}
          onRetry={retryClients}
          onCreate={showNewClient}
          onSelect={openClient}
          properties={properties}
          services={recordServices.services}
          canManageExcluded={canManageExcludedRecords}
          showExcluded={showExcludedRecords}
          onToggleExcluded={() => setShowExcludedRecords((current) => !current)}
        />
      )}

      {view === "client-detail" && selectedClient && (
        <ClientDetail
          client={selectedClient}
          properties={clientProperties}
          isLoadingProperties={isLoadingClientProperties}
          hasPropertiesError={hasClientPropertiesError}
          jobHistory={clientJobHistory}
          hasJobHistoryError={hasClientJobHistoryError}
          onBack={showClients}
          onOpenProperty={openClientProperty}
          onCreateProperty={showNewPropertyForClient}
          onEdit={showEditClient}
          onOpenStatement={openClientStatement}
          onOpenJob={openClientJob}
          onSaveDataProvenance={(dataProvenance) =>
            saveClientDataProvenance(selectedClient, dataProvenance)
          }
          canRestore={canManageExcludedRecords}
          onArchive={async () => { await archiveClientRecord(selectedClient); if (isStillOpen()) showClients(); }}
          onRestore={() => restoreClientRecord(selectedClient)}
          onViewAllUpcoming={() => showJobsForClient(selectedClient)}
        />
      )}

      {view === "client-edit" && selectedClient && (
        <ClientForm
          client={selectedClient}
          onBack={() => setView("client-detail")}
          onSaved={(values) => saveClientEdit(selectedClient, values)}
        />
      )}

      {view === "client-create" && (
        <ClientForm
          onBack={showClients}
          onSaved={async (values) => {
            await saveClient(values);
            if (isStillOpen()) setView("client-list");
          }}
        />
      )}
    </>
  );
}
