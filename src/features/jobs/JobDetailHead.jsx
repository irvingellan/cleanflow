import { BackButton } from "../../components/UiPrimitives.jsx";
import { ServiceWhen } from "./ServiceWhen.jsx";

/** The head of Job Detail: back button, title, context and what needs attention. */
export function JobDetailHead({
  job,
  translate,
  language,
  onBack,
  isCompleted,
  completedAt,
  lifecyclePresentation,
  primaryIntent,
  focusIntentSection,
  issuesSectionRef,
  checklistSectionRef,
  chooseJobIntent,
}) {
  return (
    <div className="cf-job__head">
    <BackButton onClick={onBack} />

    <h2 id="job-detail-title" className="panel__title">
      {job.propertyName || translate("properties.unnamed")}
    </h2>

    <p className="job-detail__context">
      <ServiceWhen job={job} language={language} translate={translate} />
      <span>{job.clientName || translate("common.notProvided")}</span>
    </p>
    {isCompleted && <p className="job-detail__completion">
      {translate("jobs.completedTime")}: {completedAt || translate("common.notProvided")}
    </p>}
    {lifecyclePresentation.attention.length > 0 && <aside className="service-attention" aria-label={translate("dashboard.needsAttention")}>
      {lifecyclePresentation.attention.map((attention) => <div key={attention.kind}>
        <strong>{translate(attention.key, { count: attention.count })}</strong>
        {/* Review opens the same Run as the checklist primary; link controls and Issues are distinct targets. */}
        {(attention.kind !== "review" || primaryIntent?.intent !== "checklist") && <button className="button button--small" type="button" onClick={() => attention.kind === "issues"
          ? focusIntentSection(issuesSectionRef) : attention.kind === "stale-link"
            ? focusIntentSection(checklistSectionRef) : chooseJobIntent("checklist")}>
          {translate(attention.kind === "issues" ? "dashboard.reviewIssue"
            : attention.kind === "review" ? "jobs.intentReview" : "lifecycle.linkControls")} →
        </button>}
      </div>)}
    </aside>}
    </div>
  );
}
