import { useState } from "react";
import { bringIntoView } from "../../components/bringIntoView.js";
import { Icon } from "../../components/Icon.jsx";
import { ScrollToTopButton } from "../../components/ScrollToTopButton.jsx";
import { BackButton, DetailItem, StateCard } from "../../components/UiPrimitives.jsx";
import { formatDate, formatOperationalStatus } from "../../lib/presentation.js";
import { useTranslation } from "../../i18n/translations.js";
import { formatChecklistInventoryAnswer, withChecklistInventoryMessages } from "../../i18n/checklistInventoryMessages.js";
import { correctChecklistAnswer, getChecklistEvidence, setReportPhotoVisibility } from "./checklistRunService.js";
import { ChecklistAnswers, checklistLabel, isAnswered, needsRestock } from "./ChecklistAnswers.jsx";
import { ClientReportControls } from "./ClientReportControls.jsx";
import { ChecklistPhotoGrid } from "./ChecklistPhotoGrid.jsx";
import { serviceTypeLabel } from "../jobs/serviceTypeMessages.js";
import { withServiceTypeChecklistMessages } from "./serviceTypeChecklistMessages.js";

const attentionNameLimit = 6;

function formatRunCreatedAt(value, language) {
  if (!value) return null;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  return new Intl.DateTimeFormat(
    { en: "en-US", pt: "pt-BR", es: "es-ES" }[language] || "en-US",
    { dateStyle: "medium", timeStyle: "short" },
  ).format(date);
}

function assignedCleanerDisplayName(job, assignments, fallback) {
  const assignmentNames = (assignments || [])
    .filter((assignment) => assignment.isActive === true)
    .map((assignment) => assignment.cleanerNameSnapshot?.trim())
    .filter(Boolean);

  if (assignmentNames.length > 0) {
    return [...new Set(assignmentNames)].join(" · ");
  }

  return job.assignedCleanerName?.trim() || fallback;
}

function attentionSummary(checklistRun, translate) {
  const tasks = (checklistRun.sections || []).flatMap((section) => section.items || []);
  const inventoryItems = checklistRun.inventoryItems || [];
  const unanswered = (items, kind) => items.filter((item) => !isAnswered(item))
    .map((item) => ({ id: `${kind}-${item.id}`, label: checklistLabel(item, translate) }));

  return {
    taskCount: tasks.length,
    tasksDone: tasks.filter((item) => item.answer === "DONE").length,
    tasksNotApplicable: tasks.filter((item) => item.answer === "NOT_APPLICABLE").length,
    unansweredItems: [...unanswered(tasks, "checklist"), ...unanswered(inventoryItems, "inventory")],
    restockItems: inventoryItems.filter((item) => needsRestock(item, checklistRun.definitionVersion)).map((item) => ({
      id: item.id,
      label: checklistLabel(item, translate),
      answer: formatChecklistInventoryAnswer(translate, item.answer, item.quantity),
      isEmpty: item.answer !== "LOW",
    })),
  };
}

function AttentionName({ label, answer, isEmpty }) {
  return <li>{label}{answer && <> <strong data-tone={isEmpty ? "warning" : "attention"}>{answer}</strong></>}</li>;
}

function AttentionNames({ title, items, translate }) {
  // Never a line to open that holds a single name.
  const visibleCount = items.length > attentionNameLimit ? attentionNameLimit - 1 : items.length;
  const remainingItems = items.slice(visibleCount);
  return (
    <div className="checklist-run__attention-group">
      <h4>{title}</h4>
      <ul>{items.slice(0, visibleCount).map((item) => <AttentionName key={item.id} {...item} />)}</ul>
      {remainingItems.length > 0 && (
        <details className="checklist-run__fold">
          <summary>{translate("checklists.showMoreAttentionItems", { count: remainingItems.length })}<Icon name="chevronD" size={16} /></summary>
          <ul>{remainingItems.map((item) => <AttentionName key={item.id} {...item} />)}</ul>
        </details>
      )}
    </div>
  );
}

