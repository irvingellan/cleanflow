import { PropertyDetail } from "../../properties/PropertyDetail.jsx";
import { PropertyDirectory } from "../../properties/PropertyDirectory.jsx";
import { PropertyClientLinkForm, PropertyEditForm, PropertyForm } from "../../properties/PropertyForm.jsx";
import { PastePropertiesPage } from "../../property-paste/PastePropertiesPage.jsx";
import { usePastedProperties } from "../../property-paste/usePastedProperties.js";
import { PullToRefresh } from "../PullToRefresh.jsx";

/** The property screens of the manager application: list, create, pasted list, detail, edit and client link. */
export function PropertyViews({
  view,
  properties,
  isLoadingProperties,
  isRefreshingProperties,
  hasPropertyError,
  retryProperties,
  recordServices,
  openProperty,
  showNewProperty,
  showPasteProperties,
  saveClient,
  archiveClientRecord,
  canManageExcludedRecords,
  showExcludedRecords,
  setShowExcludedRecords,
  propertyDetailOrigin,
  selectedClient,
  returnToClientDetail,
  showProperties,
  saveProperty,
  clearProperty,
  setView,
  isStillOpen,
  selectProperty,
  selectedProperty,
  showEditProperty,
  openPropertyJob,
  showPropertyClientLink,
  savePropertyDataProvenance,
  archivePropertyRecord,
  restorePropertyRecord,
  showJobsForProperty,
  savePropertyChecklistSettings,
  savePropertyCleanerAccess,
  savePropertyEdit,
  linkClient,
}) {
  const pastedProperties = usePastedProperties({
    isOpen: view === "paste-properties", properties, onSaveProperty: saveProperty, onSaveClient: saveClient,
    onArchiveProperty: archivePropertyRecord, onArchiveClient: archiveClientRecord,
  });

  return (
    <>
      {view === "property-list" && <PullToRefresh onRefresh={() => { retryProperties(); recordServices.refresh(); }} isRefreshing={isRefreshingProperties} />}
      {view === "property-list" && (
        <PropertyDirectory
          properties={properties}
          isLoading={isLoadingProperties}
          hasError={hasPropertyError}
          onRetry={retryProperties}
          onSelect={openProperty}
          services={recordServices.services}
          onCreate={showNewProperty}
          onPasteList={showPasteProperties}
          canManageExcluded={canManageExcludedRecords}
          showExcluded={showExcludedRecords}
          onToggleExcluded={() => setShowExcludedRecords((current) => !current)}
        />
      )}

      {view === "paste-properties" && (
        <PastePropertiesPage
          list={pastedProperties}
          hasProperties={properties.length > 0}
          isLoadingProperties={isLoadingProperties}
          hasPropertyError={hasPropertyError}
          onRetryProperties={retryProperties}
          onBack={showProperties}
          onSeeProperties={showProperties}
        />
      )}

      {view === "property-create" && (
        <PropertyForm
          onPasteList={showPasteProperties}
          preselectedClient={
            propertyDetailOrigin === "client" ? selectedClient : null
          }
          onBack={
            propertyDetailOrigin === "client" ? returnToClientDetail : showProperties
          }
          onSaved={async (values) => {
            const property = await saveProperty(values);
            if (!isStillOpen()) return;
            if (propertyDetailOrigin === "client") {
              clearProperty();
              setView("client-detail");
            } else {
              selectProperty(property);
              setView("property-detail");
            }
          }}
        />
      )}

      {view === "property-detail" && selectedProperty && (
        <PropertyDetail
          property={selectedProperty}
          onBack={
            propertyDetailOrigin === "client" ? returnToClientDetail : showProperties
          }
          onCreateCleaning={() => setView("create-cleaning")}
          onEdit={showEditProperty}
          onOpenJob={openPropertyJob}
          onLinkClient={showPropertyClientLink}
          onSaveDataProvenance={(dataProvenance) =>
            savePropertyDataProvenance(selectedProperty, dataProvenance)
          }
          canRestore={canManageExcludedRecords}
          onArchive={async () => { await archivePropertyRecord(selectedProperty); if (isStillOpen()) showProperties(); }}
          onRestore={() => restorePropertyRecord(selectedProperty)}
          onViewAllUpcoming={() => showJobsForProperty(selectedProperty)}
          onSaveChecklistSettings={(settings) => savePropertyChecklistSettings(selectedProperty, settings)}
          onSaveCleanerAccess={(access) => savePropertyCleanerAccess(selectedProperty, access)}
        />
      )}

      {view === "property-edit" && selectedProperty && (
        <PropertyEditForm
          property={selectedProperty}
          onBack={() => setView("property-detail")}
          onSaved={(values) => savePropertyEdit(selectedProperty, values)}
        />
      )}

      {view === "property-link-client" && selectedProperty && (
        <PropertyClientLinkForm
          property={selectedProperty}
          onBack={() => setView("property-detail")}
          onLinked={async (client) => {
            await linkClient(selectedProperty, client);
            if (isStillOpen()) setView("property-detail");
          }}
        />
      )}
    </>
  );
}
