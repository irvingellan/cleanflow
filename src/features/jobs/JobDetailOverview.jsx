import { ChecklistProgressSummary } from "./ChecklistProgressSummary.jsx";
import { ServiceLifecycleRail } from "./ServiceLifecycleRail.jsx";

/** Where the service stands: stage, cleaner and saved checklist. It follows the next step on phones and sits beside it on wide screens. */
export function JobDetailOverview({
  job,
  translate,
  lifecyclePresentation,
  isLoadingCleanerNames,
  summaryCleanerNames,
  onOpenSavedChecklist,
}) {
  function cleanerSummary() {
    if (summaryCleanerNames.length === 0) return job.assignedCleanerName || translate("dashboard.notAssigned");
    return isLoadingCleanerNames ? translate("offers.loadingCleaners") : summaryCleanerNames.join(", ");
  }

  return (
    <div className="cf-job__overview">
      <ServiceLifecycleRail lifecycle={lifecyclePresentation.lifecycle} />
      <div className="service-cleaner-summary">
        <span>{translate("common.cleaner")}</span>
        <strong>{cleanerSummary()}</strong>
      </div>
      <ChecklistProgressSummary checklist={lifecyclePresentation.checklist} onOpen={onOpenSavedChecklist} />
    </div>
  );
}
