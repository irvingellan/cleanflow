import { useEffect, useId, useRef } from "react";
import { nameSearchProps } from "../../components/nameSearch.js";
import { LoadError } from "../../components/LoadError.jsx";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { currentCleanerName } from "../cleaners/cleanerIdentity.js";
import {
  CleanerAvailabilityConfirmation,
  CleanerSelectionOption,
  CleanerSelectionStatus,
  cleanerReplacementOption,
  sortCleanerOptions,
} from "./CleanerSelectionContext.jsx";
import { getAssignmentAcknowledgmentState } from "./assignmentPresentation.js";
import { FIRST_ACCEPT_WINS } from "./automaticOffers.js";
import { canAssignCleanerDirectly } from "./assignmentService.js";
import { formatCreatedAt } from "../../lib/presentation.js";
import { SameHouseNotice } from "./SameHouseNotice.jsx";

/** What replaced the control under the finger takes the focus, so a screen reader follows. */
function useFocusOnMount() {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return ref;
}

/** Asked first because the cleaner's app changes and notifies at once. */
function RemovalQuestion({ name, isRemoving, onConfirm, onCancel, translate }) {
  const titleId = useId();
  return (
    <div className="assignment-replacement" role="group" aria-labelledby={titleId} tabIndex={-1} ref={useFocusOnMount()}>
      <p id={titleId} className="assignment-roster__question">{translate("jobs.removeCleanerQuestion", { name })}</p>
      <p className="form-hint">{translate("jobs.removeCleanerEffect")}</p>
      <div className="button-row">
        <button className="button" type="button" disabled={isRemoving} onClick={onCancel}>{translate("common.cancel")}</button>
        <button className="button button--primary" type="button" disabled={isRemoving} onClick={onConfirm}>
          {translate(isRemoving ? "jobs.removingCleaner" : "jobs.removeCleanerConfirm")}
        </button>
      </div>
    </div>
  );
}

/** Once somebody left, the same place leads on to the next cleaner. */
function RemovedCleaner({ name, nextStep, translate }) {
  return (
    <div className="assignment-roster__removed">
      <p role="status" tabIndex={-1} ref={useFocusOnMount()}>{translate("jobs.cleanerRemoved", { name })}</p>
      {nextStep && <button className="button button--primary" type="button" onClick={nextStep.onClick}>{nextStep.label}</button>}
    </div>
  );
}

