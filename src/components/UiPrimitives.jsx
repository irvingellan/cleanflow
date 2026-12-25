import { useId } from "react";
import { useTranslation } from "../i18n/translations.js";
import { Icon } from "./Icon.jsx";
import { markNavigation, useBackHandler } from "./shell/screenNavigation.js";

export function StateCard({ message, status, isError = false }) {
  return (
    <p className={`state-card${isError ? " state-card--error" : ""}`} role={status}>
      {message}
    </p>
  );
}

/** The screen's Back. The phone's back gesture does the same thing while this is on screen. */
export function BackButton({ onClick, label }) {
  const { translate } = useTranslation();
  useBackHandler(onClick);

  function goBack() {
    markNavigation("back");
    onClick();
  }

  return (
    <button className="back-button" type="button" onClick={goBack}>
      <Icon name="arrowL" size={16} />
      {label || translate("common.back")}
    </button>
  );
}

/** A titled card of form fields. Safari draws a fieldset legend on the card border, so this uses a heading. */
export function FormGroup({ title, isPair = false, children }) {
  const titleId = useId();

  return (
    <div className={`cleaning-form__group${isPair ? " form-page__pair" : ""}`} role="group" aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      {children}
    </div>
  );
}

/** `isWide` gives an e-mail, an address or a note the whole line. */
export function DetailItem({ label, value, isWide = false }) {
  return (
    <div className={isWide ? "detail-list__wide" : undefined}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