/** A number of the cleaning. It leads to its part of the page when there is something to see there. */
function RunNumber({ href, icon, label, value, needsAttention = false }) {
  const Tile = href ? "a" : "div";
  return (
    <Tile className={`checklist-run__number${needsAttention ? " is-attention" : ""}`} href={href}>
      <Icon name={icon} size={18} />
      <span>{label}</span>{" "}
      <strong data-numeric>{value}</strong>
    </Tile>
  );
}

/** Displays the server-projected manager summary, never a raw Property or Run. */
export function ChecklistRunDetail({
  job, checklistRun, isRefreshing = false, hasRefreshError = false, onRefresh, onBack,
  loadEvidence = getChecklistEvidence, assignments = [], onApproveAndComplete, onAbandonAndComplete, onApproved,
  onSubmitForReview, setPhotoVisibility = setReportPhotoVisibility, correctAnswer = correctChecklistAnswer,
}) {
  const { language, translate: baseTranslate } = useTranslation();
  const translate = withServiceTypeChecklistMessages(withChecklistInventoryMessages(baseTranslate, language), language);
  const createdAt = formatRunCreatedAt(checklistRun.createdAt, language);
  const requiredPhotoTypes = checklistRun.requiredPhotoTypes || [];
  const requiredPhotoCount = Number.isInteger(checklistRun.requiredPhotoCount)
    ? checklistRun.requiredPhotoCount
    : requiredPhotoTypes.length;
  const draft = checklistRun.draft;
  const lastSavedAt = formatRunCreatedAt(draft?.lastSavedAt, language);
  const readyForReviewAt = formatRunCreatedAt(checklistRun.readyForReviewAt, language);
  const abandonedAt = formatRunCreatedAt(checklistRun.abandonedAt, language);
  const isDraft = checklistRun.status === "DRAFT";
  const isReadyForReview = checklistRun.status === "READY_FOR_REVIEW";
  const isAbandoned = checklistRun.status === "ABANDONED";
  const isServiceCompleted = job.operationalStatus === "COMPLETED";
  const canApproveAndComplete = isReadyForReview
    && !isServiceCompleted
    && typeof onApproveAndComplete === "function";
  const canAbandonAndComplete = isDraft
    && !job.archivedAt
    && ["ASSIGNED", "IN_PROGRESS"].includes(job.operationalStatus)
    && typeof onAbandonAndComplete === "function";
  const [isCompletionConfirmationVisible, setIsCompletionConfirmationVisible] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [hasCompletionError, setHasCompletionError] = useState(false);
  const [isAbandonConfirmationVisible, setIsAbandonConfirmationVisible] = useState(false);
  const [isAbandoning, setIsAbandoning] = useState(false);
  const [hasAbandonError, setHasAbandonError] = useState(false);
  const evidence = checklistRun.evidence || [];
  const assignedCleanerName = assignedCleanerDisplayName(
    job,
    assignments,
    translate("dashboard.notAssigned"),
  );
  const attention = attentionSummary(checklistRun, translate);
  const issueNotes = draft?.issueNotes?.trim() || "";
  const generalNotes = draft?.generalNotes?.trim() || "";
  const hasCleanerNotes = Boolean(issueNotes || generalNotes);
  // Section 8: say exactly what keeps a draft from being sent for review.
  const missingRequiredPhoto = (checklistRun.sections || []).some((section) => (section.items || [])
    .some((item) => item.id === "living-belongings"))
    && !evidence.some((item) => item.requirementId === "living-belongings");
  const blockers = isDraft ? [
    ...attention.unansweredItems.map((item) => ({ id: item.id, label: item.label })),
    ...(missingRequiredPhoto ? [{ id: "photo", label: translate("checklists.blockerRequiredPhoto") }] : []),
  ] : [];
  const canSubmitForReview = isDraft && typeof onSubmitForReview === "function"
    && !job.archivedAt && ["ASSIGNED", "IN_PROGRESS"].includes(job.operationalStatus) && Number.isInteger(draft?.revision);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hiddenOverrides, setHiddenOverrides] = useState({});
  const [photoVisibilityError, setPhotoVisibilityError] = useState(false);
  const canCorrect = isReadyForReview && !job.archivedAt && typeof onRefresh === "function";

  async function saveCorrection(kind, itemId, answer) {
    await correctAnswer(job.id, kind, itemId, answer);
    await onRefresh();
  }

  // FB07: hiding keeps the evidence; the client report no longer shows it.
  async function togglePhotoInReport(item) {
    const hidden = !(hiddenOverrides[item.evidenceId] ?? item.hiddenFromReport === true);
    const reason = hidden ? window.prompt(translate("checklists.hidePhotoReason")) : "";
    if (hidden && reason === null) return;
    setPhotoVisibilityError(false);
    try {
      await setPhotoVisibility(job.id, item.evidenceId, hidden, (reason || "").slice(0, 300));
      setHiddenOverrides((current) => ({ ...current, [item.evidenceId]: hidden }));
    } catch {
      setPhotoVisibilityError(true);
    }
  }
  const [submitError, setSubmitError] = useState(null);

  async function submitForReview() {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmitForReview(draft.revision);
    } catch (error) {
      setSubmitError(error?.code === "functions/aborted" || error?.code === "aborted"
        ? "checklists.submitForReviewChanged" : "checklists.submitForReviewError");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function approveAndComplete() {
    setIsCompleting(true);
    setHasCompletionError(false);
    try {
      await onApproveAndComplete();
      setIsCompletionConfirmationVisible(false);
      // Opened straight from a notice: the review is done, so go back to where the manager was.
      onApproved?.();
    } catch {
      setHasCompletionError(true);
    } finally {
      setIsCompleting(false);
    }
  }

  async function abandonAndComplete() {
    setIsAbandoning(true);
    setHasAbandonError(false);
    try {
      await onAbandonAndComplete();
      setIsAbandonConfirmationVisible(false);
    } catch {
      setHasAbandonError(true);
    } finally {
      setIsAbandoning(false);
    }
  }

  const statusLabel = isReadyForReview && isServiceCompleted ? formatOperationalStatus(job.operationalStatus, translate)
    : translate(isDraft ? "checklists.draft"
      : isReadyForReview ? "checklists.readyForReview"
        : isAbandoned ? "checklists.abandoned" : "checklists.unknownRunState");
  const statusTone = isAbandoned ? "neutral" : isReadyForReview ? (isServiceCompleted ? "success" : "review") : "progress";
  // With an approval to give, the explanation sits beside its button.
  const explanation = [
    isDraft && "checklists.draftDescription",
    isDraft && (canAbandonAndComplete ? "checklists.draftCompletionGuidance" : "checklists.draftActionsUnavailable"),
    isAbandoned && "checklists.abandonedDescription",
    isAbandoned && "checklists.abandonedActionsUnavailable",
    isReadyForReview && !isServiceCompleted && !canApproveAndComplete && "checklists.readyForReviewDescription",
    !isDraft && !isReadyForReview && !isAbandoned && "checklists.unknownRunDescription",
  ].filter(Boolean);
  const hasAnswers = attention.taskCount > 0 || checklistRun.inventoryItems?.length > 0;
  // What a draft still misses is listed beside the button that sends it.
  const unansweredItems = canSubmitForReview ? [] : attention.unansweredItems;
  const needsAttention = attention.restockItems.length > 0 || unansweredItems.length > 0 || hasCleanerNotes;

  return (
    <section className="panel checklist-run" aria-labelledby="checklist-run-title">
      <BackButton onClick={onBack} />
      <header className="checklist-run__head">
        <h2 id="checklist-run-title" className="panel__title">
          {translate(canApproveAndComplete ? "checklists.reviewTitle" : "checklists.title")}
        </h2>
        <p className="checklist-run__property">
          {checklistRun.property?.name || job.propertyName || translate("properties.unnamed")}
        </p>
        <p className="job-detail__context">
          <span>
            <span className="visually-hidden">{translate("jobs.assignedCleaner")}: </span>
            <span>{assignedCleanerName}</span>
          </span>
          <span>{formatDate(checklistRun.serviceDate || job.scheduledDate, translate, language)}</span>
          <span>{serviceTypeLabel(language, checklistRun.serviceType)}</span>
        </p>
        <p className="checklist-run__status">
          <span className="status-badge" data-tone={statusTone}>{statusLabel}</span>
          {isDraft && lastSavedAt && <span><span>{translate("checklists.lastSavedAt")}</span>: {lastSavedAt}</span>}
          {isReadyForReview && readyForReviewAt && <span><span>{translate("checklists.sentForReviewAt")}</span>: {readyForReviewAt}</span>}
          {isAbandoned && abandonedAt && <span><span>{translate("checklists.abandonedAt")}</span>: {abandonedAt}</span>}
        </p>
        {onRefresh && (
          <button className="button button--small checklist-run__refresh" type="button" disabled={isRefreshing} onClick={onRefresh}>
            <Icon name="refresh" size={16} />
            <span>{isRefreshing ? translate("checklists.refreshingSavedProgress") : translate("checklists.refreshSavedProgress")}</span>
          </button>
        )}
      </header>
      {hasRefreshError && <StateCard message={translate("checklists.loadError")} status="alert" isError />}

      {explanation.length > 0 && (
        <div className="checklist-run__explanation" role="status">
          {explanation.map((key) => <p key={key}>{translate(key)}</p>)}
          {canAbandonAndComplete && <a href="#checklist-manager-actions">{translate("checklists.draftCompletion")}</a>}
        </div>
      )}

      {hasAnswers && (
        <nav className="checklist-run__numbers" aria-label={translate("checklists.onThisPage")}>
          <RunNumber icon="clipCheck" label={translate("checklists.numberTasks")} href="#checklist-run-answers"
            needsAttention={!isDraft && attention.tasksDone + attention.tasksNotApplicable < attention.taskCount}
            value={translate("clientReport.summaryTasksValue", {
              done: attention.tasksDone, total: attention.taskCount - attention.tasksNotApplicable,
            })} />
          <RunNumber icon="camera" label={translate("clientReport.summaryPhotos")} value={evidence.length}
            href={evidence.length > 0 ? "#checklist-run-photos" : undefined} />
          <RunNumber icon="package" label={translate("checklists.numberRestock")} value={attention.restockItems.length}
            needsAttention={attention.restockItems.length > 0} href="#checklist-run-attention" />
        </nav>
      )}

      <div className="checklist-run__columns">
        <div className="checklist-run__column">
          <section className={`checklist-run__section checklist-run__attention${needsAttention ? " has-items" : ""}`}
            id="checklist-run-attention" aria-labelledby="checklist-attention-title">
            <h3 id="checklist-attention-title">
              <Icon name={needsAttention ? "alert" : "checkCircle"} size={20} />
              {translate(needsAttention ? "dashboard.needsAttention" : "checklists.nothingNeedsAttention")}
            </h3>
            {hasCleanerNotes && (
              <div className="checklist-run__attention-group">
                <h4>{translate("checklists.cleanerNotes")}</h4>
                {issueNotes && <p><strong>{translate("checklists.issueNotes")}:</strong> {issueNotes}</p>}
                {generalNotes && <p><strong>{translate("checklists.generalNotes")}:</strong> {generalNotes}</p>}
              </div>
            )}
            {attention.restockItems.length > 0 && (
              <AttentionNames title={translate("checklists.restockItems")} items={attention.restockItems} translate={translate} />
            )}
            {unansweredItems.length > 0 && (
              <AttentionNames title={translate("checklists.unansweredItems")} items={unansweredItems} translate={translate} />
            )}
            {!hasCleanerNotes && <p className="checklist-run__quiet">{translate("checklists.noObservationsRecorded")}</p>}
          </section>

          {(evidence.length > 0 || requiredPhotoTypes.length > 0) && (
            <section className="checklist-run__section" id="checklist-run-photos" aria-labelledby="checklist-evidence-title">
              <div>
                <h3 id="checklist-evidence-title">{translate("clientReport.summaryPhotos")}</h3>
                {evidence.length > 0 && <p className="cf-block__subtitle">{translate("photoViewer.gridHint", { count: evidence.length })}</p>}
              </div>
              {requiredPhotoTypes.length > 0 && (
                <div className="checklist-run__required">
                  <h4>{translate("checklists.requiredPhotos")}</h4>
                  <ul>
                    {requiredPhotoTypes.map((photoType) => (
                      <li key={photoType.id}>
                        {photoType.label}
                        {photoType.maximum ? ` · ${translate("checklists.photoMaximum", { count: photoType.maximum })}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {photoVisibilityError && <p className="form-error" role="alert">{translate("checklists.photoVisibilityError")}</p>}
              {evidence.length > 0 && <ChecklistPhotoGrid
                jobId={job.id}
                evidence={evidence}
                loadEvidence={loadEvidence}
                translate={translate}
                isHidden={(item) => Boolean(item.evidenceId) && (hiddenOverrides[item.evidenceId] ?? item.hiddenFromReport === true)}
                onToggleReport={togglePhotoInReport}
                requirementLabel={(item) => (item.requirementId === "living-belongings"
                  ? translate("checklistPreview.livingBelongings")
                  : translate("checklists.additionalPhoto"))}
              />}
            </section>
          )}
        </div>

        <div className="checklist-run__column">
          {isDraft && draft && !hasAnswers && (
            <section className="checklist-run__section" aria-labelledby="checklist-draft-progress-title">
              <h3 id="checklist-draft-progress-title">{translate("checklists.draftProgress")}</h3>
              <dl className="detail-list checklist-run__details">
                <DetailItem
                  label={translate("checklists.title")}
                  value={translate("checklists.draftChecklistProgress", {
                    done: draft.progress?.checklist?.done || 0,
                    unanswered: draft.progress?.checklist?.unanswered || 0,
                  })}
                />
                <DetailItem
                  label={translate("checklists.inventoryCount")}
                  value={translate("checklists.draftInventoryProgress", {
                    answered: draft.progress?.inventory?.answered || 0,
                    restock: draft.progress?.inventory?.needsRestock || 0,
                  })}
                />
              </dl>
            </section>
          )}

          {hasAnswers && (
            <ChecklistAnswers checklistRun={checklistRun} translate={translate} onCorrect={canCorrect ? saveCorrection : undefined} />
          )}

          {checklistRun.cleanerInstructions && (
            <details className="checklist-run__section checklist-run__fold">
              <summary>
                <h3>{translate("checklists.cleanerInstructions")}</h3>
                <Icon name="chevronD" size={18} />
              </summary>
              <p className="cleaner-internal-notes">{checklistRun.cleanerInstructions}</p>
            </details>
          )}

          <div id="checklist-manager-actions" className="checklist-run__actions">
            {isReadyForReview && <ClientReportControls jobId={job.id} job={job} isMainAction={!canApproveAndComplete} />}

            {canSubmitForReview && (
              <section className="checklist-run__section checklist-run__submit" aria-labelledby="checklist-submit-title" data-testid="checklist-submit-for-review">
                <h3 id="checklist-submit-title">{translate("checklists.submitForReviewTitle")}</h3>
                {blockers.length === 0 ? <>
                  <p>{translate("checklists.submitForReviewReady")}</p>
                  <button className="button button--primary" type="button" disabled={isSubmitting} onClick={submitForReview}>
                    {translate(isSubmitting ? "checklists.submittingForReview" : "checklists.submitForReview")}
                  </button>
                </> : <>
                  <p>{translate("checklists.submitForReviewBlocked", { count: blockers.length })}</p>
                  <ul className="checklist-run__blockers">{blockers.map((item) => <li key={item.id}>{item.label}</li>)}</ul>
                </>}
                {submitError && <p className="form-error" role="alert">{translate(submitError)}</p>}
              </section>
            )}

            {canAbandonAndComplete && (
              <section className="checklist-run__section" aria-labelledby="checklist-abandon-title">
                <h3 id="checklist-abandon-title">{translate("checklists.draftCompletion")}</h3>
                {!isAbandonConfirmationVisible ? (
                  <button className="button" type="button" onClick={() => setIsAbandonConfirmationVisible(true)}>
                    {translate("checklists.abandonAndComplete")}
                  </button>
                ) : (
                  <div className="completion-confirmation" ref={bringIntoView}>
                    <p>{translate("checklists.abandonAndCompleteConfirmation")}</p>
                    <div className="button-row">
                      <button className="button" type="button" disabled={isAbandoning}
                        onClick={() => setIsAbandonConfirmationVisible(false)}>
                        {translate("common.cancel")}
                      </button>
                      <button className="button button--primary" type="button" disabled={isAbandoning}
                        onClick={abandonAndComplete}>
                        {isAbandoning ? translate("checklists.abandoningAndCompleting") : translate("checklists.abandonAndComplete")}
                      </button>
                    </div>
                  </div>
                )}
                {hasAbandonError && <p className="form-error" role="alert">{translate("checklists.abandonAndCompleteError")}</p>}
              </section>
            )}
          </div>
        </div>
      </div>

      {canApproveAndComplete && (
        <section className={`checklist-run__approval${isCompletionConfirmationVisible ? " is-confirming" : ""}`} aria-labelledby="checklist-approval-title">
          <div className="checklist-run__approval-text">
            <h3 id="checklist-approval-title">{translate("checklists.managerApproval")}</h3>
            <p>{translate(isCompletionConfirmationVisible ? "checklists.approveAndCompleteConfirmation" : "checklists.approvalHint")}</p>
          </div>
          <div className="button-row">
            {isCompletionConfirmationVisible && (
              <button className="button" type="button" disabled={isCompleting} onClick={() => setIsCompletionConfirmationVisible(false)}>
                {translate("common.cancel")}
              </button>
            )}
            <button className="button button--primary" type="button" disabled={isCompleting}
              onClick={(event) => {
                if (!isCompletionConfirmationVisible) setIsCompletionConfirmationVisible(true);
                // The confirmation takes the place of the first button: the second tap of a double tap is not an answer.
                else if (event.detail < 2) approveAndComplete();
              }}>
              {isCompleting ? translate("checklists.approvingAndCompleting") : translate("checklists.approveAndComplete")}
            </button>
          </div>
          {hasCompletionError && <p className="form-error" role="alert">{translate("checklists.approveAndCompleteError")}</p>}
        </section>
      )}

      <details className="checklist-run__fold checklist-run__technical-details">
        <summary>{translate("checklists.technicalDetails")}<Icon name="chevronD" size={16} /></summary>
        <dl className="detail-list checklist-run__details">
          <DetailItem
            label={translate("checklists.itemCount")}
            value={translate("checklists.itemCountValue", { count: checklistRun.checklistItemCount })}
          />
          <DetailItem
            label={translate("checklists.inventoryCount")}
            value={translate("checklists.inventoryCountValue", { count: checklistRun.inventoryItemCount })}
          />
          <DetailItem
            label={translate("checklists.requiredPhotos")}
            value={translate(requiredPhotoCount === 1 ? "checklists.requiredPhotosValueOne" : "checklists.requiredPhotosValue", {
              count: requiredPhotoCount,
            })}
          />
          {!isDraft && lastSavedAt && <DetailItem label={translate("checklists.lastSavedAt")} value={lastSavedAt} />}
          {createdAt && (
            <DetailItem label={translate("checklists.createdAt")} value={createdAt} />
          )}
          {draft && <DetailItem label={translate("checklists.draftRevision")} value={draft.revision || 0} />}
          <DetailItem
            label={translate("checklists.definitionVersion")}
            value={`v${checklistRun.definitionVersion || "?"}`}
          />
          <DetailItem label={translate("checklists.runId")} value={checklistRun.id} />
          <DetailItem label={translate("checklists.jobId")} value={checklistRun.jobId || job.id} />
          <DetailItem
            label={translate("checklists.propertyId")}
            value={checklistRun.property?.id || translate("common.notProvided")}
          />
        </dl>
      </details>
      <ScrollToTopButton />
    </section>
  );
}
