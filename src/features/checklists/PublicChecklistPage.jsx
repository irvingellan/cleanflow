import { BrandMark } from "../../components/BrandMark.jsx";
import { Icon } from "../../components/Icon.jsx";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  checklistInventoryLevels,
  supportsChecklistInventoryQuantity,
  validChecklistInventoryQuantity,
} from "../../../functions/src/checklistInventory.js";
import { ScrollToTopButton } from "../../components/ScrollToTopButton.jsx";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { withChecklistInventoryMessages } from "../../i18n/checklistInventoryMessages.js";
import { languageTag, phoneLanguage, usePublicTranslation } from "../../i18n/translations.js";
import { formatCreatedAt, formatDate, formatServiceTime } from "../../lib/presentation.js";
import { serviceTypeLabel } from "../jobs/serviceTypeMessages.js";
import { checklistDefinitionText, withServiceTypeChecklistMessages } from "./serviceTypeChecklistMessages.js";
import { checklistSaveStates, usePublicChecklistDraft } from "./usePublicChecklistDraft.js";
import { useChecklistPhotoGallery } from "./useChecklistPhotoGallery.js";
import { ChecklistPhotoGallery } from "./ChecklistPhotoGallery.jsx";
import { DemoSamplePhotoButton } from "../demo/DemoSamplePhoto.jsx";
import { LanguagePicker } from "./LanguagePicker.jsx";
import {
  publicChecklistEvidenceUrl,
  uploadPublicChecklistEvidence,
} from "./checklistCapabilityService.js";
import {
  buildPublicChecklistLoadDiagnostic,
  getPublicChecklistSessionId,
  publicChecklistClientClass,
  recordPublicChecklistLoadDiagnostic,
} from "./publicChecklistLoadDiagnostics.js";

const errorKeys = {
  checklist_not_found: "checklists.publicUnavailable",
  checklist_unavailable: "checklists.publicUnavailable",
  checklist_request_failed: "checklists.publicLoadFailed",
};

const saveStateKeys = {
  [checklistSaveStates.SAVED]: "checklists.saveStateSaved",
  [checklistSaveStates.SAVING]: "checklists.saveStateSaving",
  [checklistSaveStates.OFFLINE_PENDING]: "checklists.saveStateOfflinePending",
  [checklistSaveStates.CONFLICT]: "checklists.saveStateConflict",
  [checklistSaveStates.UNAVAILABLE]: "checklists.saveStateUnavailable",
  [checklistSaveStates.RETRY]: "checklists.saveStateRetry",
  [checklistSaveStates.READY_FOR_REVIEW]: "checklists.readyForReview",
};

const saveStateIcons = {
  [checklistSaveStates.SAVED]: "check",
  [checklistSaveStates.SAVING]: "refresh",
  [checklistSaveStates.OFFLINE_PENDING]: "alert",
  [checklistSaveStates.CONFLICT]: "alert",
  [checklistSaveStates.UNAVAILABLE]: "alert",
  [checklistSaveStates.RETRY]: "alert",
  [checklistSaveStates.READY_FOR_REVIEW]: "checkCircle",
};

// Phase 5D.1 intentionally supports one frozen pilot evidence requirement only.
const pilotPhotoRequirementId = "living-belongings";

/** How much of one part is answered, with a check once it is all done. */
function SectionCount({ done, total, translate }) {
  if (!total) return null;
  return <span className={`public-checklist__count${done === total ? " is-complete" : ""}`}>
    {done === total && <Icon name="check" size={14} />}{translate("checklists.sectionProgress", { done, total })}
  </span>;
}

function itemLabel(item, translate) {
  return checklistDefinitionText(translate, item.labelKey || item.id, item.label);
}

const missingKinds = [["checklist", "checklists.missingChecklist"], ["inventory", "checklists.missingInventory"], ["photo", "checklists.missingPhoto"]];

/** "28 answers, 15 inventory items, and 1 required photo.", without the kinds that are already complete. */
function sumUpMissing(missingItems, translate, language) {
  const parts = missingKinds
    .map(([kind, key]) => [key, missingItems.filter((item) => item.kind === kind).length])
    .filter(([, count]) => count > 0)
    .map(([key, count]) => translate(key, { count }));
  return `${new Intl.ListFormat(languageTag(language), { type: "conjunction" }).format(parts)}.`;
}

