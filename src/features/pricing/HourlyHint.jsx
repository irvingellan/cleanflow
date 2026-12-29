import { useTranslation } from "../../i18n/translations.js";
import { formatPrice } from "../../lib/presentation.js";
import { PRICING_FIXED } from "../billing/billingStatementModel.js";
import { isUsualHourlyRate } from "./hourlyDefaults.js";
import { pricingMessage } from "./pricingMessages.js";
import "./hourlyHint.css";

/**
 * A fixed price equal to the usual hourly rate is often an hourly job. Said beside the field, it takes one tap to correct.
 * `showsIn`: where in the form the hourly price appears, when it is not the choice beside the hint.
 */
export function HourlyHint({ side, mode, amount, showsIn, onUseHourly }) {
  const { language } = useTranslation();
  if (mode !== PRICING_FIXED || !isUsualHourlyRate(side, amount)) return null;
  function changeToHourly(event) {
    // The answer removes this button, so the focus moves to what now says "Hourly".
    const next = showsIn
      ? event.currentTarget.form.querySelector(showsIn)
      : event.currentTarget.closest("p").parentElement.querySelector("select");
    onUseHourly();
    next?.focus({ preventScroll: true });
  }
  return (
    <p className="hourly-hint">
      {pricingMessage(language, "usualHourlyRate", { value: formatPrice(Number(amount)) })}{" "}
      <button className="button button--text" type="button" onClick={changeToHourly}>{pricingMessage(language, "useHourly")}</button>
    </p>
  );
}