/** The assignment roster of Job Detail's Cleaner section: assigned cleaners, direct assignment and replacement. */
export function JobAssignmentRoster({
  job,
  translate,
  language,
  isAssignmentAware,
  assignmentSectionRef,
  assignedCleanerIds,
  canDirectAssign,
  isDirectAssignmentOpen,
  setIsDirectAssignmentOpen,
  assignCleanerDirectly,
  isLoadingCleaners,
  offers,
  hasCleanerError,
  isAssigningDirectly,
  setDirectCleanerId,
  setDirectCleanerSearch,
  directCleanerSearch,
  directCleanerOptions,
  directCleanerId,
  cleanerSelection,
  availableCleaners,
  isLoadingAssignments,
  hasAssignmentsError,
  onRetryTeam,
  activeAssignments,
  cleanerNamesById,
  replacementTargetId,
  automaticOfferJob,
  openReminderPreview,
  copiedCleanerId,
  canEditRoster,
  removalTargetId,
  setRemovalTargetId,
  removedCleaner,
  stepAfterRemoval,
  removingAssignmentId,
  replacingAssignmentId,
  removeCleanerAssignment,
  eligibleReplacementOffers,
  setReplacementTargetId,
  replacementOfferId,
  setReplacementOfferId,
  replaceCleanerAssignment,
  hasAssignmentAcknowledgment,
  assignmentError,
  onOpenJob,
}) {
  // "Cancel" hands the focus back to the button that asked, once.
  const keptAssignmentId = useRef(null);
  const returnFocus = (assignmentId) => (button) => {
    if (!button || keptAssignmentId.current !== assignmentId) return;
    keptAssignmentId.current = null;
    button.focus({ preventScroll: true });
  };
  // Whoever just left does not come back for a moment while the team is read again.
  const team = activeAssignments.filter(({ cleanerId }) => cleanerId !== removedCleaner?.id);
  // Everybody on the job is already listed then, so the list stays in place.
  const isTeamListed = assignedCleanerIds.every((id) => team.some(({ cleanerId }) => cleanerId === id));
  const isReadingTeam = isLoadingAssignments && !(isTeamListed && (removedCleaner || team.length > 0));

  return (
    <>
      {isAssignmentAware && (
        <section ref={assignmentSectionRef} tabIndex={-1} className="assignment-roster" aria-labelledby="assigned-cleaners-title">
          <div className="assignment-roster__header">
            <div>
              <h3 id="assigned-cleaners-title">{translate("jobs.assignedCleaners")}</h3>
              <span>
                {assignedCleanerIds.length === 1
                  ? translate("jobs.cleanerAssignedOne", { count: assignedCleanerIds.length })
                  : translate("jobs.cleanersAssignedMany", { count: assignedCleanerIds.length })}
              </span>
            </div>
            {canDirectAssign && !isDirectAssignmentOpen && (
              <button className="button" type="button" onClick={() => setIsDirectAssignmentOpen((open) => !open)}>
                {translate("jobs.assignCleanerDirectly")}
              </button>
            )}
          </div>

          {canDirectAssign && isDirectAssignmentOpen && (
            <form className="cleaning-form" onSubmit={assignCleanerDirectly}>
              <p className="form-hint">{translate("jobs.directAssignmentExplanation")}</p>
              {isLoadingCleaners && <StateCard message={translate("offers.loadingCleaners")} status="status" />}
              {hasCleanerError && <StateCard message={translate("offers.cleanerError")} status="alert" isError />}
              {(isLoadingCleaners || hasCleanerError) && (
                <button className="button" type="button" disabled={isAssigningDirectly}
                  onClick={() => { setIsDirectAssignmentOpen(false); setDirectCleanerId(""); setDirectCleanerSearch(""); }}>{translate("common.cancel")}</button>
              )}
              {!isLoadingCleaners && !hasCleanerError && (
                <>
                  <label className="cleaner-name-search">
                    {translate("cleaners.search")}
                    <input {...nameSearchProps} value={directCleanerSearch}
                      onChange={(event) => setDirectCleanerSearch(event.target.value)} />
                  </label>
                  <SameHouseNotice jobId={job.id} propertyId={job.propertyId} scheduledDate={job.scheduledDate}
                    cleanerNamesById={cleanerNamesById} onOpenJob={isAssigningDirectly ? null : onOpenJob} />
                  <CleanerSelectionStatus {...cleanerSelection} language={language} />
                  <fieldset className="direct-cleaner-picker">
                    <legend>{translate("jobs.cleanerPickerResults")}</legend>
                      {directCleanerOptions.map((cleaner) => (
                        <CleanerSelectionOption key={cleaner.id}
                          className={`direct-cleaner-picker__option${directCleanerId === cleaner.id ? " direct-cleaner-picker__option--selected" : ""}`}
                          cleanerId={cleaner.id} name={cleaner.name || translate("common.notProvided")}
                          context={cleanerSelection.result} language={language} type="radio" inputName="direct-cleaner" value={cleaner.id}
                          checked={directCleanerId === cleaner.id} disabled={isAssigningDirectly}
                          onChange={() => setDirectCleanerId(cleaner.id)} />
                      ))}
                  </fieldset>
                  <CleanerAvailabilityConfirmation selected={availableCleaners.filter(cleaner => cleaner.id === directCleanerId)}
                    context={cleanerSelection.result} language={language} />
                  {directCleanerId && (
                    <div role="status">
                      <p className="form-hint">{translate("jobs.cleanerPickerSelected", {
                        name: availableCleaners.find((cleaner) => cleaner.id === directCleanerId)?.name || translate("common.notProvided"),
                      })}</p>
                      <p className="form-hint">{translate("jobs.cleanerPickerPending")}</p>
                    </div>
                  )}
                  {directCleanerOptions.length === 0 && (
                    <p className="form-hint">{translate("cleaners.searchNoResults")}</p>
                  )}
                  <div className="button-row">
                    <button className="button" type="button" disabled={isAssigningDirectly}
                      onClick={() => { setIsDirectAssignmentOpen(false); setDirectCleanerId(""); setDirectCleanerSearch(""); }}>{translate("common.cancel")}</button>
                    <button className="button button--primary" type="submit"
                      disabled={!directCleanerId || isAssigningDirectly || !canAssignCleanerDirectly(
                        job, availableCleaners.find((cleaner) => cleaner.id === directCleanerId))}>
                      {isAssigningDirectly ? translate("jobs.assigningCleanerDirectly")
                        : translate("jobs.confirmDirectAssignment")}
                    </button>
                  </div>
                </>
              )}
            </form>
          )}

          {isReadingTeam && (
            <StateCard message={translate("jobs.rosterLoading")} status="status" />
          )}
          {!isReadingTeam && hasAssignmentsError && (
            <LoadError message={translate("jobs.rosterError")} onRetry={onRetryTeam} />
          )}
          {removedCleaner && !isDirectAssignmentOpen && (
            <RemovedCleaner key={removedCleaner.id} name={removedCleaner.name} nextStep={stepAfterRemoval} translate={translate} />
          )}
          {!isReadingTeam && !hasAssignmentsError && team.length === 0 && !removedCleaner
            && !(isDirectAssignmentOpen && directCleanerId) && (
            <StateCard message={translate("jobs.noAssignedCleaners")} />
          )}
          {!isReadingTeam && !hasAssignmentsError && team.length > 0 && (
            <div className="assignment-roster__list">
              {team.map((assignment) => {
                const assignmentCleanerName = currentCleanerName(
                  assignment.cleanerId,
                  assignment.cleanerNameSnapshot,
                  cleanerNamesById,
                  translate("common.notProvided"),
                );
                const isReplacing = replacementTargetId === assignment.id;
                const isAskingRemoval = removalTargetId === assignment.id;
                const automaticAssignment = assignment.assignmentMethod === FIRST_ACCEPT_WINS;
                const acknowledgmentState = getAssignmentAcknowledgmentState(assignment, offers);
                const methodLabel = automaticAssignment ? "offers.automaticAssignment"
                  : automaticOfferJob ? "offers.manualAssignment" : null;

                return (
                  <article key={assignment.id} className="assignment-roster__item">
                    <strong>{assignmentCleanerName}</strong>
                    {methodLabel && (
                      <span className="status-badge">{translate(methodLabel)}</span>
                    )}
                    {automaticAssignment && assignment.assignedAt && (
                      <span>{formatCreatedAt(assignment.assignedAt, language)}</span>
                    )}
                    {!methodLabel && acknowledgmentState && (
                      <span className="status-badge" data-testid={`assignment-acknowledgment-${assignment.id}`}>
                        {translate(acknowledgmentState === "ASSIGNED_DIRECTLY"
                          ? "jobs.assignmentAssignedDirectly"
                          : acknowledgmentState === "CONFIRMED"
                          ? "jobs.assignmentConfirmationConfirmed"
                          : "jobs.assignmentConfirmationAwaiting")}
                      </span>
                    )}
                    {job.operationalStatus === "ASSIGNED" && (
                      <div className="assignment-roster__message-action">
                        <button
                          className="button"
                          type="button"
                          onClick={() =>
                            openReminderPreview(assignment.cleanerId, assignmentCleanerName, assignment.id)
                          }
                        >
                          {copiedCleanerId === assignment.cleanerId
                            ? translate("jobs.messageCopied")
                            : translate("jobs.prepareCleanerMessage")}
                        </button>
                      </div>
                    )}
                    {canEditRoster && !isReplacing && !isAskingRemoval && (
                      <div className="assignment-roster__actions">
                        <button
                          className="button"
                          type="button"
                          ref={returnFocus(assignment.id)}
                          disabled={removingAssignmentId !== null || replacingAssignmentId !== null}
                          onClick={() => setRemovalTargetId(assignment.id)}
                        >
                          {translate("jobs.removeCleaner")}
                        </button>
                        {eligibleReplacementOffers.length > 0 && (
                          <button
                            className="button"
                            type="button"
                            disabled={removingAssignmentId !== null || replacingAssignmentId !== null}
                            onClick={() => setReplacementTargetId(assignment.id)}
                          >
                            {translate("jobs.replaceCleaner")}
                          </button>
                        )}
                      </div>
                    )}
                    {canEditRoster && isAskingRemoval && (
                      <RemovalQuestion name={assignmentCleanerName} translate={translate}
                        isRemoving={removingAssignmentId === assignment.id}
                        onConfirm={() => removeCleanerAssignment(assignment.id, { id: assignment.cleanerId, name: assignmentCleanerName })}
                        onCancel={() => { keptAssignmentId.current = assignment.id; setRemovalTargetId(null); }} />
                    )}
                    {canEditRoster && isReplacing && (
                      <div className="assignment-replacement">
                        <CleanerSelectionStatus {...cleanerSelection} language={language} />
                        <label>
                          {translate("jobs.replacementCleaner")}
                          <select
                            value={replacementOfferId}
                            onChange={(event) => setReplacementOfferId(event.target.value)}
                          >
                            <option value="">{translate("common.notProvided")}</option>
                            {sortCleanerOptions(eligibleReplacementOffers, cleanerSelection.result, (offer) => offer.cleanerId).map((offer) => (
                              <option key={offer.id} value={offer.id}>
                                {cleanerReplacementOption(currentCleanerName(
                                  offer.cleanerId,
                                  offer.cleanerName,
                                  cleanerNamesById,
                                  translate("common.notProvided"),
                                ), offer.cleanerId, cleanerSelection.result, language)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <CleanerAvailabilityConfirmation selected={eligibleReplacementOffers.filter(offer => offer.id === replacementOfferId).map(offer => ({
                          id: offer.cleanerId, name: currentCleanerName(offer.cleanerId, offer.cleanerName, cleanerNamesById, translate("common.notProvided")),
                        }))} context={cleanerSelection.result} language={language} />
                        <div className="button-row">
                          <button className="button" type="button" disabled={replacingAssignmentId !== null} onClick={() => {
                            setReplacementTargetId(null);
                            setReplacementOfferId("");
                          }}>
                            {translate("common.cancel")}
                          </button>
                          <button
                            className="button button--primary"
                            type="button"
                            disabled={!replacementOfferId || replacingAssignmentId !== null}
                            onClick={() => replaceCleanerAssignment(assignment.id)}
                          >
                            {replacingAssignmentId === assignment.id
                              ? translate("jobs.replacingCleaner")
                              : translate("jobs.confirmReplacement")}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          {hasAssignmentAcknowledgment && (
            <p className="form-hint">{translate("jobs.assignmentConfirmationDisclaimer")}</p>
          )}
          {assignmentError && <p className="form-error assignment-error" role="alert">{assignmentError}</p>}
        </section>
      )}
    </>
  );
}
