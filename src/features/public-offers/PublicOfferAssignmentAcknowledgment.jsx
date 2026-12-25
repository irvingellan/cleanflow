import { useTranslation } from "../../i18n/translations.js";

export function PublicOfferAssignmentAcknowledgment({ state, isSaving, onConfirm, recipientTranslation }) {
  const currentTranslation = useTranslation();
  const { translate } = recipientTranslation ?? currentTranslation;

  if (state === "CONFIRMED") {
    return (
      <p className="public-offer__result" data-result="present" role="status">
        {translate("publicOffer.assignmentAcknowledged")}
      </p>
    );
  }

  if (state !== "AWAITING_CONFIRMATION") return null;

  return (
    <div className="public-offer__answer">
      <p>{translate("publicOffer.assignmentAwaitingConfirmation")}</p>
      <button
        className="button button--primary"
        type="button"
        disabled={isSaving}
        onClick={onConfirm}
      >
        {isSaving
          ? translate("publicOffer.assignmentAcknowledging")
          : translate("publicOffer.assignmentAcknowledge")}
      </button>
    </div>
  );
}
