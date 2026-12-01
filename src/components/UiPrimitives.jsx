import { useId } from "react";
import { useTranslation } from "../i18n/translations.js";
import { Icon } from "./Icon.jsx";

export function StateCard({ message, status, isError = false }) {
  return (
    <p className={`state-card${isError ? " state-card--error" : ""}`} role={status}>
      {message}
    </p>
  );
}

export function BackButton({ onClick }) {
  const { translate } = useTranslation();

  return (
    <button className="back-button" type="button" onClick={onClick}>
      <Icon name="arrowL" size={16} />
      {translate("common.back")}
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

export function DetailItem({ label, value }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