function ChecklistPhoto({ item, token, evidence, disabled, missing, onEvidenceSaved, targetRef, translate }) {
  const cameraInputRef = useRef(null);
  const libraryInputRef = useRef(null);
  const [state, setState] = useState(evidence ? "SAVED" : "IDLE");
  const [retryFile, setRetryFile] = useState(null);
  const [error, setError] = useState(null);
  const [diagnosticCode, setDiagnosticCode] = useState(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState(null);

  useEffect(() => {
    if (evidence) {
      setState("SAVED");
      setError(null);
      setDiagnosticCode(null);
    }
  }, [evidence]);

  useEffect(() => () => {
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
  }, [localPreviewUrl]);

  const upload = async (file) => {
    if (!file || disabled || state === "UPLOADING") return;
    setState("UPLOADING");
    setError(null);
    setDiagnosticCode(null);
    setRetryFile(file);
    try {
      const result = await uploadPublicChecklistEvidence({ token, requirementId: item.id, file });
      const confirmed = result?.evidence?.some((saved) => saved.requirementId === item.id);
      if (!confirmed) throw Object.assign(new Error("Saved evidence was not confirmed."), { code: "checklist_photo_unavailable" });
      onEvidenceSaved?.(item.id);
      setLocalPreviewUrl((currentUrl) => {
        if (currentUrl) URL.revokeObjectURL(currentUrl);
        return URL.createObjectURL(file);
      });
      setState("SAVED");
      setRetryFile(null);
    } catch (uploadError) {
      setState("FAILED");
      setError(uploadError?.code || "checklist_photo_unavailable");
      setDiagnosticCode(uploadError?.diagnosticCode || null);
    }
  };

  const sourceSelected = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    upload(file);
  };
  const isSaved = Boolean(evidence) || state === "SAVED";

  return (
    <div className={`public-checklist__photo${missing ? " public-checklist__photo--missing" : ""}`} aria-live="polite" ref={targetRef} tabIndex={-1}>
      <span className="public-checklist__photo-required">{translate("checklists.photoRequired")}</span>
      {!isSaved && <p className="public-checklist__photo-guidance">{translate("checklists.photoFormatGuidance")}</p>}
      {isSaved && (
        <img
          className="public-checklist__photo-preview"
          src={evidence ? publicChecklistEvidenceUrl(token, item.id) : localPreviewUrl}
          alt={translate("checklists.savedPhoto")}
        />
      )}
      {!disabled && !isSaved && state !== "UPLOADING" && (
        <div className="public-checklist__photo-actions">
          <input ref={cameraInputRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={sourceSelected} />
          <input ref={libraryInputRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={sourceSelected} />
          <button className="button button--small" type="button" onClick={() => cameraInputRef.current?.click()}>
            {translate("checklists.takePhoto")}
          </button>
          <button className="button button--small button--secondary" type="button" onClick={() => libraryInputRef.current?.click()}>
            {translate("checklists.choosePhoto")}
          </button>
          <DemoSamplePhotoButton translate={translate} onPick={upload} />
        </div>
      )}
      {state === "UPLOADING" && <p className="public-checklist__photo-status">{translate("checklists.photoUploading")}</p>}
      {state === "SAVED" && <p className="public-checklist__photo-status">{translate("checklists.photoSaved")}</p>}
      {missing && <p className="public-checklist__missing-marker">{translate("checklists.requiredPhotoNotSaved")}</p>}
      {state === "FAILED" && (
        <div className="public-checklist__photo-error" role="alert">
          <p>{translate(error === "checklist_photo_too_large"
            ? "checklists.photoTooLarge"
            : error === "checklist_photo_invalid_type"
              ? "checklists.photoUnsupportedType"
              : "checklists.photoUploadFailed")}</p>
          {diagnosticCode && <small>{translate("checklists.photoDiagnosticCode", { code: diagnosticCode })}</small>}
          {retryFile && <button className="button button--small" type="button" onClick={() => upload(retryFile)}>{translate("checklists.retryPhoto")}</button>}
        </div>
      )}
    </div>
  );
}

function ChecklistAnswer({
  item, value, onChange, translate, token, evidence, disabled = false,
  missing = false, photoMissing = false, answerTargetRef, photoTargetRef, onEvidenceSaved, gallery,
}) {
  const label = itemLabel(item, translate);
  const answerValues = ["UNANSWERED", "DONE", ...(item.canBeNotApplicable ? ["NOT_APPLICABLE"] : [])];
  const missingAnswerId = `checklist-missing-${item.id}`;

  return (
    <fieldset className={`public-checklist__item public-checklist__item--task${value !== "UNANSWERED" ? " is-answered" : ""}${missing ? " public-checklist__item--missing" : ""}`} aria-describedby={missing ? missingAnswerId : undefined}>
      <legend>{label}</legend>
      <div className="public-checklist__answer-options">
        {answerValues.map((answer) => (
          <label key={answer} data-answer={answer}
            className={[value === answer ? "public-checklist__answer-option--selected" : "", answer === "UNANSWERED" ? "visually-hidden" : ""].join(" ").trim()}
            // One tap marks the task; tapping the chosen answer again clears it.
            onClick={(event) => { if (answer !== "UNANSWERED" && value === answer && !disabled) { event.preventDefault(); onChange("UNANSWERED"); } }}>
            <input
              type="radio"
              name={`checklist-${item.id}`}
              value={answer}
              checked={value === answer}
              disabled={disabled}
              ref={answer === "DONE" ? answerTargetRef : undefined}
              onChange={() => onChange(answer)}
            />
            {translate(`checklists.answer${answer}`)}
          </label>
        ))}
      </div>
      {missing && <p className="public-checklist__missing-marker" id={missingAnswerId}>{translate("checklists.answerRequiredBeforeReview")}</p>}
      {item.requiresPhoto && item.id === pilotPhotoRequirementId && (
        // Photos have their own section at the end; the task only points to it.
        gallery ? <p className={`public-checklist__photo-pointer${photoMissing ? " public-checklist__photo-pointer--missing" : ""}`}>
          <span className="public-checklist__photo-required">{translate("checklists.photoRequired")}</span>
          <a href="#public-checklist-photos-section">{translate("checklists.photosAtEnd")}</a>
        </p> : <ChecklistPhoto
          item={item}
          token={token}
          evidence={evidence}
          disabled={disabled}
          missing={photoMissing}
          onEvidenceSaved={onEvidenceSaved}
          targetRef={photoTargetRef}
          translate={translate}
        />
      )}
    </fieldset>
  );
}

function reviewErrorMessage(reviewError, translate) {
  if (reviewError === "checklist_conflict") return translate("checklists.readyForReviewConflict");
  return translate("checklists.readyForReviewError");
}

function ReviewHandoff({ checklist, saveState, isSubmittingReview, reviewError, onCheckReadiness, onSubmit, language, translate, pendingPhotos, refreshingPhotos, remotePendingPhotos, highlightSend }) {
  const [isConfirming, setIsConfirming] = useState(false);
  const confirmationRef = useRef(null);
  const isReady = saveState === checklistSaveStates.READY_FOR_REVIEW;
  const canSubmit = saveState === checklistSaveStates.SAVED && !isSubmittingReview && !refreshingPhotos;
  const showReviewError = Boolean(reviewError && reviewError !== "checklist_requirements_missing");
  const readyAt = formatCreatedAt(checklist.readyForReviewAt, language);

  useEffect(() => {
    if (reviewError === "checklist_requirements_missing") setIsConfirming(false);
  }, [reviewError]);
  useEffect(() => { setIsConfirming(false); }, [checklist.evidenceRevision, pendingPhotos]);
  const check = (onReady) => {
    const result = onCheckReadiness();
    if (typeof result?.then === "function") result.then((ready) => { if (ready) onReady(); else setIsConfirming(false); });
    else if (result) onReady();
    else setIsConfirming(false);
  };

  if (isReady) {
    return (
      <section className="public-checklist__review-state" aria-live="polite">
        <span className="public-checklist__review-mark" aria-hidden="true"><Icon name="check" size={26} /></span>
        <h2>{translate("checklists.readyForReview")}</h2>
        <p className="public-checklist__receipt">{translate("checklists.submissionReceipt")}</p>
        <p>{translate("checklists.readyForReviewReadOnly")}</p>
        {readyAt && <p>{translate("checklists.readyForReviewAt", { time: readyAt })}</p>}
      </section>
    );
  }

  return (
    <section className="public-checklist__review-handoff" aria-labelledby="checklist-review-handoff-title">
      <h2 id="checklist-review-handoff-title" tabIndex={-1}>{translate("checklists.sendForReview")}</h2>
      {isSubmittingReview && <p role="status">{translate("checklists.submissionPending")}</p>}
      {pendingPhotos > 0 && <p role="status">{translate("checklists.pendingPhotos")}</p>}
      {remotePendingPhotos > 0 && <p role="status">{translate("checklists.remotePendingPhotos")}</p>}
      {!isConfirming ? (
        <>
          <p>{translate(highlightSend ? "checklists.sendForReviewReminder" : "checklists.readyForReviewPrompt")}</p>
          {!canSubmit && <p className="public-checklist__review-help">{translate("checklists.readyForReviewSaveFirst")}</p>}
          {showReviewError && <p className="form-error" role="alert">{reviewErrorMessage(reviewError, translate)}</p>}
          <div className={highlightSend ? "public-checklist__send-emphasis" : "public-checklist__send-slot"}>
            <button className="button button--primary" type="button" disabled={!canSubmit} onClick={() => {
              check(() => {
                setIsConfirming(true);
                if (highlightSend) requestAnimationFrame(() => {
                  confirmationRef.current?.scrollIntoView?.({ block: "center" });
                  confirmationRef.current?.focus({ preventScroll: true });
                });
              });
            }}>
              {translate("checklists.sendForReview")}
            </button>
          </div>
        </>
      ) : (
        <div className="public-checklist__review-confirmation" role="dialog" aria-labelledby="checklist-review-confirm-title"
          ref={confirmationRef} tabIndex={highlightSend ? -1 : undefined}>
          <h3 id="checklist-review-confirm-title">{translate("checklists.sendForReviewConfirmTitle")}</h3>
          <p>{translate("checklists.readyForReviewConfirmBody")}</p>
          {showReviewError && <p className="form-error" role="alert">{reviewErrorMessage(reviewError, translate)}</p>}
          <div className="public-checklist__review-actions">
            <button className="button button--primary" type="button" disabled={isSubmittingReview} onClick={() => {
              check(onSubmit);
            }}>
              {isSubmittingReview ? translate("checklists.sendForReviewSending") : translate("checklists.sendForReview")}
            </button>
            <button className="button button--secondary" type="button" disabled={isSubmittingReview} onClick={() => setIsConfirming(false)}>
              {translate("common.cancel")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function SaveStatus({ saveState, hasRecoveryWarning, isResolvingConflict, onSaveNow, onDiscard, onReapply, translate }) {
  const isUnavailable = saveState === checklistSaveStates.UNAVAILABLE;
  const isConflict = saveState === checklistSaveStates.CONFLICT;
  const needsRetry = saveState === checklistSaveStates.OFFLINE_PENDING || saveState === checklistSaveStates.RETRY;
  const canSaveNow = saveState === checklistSaveStates.SAVING || needsRetry;

  return (
    <aside className={`public-checklist__save-status public-checklist__save-status--${saveState.toLowerCase()}`} aria-live="polite">
      <p role={isUnavailable || isConflict ? "alert" : "status"}>
        <Icon name={saveStateIcons[saveState] || "refresh"} size={16} />
        <span>{translate(saveStateKeys[saveState] || "checklists.saveStateSaving")}</span>
      </p>
      {isConflict && <p className="public-checklist__conflict-help">{translate("checklists.conflictLocalPreserved")}</p>}
      <div className="public-checklist__save-actions">
        {!isUnavailable && !isConflict && canSaveNow && (
          <button className="button button--small" type="button" onClick={onSaveNow}>
            {translate(needsRetry ? "common.retry" : "checklists.saveNow")}
          </button>
        )}
        {isConflict && (
          <>
            <button className="button button--small" type="button" disabled={isResolvingConflict} onClick={onReapply}>
              {translate("checklists.reapplyLocalChanges")}
            </button>
            <button className="button button--small button--secondary" type="button" disabled={isResolvingConflict} onClick={onDiscard}>
              {translate("checklists.reloadSavedDraft")}
            </button>
          </>
        )}
      </div>
      {hasRecoveryWarning && <p className="public-checklist__recovery-warning" role="status">{translate("checklists.recoveryWarning")}</p>}
    </aside>
  );
}

/** The only public editing surface; all mutations remain capability-gated HTTP calls. */
export function PublicChecklistPage({ token }) {
  const routeOpenedAtRef = useRef(globalThis.performance?.now?.() ?? Date.now());
  const diagnosticSessionRef = useRef(getPublicChecklistSessionId());
  const diagnosticRecordedRef = useRef(false);
  const {
    checklist,
    draft,
    loadDiagnostics,
    isLoading,
    loadError,
    saveState,
    hasRecoveryWarning,
    isResolvingConflict,
    isSubmittingReview,
    reviewError,
    reviewRequirements,
    queueChanges,
    saveNow,
    discardLocalChanges,
    reapplyLocalChanges,
    submitForManagerReview,
    retryLoad,
    updateEvidence,
  } = usePublicChecklistDraft(token);
  // Who the link is for is known once it answers. Until then, and on a closed link, read like the phone.
  const { language, setLanguage, translate: baseTranslate } = usePublicTranslation(checklist ? checklist.preferredLanguage : phoneLanguage());
  const translate = useMemo(() => withServiceTypeChecklistMessages(
    withChecklistInventoryMessages(baseTranslate, language), language,
  ), [baseTranslate, language]);
  const fieldTargetsRef = useRef(new Map());
  const [hasAttemptedValidation, setHasAttemptedValidation] = useState(false);
  const [confirmedEvidenceIds, setConfirmedEvidenceIds] = useState(() => new Set());
  const isV2 = checklist?.evidencePolicy?.version === 2;
  const gallery = useChecklistPhotoGallery({ token, checklist, disabled: isSubmittingReview || saveState === checklistSaveStates.READY_FOR_REVIEW, onEvidence: updateEvidence });
  const canReviewRef = useRef(false);
  canReviewRef.current = saveState === checklistSaveStates.SAVED && !isSubmittingReview;

  useEffect(() => {
    setHasAttemptedValidation(false);
    setConfirmedEvidenceIds(new Set());
    fieldTargetsRef.current.clear();
  }, [token]);

  useEffect(() => {
    if (reviewError === "checklist_requirements_missing") {
      setHasAttemptedValidation(true);
    }
  }, [reviewError]);

  useEffect(() => {
    if (checklist?.evidence?.length) {
      setConfirmedEvidenceIds((current) => new Set([
        ...current,
        ...checklist.evidence.map((item) => item.requirementId),
      ]));
    }
  }, [checklist?.evidence]);

  useEffect(() => {
    if (isLoading || diagnosticRecordedRef.current) return;
    diagnosticRecordedRef.current = true;
    const finishedAt = globalThis.performance?.now?.() ?? Date.now();
    const diagnostic = buildPublicChecklistLoadDiagnostic({
      sessionId: diagnosticSessionRef.current,
      totalReadyMs: finishedAt - routeOpenedAtRef.current,
      result: loadError ? "error" : "success",
      capabilityResolutionMs: loadDiagnostics?.capabilityResolutionMs ?? null,
      capabilityResult: loadDiagnostics?.capabilityResult || (loadError ? "error" : "unknown"),
      draftLoadMs: loadDiagnostics?.draftLoadMs ?? null,
      draftResult: loadDiagnostics?.draftResult || (loadError ? "error" : "loaded"),
      errorStage: loadError ? loadDiagnostics?.errorStage || "request" : null,
      errorCode: loadDiagnostics?.errorCode || loadError || null,
      client: publicChecklistClientClass(),
    });
    recordPublicChecklistLoadDiagnostic(diagnostic, token);
  }, [isLoading, loadDiagnostics, loadError, token]);

  if (isLoading) {
    return <main className="public-offer-page checklist-public-page"><section className="panel"><StateCard message={translate("checklists.publicLoading")} status="status" /></section></main>;
  }

  if (loadError || !checklist || !draft) {
    const terminalUnavailable = loadError === "checklist_not_found" || loadError === "checklist_unavailable";
    return (
      <main className="public-offer-page checklist-public-page">
        <section className="panel">
          <StateCard message={translate(errorKeys[loadError] || "checklists.publicLoadFailed")} status="alert" isError />
          {!terminalUnavailable && (
            <button className="button" type="button" onClick={retryLoad}>
              {translate("checklists.retryPublicLoad")}
            </button>
          )}
        </section>
      </main>
    );
  }

  const isReadOnly = saveState === checklistSaveStates.READY_FOR_REVIEW;
  const evidenceByRequirement = new Map((checklist.evidence || []).map((evidence) => [evidence.requirementId, evidence]));
  const missingItems = [];
  for (const section of checklist.sections) {
    for (const item of section.items) {
      const answer = draft.checklistAnswers?.[item.id] || "UNANSWERED";
      const answered = answer === "DONE" || (answer === "NOT_APPLICABLE" && item.canBeNotApplicable === true);
      if (!answered) missingItems.push({ key: `checklist:${item.id}`, label: itemLabel(item, translate), kind: "checklist" });
      if (item.requiresPhoto && item.id === pilotPhotoRequirementId
        && !evidenceByRequirement.has(item.id) && (isV2 || !confirmedEvidenceIds.has(item.id))) {
        missingItems.push({ key: `photo:${item.id}`, label: itemLabel(item, translate), kind: "photo" });
      }
    }
  }
  for (const item of checklist.inventoryItems || []) {
    if ((draft.inventoryAnswers?.[item.id] || "UNANSWERED") === "UNANSWERED") {
      missingItems.push({ key: `inventory:${item.id}`, label: itemLabel(item, translate), kind: "inventory" });
    }
  }
  const missingSummary = sumUpMissing(missingItems, translate, language);
  const definitionVersion = checklist.definitionVersion;
  const usesCurrentDefinition = definitionVersion === 2;
  const inventoryLevels = ["UNANSWERED", ...checklistInventoryLevels(definitionVersion)];
  const photoOrientation = usesCurrentDefinition
    ? (checklist.requiredPhotoTypes ?? checklist.photoRequirements ?? [])
    : [];
  const photoItem = checklist.sections.flatMap((section) => section.items).find((item) => item.requiresPhoto && item.id === pilotPhotoRequirementId);
  const failedPhotos = isV2 ? gallery.local.filter((item) => item.state === "FAILED").length : 0;
  const sendingPhotos = isV2 ? gallery.local.length - failedPhotos : 0;
  const moveToPhotos = () => {
    const target = fieldTargetsRef.current.get(`photo:${pilotPhotoRequirementId}`);
    target?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    target?.focus?.({ preventScroll: true });
  };
  const moveToFirstMissing = () => {
    const target = fieldTargetsRef.current.get(missingItems[0]?.key);
    target?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    target?.focus?.({ preventScroll: true });
  };
  const canShowSendStep = !isV2 || gallery.pendingCount === 0;
  const highlightSend = usesCurrentDefinition && missingItems.length === 0 && canReviewRef.current
    && canShowSendStep && !gallery.refreshing && !reviewRequirements?.pendingPhotoCount;
  const reviewHandoff = <ReviewHandoff
    checklist={checklist}
    highlightSend={highlightSend}
    saveState={saveState}
    isSubmittingReview={isSubmittingReview}
    reviewError={reviewError}
    pendingPhotos={isV2 ? gallery.pendingCount : 0}
    refreshingPhotos={isV2 && gallery.refreshing}
    remotePendingPhotos={reviewRequirements?.pendingPhotoCount || 0}
    onCheckReadiness={() => {
      const validate = () => {
        if (isV2 && gallery.getSnapshot().pendingCount > 0) {
          // Photos still sending or not saved block the review; take the cleaner to them.
          setHasAttemptedValidation(true);
          requestAnimationFrame(moveToPhotos);
          return false;
        }
        const missing = isV2 ? missingItems.filter((item) => item.kind !== "photo").length > 0
          || !gallery.getSnapshot().saved.some((item) => item.requirementId === pilotPhotoRequirementId) : missingItems.length > 0;
        if (!missing && canReviewRef.current) return true;
        setHasAttemptedValidation(true); requestAnimationFrame(moveToFirstMissing); return false;
      };
      if (!isV2 || gallery.pendingCount > 0 || missingItems.length > 0) return validate();
      return gallery.refreshSaved().then((loaded) => loaded && validate());
    }}
    onSubmit={submitForManagerReview}
    language={language}
    translate={translate}
  />;

  return (
    <main className="public-offer-page checklist-public-page">
      <section className="panel public-checklist" aria-labelledby="public-checklist-title">
        <header className="public-checklist__header">
          <div className="public-checklist__topline">
            <p className="public-checklist__brand"><BrandMark className="public-checklist__mark" />CleanFlow</p>
            <LanguagePicker language={language} setLanguage={setLanguage} translate={translate} />
          </div>
          <h1 id="public-checklist-title" className="panel__title">{translate("checklists.publicTitle")}</h1>
          {checklist.propertyName && <p className="public-checklist__context public-checklist__property">{checklist.propertyName}</p>}
          <ul className="public-checklist__facts">
            {checklist.scheduledDate && <li className="public-checklist__context"><Icon name="calendar" size={16} /><span>{[formatDate(checklist.scheduledDate, translate, language), formatServiceTime(checklist.scheduledStart, language)].filter(Boolean).join(" · ")}</span></li>}
            <li className="public-checklist__context"><Icon name="spark" size={16} /><span>{serviceTypeLabel(language, checklist.serviceType)}</span></li>
            {checklist.assignedCleanerName && <li className="public-checklist__context"><Icon name="user" size={16} /><span>{translate("jobs.assignedCleaner")}: {checklist.assignedCleanerName}</span></li>}
          </ul>
        </header>

        <div className="public-checklist__bar">
        {!isReadOnly && (() => {
          const tasks = checklist.sections.flatMap((section) => section.items);
          const inventory = checklist.inventoryItems || [];
          const total = tasks.length + inventory.length;
          const done = tasks.filter((item) => (draft.checklistAnswers?.[item.id] || "UNANSWERED") !== "UNANSWERED").length
            + inventory.filter((item) => (draft.inventoryAnswers?.[item.id] || "UNANSWERED") !== "UNANSWERED").length;
          if (!total) return null;
          return <div className="public-checklist__progress" data-testid="checklist-progress">
            <p>{translate("checklists.overallProgress", { done, total })}</p>
            <progress max={total} value={done} aria-label={translate("checklists.overallProgress", { done, total })} />
          </div>;
        })()}
        <SaveStatus
          saveState={saveState}
          hasRecoveryWarning={hasRecoveryWarning}
          isResolvingConflict={isResolvingConflict}
          onSaveNow={saveNow}
          onDiscard={discardLocalChanges}
          onReapply={reapplyLocalChanges}
          translate={translate}
        />
        </div>

        {isReadOnly && reviewHandoff}

        {!isReadOnly && (
          <section className="public-checklist__completion" aria-labelledby="checklist-completion-title" aria-live="polite"
            data-tone={isSubmittingReview ? "pending" : missingItems.length > 0 ? "todo" : failedPhotos > 0 ? "attention"
              : saveState === checklistSaveStates.SAVED && sendingPhotos === 0 && !(isV2 && (gallery.pendingCount > 0 || gallery.refreshing)) ? "ready" : "pending"}>
            <h2 id="checklist-completion-title">{translate(isSubmittingReview ? "checklists.sendForReviewSending" : missingItems.length > 0
              ? hasAttemptedValidation ? "checklists.completionIncomplete" : "checklists.completionTodo"
              : failedPhotos > 0 ? "checklists.completionPhotosFailed"
              : sendingPhotos > 0 ? "checklists.completionPhotosSending"
              : isV2 && (gallery.pendingCount > 0 || gallery.refreshing) ? "checklists.completionSaving"
              : saveState === checklistSaveStates.SAVED ? "checklists.completionReady" : "checklists.completionSaving", { count: failedPhotos })}</h2>
            {/* Both wordings reserve their height, so saving an answer never moves the list below. */}
            <p className="public-checklist__steady" data-alternate={translate(saveState === checklistSaveStates.SAVED ? "checklists.draftPending" : "checklists.draftNotSubmitted")}><span>{translate(saveState === checklistSaveStates.SAVED ? "checklists.draftNotSubmitted" : "checklists.draftPending")}</span></p>
            {missingItems.length > 0 ? (
              <>
                {!hasAttemptedValidation && <p className="public-checklist__missing">{missingSummary}</p>}
                {!hasAttemptedValidation && <button className="button button--secondary" type="button" onClick={moveToFirstMissing}>{translate("checklists.goToFirstMissingItem")}</button>}
              </>
            ) : failedPhotos > 0 ? <><p>{translate("checklists.completionPhotosFailedHelp")}</p><button className="button button--secondary" type="button" onClick={moveToPhotos}>{translate("checklists.goToPhotos")}</button></>
            : canShowSendStep && (usesCurrentDefinition || saveState === checklistSaveStates.SAVED) && (
              <div className={saveState === checklistSaveStates.SAVED ? "public-checklist__completion-send" : "public-checklist__completion-send is-pending"}>
                <p>{translate("checklists.completionReadyHelp")}</p>
                <a className="button button--secondary" href="#checklist-review-handoff-title">{translate("checklists.goToSendStep")}</a>
              </div>
            )}
          </section>
        )}

        {checklist.cleanerInstructions && (
          <section className="public-checklist__instructions" aria-labelledby="public-checklist-instructions-title">
            <h2 id="public-checklist-instructions-title"><Icon name="info" size={18} />{translate("checklists.cleanerInstructions")}</h2>
            <p>{checklist.cleanerInstructions}</p>
          </section>
        )}

        {!isReadOnly && hasAttemptedValidation && (
          <section className="public-checklist__validation-summary" aria-labelledby="public-checklist-validation-title" role="status">
            <h2 id="public-checklist-validation-title"><Icon name="alert" size={18} />{translate("checklists.reviewValidationTitle")}</h2>
            {missingItems.length > 0 ? (
              <>
                <p>{translate("checklists.reviewValidationSummary", { items: missingSummary })}</p>
                <ul>
                  {missingItems.map((item, index) => (
                    <li key={`${item.key}-${index}`}>
                      {translate(`checklists.reviewMissing${item.kind === "checklist" ? "Answer" : item.kind === "inventory" ? "Inventory" : "Photo"}`)}: {item.label}
                    </li>
                  ))}
                </ul>
                <button className="button button--secondary" type="button" onClick={moveToFirstMissing}>
                  {translate("checklists.goToFirstMissingItem")}
                </button>
              </>
            ) : (
              isV2 && gallery.pendingCount > 0
                ? <><p>{translate("checklists.completionPhotosFailedHelp")}</p><button className="button button--secondary" type="button" onClick={moveToPhotos}>{translate("checklists.goToPhotos")}</button></>
                : <p>{translate("checklists.reviewValidationNowComplete")}</p>
            )}
          </section>
        )}

        {checklist.sections.map((section) => (
          <section className="public-checklist__section" key={section.id} aria-labelledby={`public-section-${section.id}`}>
            <h2 id={`public-section-${section.id}`} className="public-checklist__section-title">
              <span>{checklistDefinitionText(translate, section.titleKey || section.id, section.title || section.label)}</span>
              <SectionCount done={section.items.filter((item) => (draft.checklistAnswers?.[item.id] || "UNANSWERED") !== "UNANSWERED").length} total={section.items.length} translate={translate} />
            </h2>
            {section.items.map((item) => (
              <ChecklistAnswer
                key={item.id}
                item={item}
                value={draft.checklistAnswers?.[item.id] || "UNANSWERED"}
                onChange={(answer) => queueChanges({ checklistAnswers: { [item.id]: answer } })}
                translate={translate}
                token={token}
                gallery={isV2 ? gallery : null}
                evidence={evidenceByRequirement.get(item.id)}
                disabled={isReadOnly || isSubmittingReview}
                missing={hasAttemptedValidation && missingItems.some((missingItem) => missingItem.key === `checklist:${item.id}`)}
                photoMissing={hasAttemptedValidation && missingItems.some((missingItem) => missingItem.key === `photo:${item.id}`)}
                answerTargetRef={(node) => {
                  if (node) fieldTargetsRef.current.set(`checklist:${item.id}`, node);
                  else fieldTargetsRef.current.delete(`checklist:${item.id}`);
                }}
                photoTargetRef={(node) => {
                  if (node) fieldTargetsRef.current.set(`photo:${item.id}`, node);
                  else fieldTargetsRef.current.delete(`photo:${item.id}`);
                }}
                onEvidenceSaved={(requirementId) => setConfirmedEvidenceIds((current) => new Set([...current, requirementId]))}
              />
            ))}
          </section>
        ))}

        {checklist.inventoryItems?.length > 0 && (
          <section className="public-checklist__section" aria-labelledby="public-checklist-inventory-title">
            <h2 id="public-checklist-inventory-title" className="public-checklist__section-title">
              <span>{translate("checklists.inventoryCount")}</span>
              <SectionCount done={checklist.inventoryItems.filter((item) => (draft.inventoryAnswers?.[item.id] || "UNANSWERED") !== "UNANSWERED").length} total={checklist.inventoryItems.length} translate={translate} />
            </h2>
            <div className="public-checklist__inventory">
              {checklist.inventoryItems.map((item) => {
                const current = draft.inventoryAnswers?.[item.id] || "UNANSWERED";
                const showQuantity = supportsChecklistInventoryQuantity(definitionVersion, current);
                const quantity = draft.inventoryQuantities?.[item.id];
                const changeLevel = (answer) => queueChanges({
                  inventoryAnswers: { [item.id]: answer },
                  ...(showQuantity && !supportsChecklistInventoryQuantity(definitionVersion, answer)
                    ? { inventoryQuantities: { [item.id]: null } } : {}),
                });
                const missing = hasAttemptedValidation && missingItems.some((missingItem) => missingItem.key === `inventory:${item.id}`);
                return (
                  <fieldset key={item.id} aria-describedby={missing ? `inventory-missing-${item.id}` : undefined}
                    className={`public-checklist__inventory-item${missing ? " public-checklist__control--missing" : ""}`}>
                    <legend>{itemLabel(item, translate)}</legend>
                    <div className="public-checklist__levels">
                      {inventoryLevels.map((answer) => (
                        <label key={answer} data-level={answer} className={answer === "UNANSWERED" ? "visually-hidden" : undefined}
                          // One tap sets the level; tapping the chosen level again clears it.
                          onClick={(event) => { if (answer !== "UNANSWERED" && current === answer && !isReadOnly) { event.preventDefault(); changeLevel("UNANSWERED"); } }}>
                          <input type="radio" name={`inventory-answer-${item.id}`} value={answer} checked={current === answer} disabled={isReadOnly}
                            ref={answer === "LOW" ? (node) => {
                              if (node) fieldTargetsRef.current.set(`inventory:${item.id}`, node);
                              else fieldTargetsRef.current.delete(`inventory:${item.id}`);
                            } : undefined}
                            onChange={() => changeLevel(answer)} />
                          {translate(answer === "NEEDS_RESTOCK" ? "checklists.inventoryRestockShort" : `checklists.inventory${answer}`)}
                        </label>
                      ))}
                    </div>
                    {showQuantity && (
                      <label className="public-checklist__inventory-quantity">
                        <span>{translate("checklists.inventoryQuantityOptional")}</span>
                        <input type="text" inputMode="numeric" enterKeyHint="done" value={quantity ?? ""} disabled={isReadOnly || isSubmittingReview}
                          onChange={({ target: { value } }) => {
                            if (!/^\d{0,2}$/.test(value)) return;
                            const next = value === "" ? null : Number(value);
                            if (next === null || validChecklistInventoryQuantity(next)) {
                              queueChanges({ inventoryQuantities: { [item.id]: next } }, { debounce: true });
                            }
                          }} />
                      </label>
                    )}
                    {missing && (
                      <small className="public-checklist__missing-marker" id={`inventory-missing-${item.id}`}>{translate("checklists.inventoryRequiredBeforeReview")}</small>
                    )}
                  </fieldset>
                );
              })}
            </div>
          </section>
        )}

        <section className="public-checklist__section" aria-labelledby="public-checklist-notes-title">
          <h2 id="public-checklist-notes-title">{translate("checklists.notes")}</h2>
          <label>
            <span>{translate("checklists.issueNotes")}</span>
            <textarea
              rows="4"
              maxLength="2000"
              value={draft.issueNotes || ""}
              disabled={isReadOnly}
              onChange={(event) => queueChanges({ issueNotes: event.target.value }, { debounce: true })}
            />
          </label>
          <label>
            <span>{translate("checklists.generalNotes")}</span>
            <textarea
              rows="3"
              maxLength="2000"
              value={draft.generalNotes || ""}
              disabled={isReadOnly}
              onChange={(event) => queueChanges({ generalNotes: event.target.value }, { debounce: true })}
            />
          </label>
        </section>

        {!isV2 && !usesCurrentDefinition && checklist.requiredPhotoTypes?.length > 0 && (
          <section className="public-checklist__future-note" aria-labelledby="public-checklist-photos-title">
            <h2 id="public-checklist-photos-title">{translate("checklists.requiredPhotos")}</h2>
            <p>{translate("checklists.photosLater")}</p>
          </section>
        )}

        {((isV2 && photoItem) || photoOrientation.length > 0) && (
          <section className="public-checklist__section" id="public-checklist-photos-section" aria-labelledby="public-checklist-photos-section-title">
            <h2 id="public-checklist-photos-section-title" className="public-checklist__section-title">
              <span>{translate("checklists.photosSectionTitle")}</span>
            </h2>
            {photoOrientation.length > 0 && (
              <section className="public-checklist__photo-orientation" aria-labelledby="public-checklist-photo-orientation-title">
                <h3 id="public-checklist-photo-orientation-title">{translate("checklists.photoOrientationTitle")}</h3>
                <ul>{photoOrientation.map(({ id, label }) => <li key={id}>{label}</li>)}</ul>
              </section>
            )}
            {isV2 && photoItem && <ChecklistPhotoGallery gallery={gallery} token={token} disabled={isReadOnly || isSubmittingReview}
              missing={hasAttemptedValidation && missingItems.some((missingItem) => missingItem.key === `photo:${photoItem.id}`)}
              targetRef={(node) => {
                if (node) fieldTargetsRef.current.set(`photo:${photoItem.id}`, node);
                else fieldTargetsRef.current.delete(`photo:${photoItem.id}`);
              }}
              translate={translate}
              photoRequirements={!usesCurrentDefinition && Array.isArray(checklist.photoRequirements) ? checklist.photoRequirements : null}
              requirementsAreExample={checklist.photoRequirementsSample === true} />}
          </section>
        )}

        {!isReadOnly && reviewHandoff}
      </section>
      <ScrollToTopButton revealOnScrollUp />
    </main>
  );
}
