import { useTranslation } from "../../i18n/translations.js";
import { formatPrice } from "../../lib/presentation.js";
import { PRICING_FIXED } from "../billing/billingStatementModel.js";
import { defaultHourlyRates } from "./hourlyDefaults.js";
import { pricingMessage } from "./pricingMessages.js";
import "./hourlyHint.css";

/** A fixed price equal to the usual hourly rate is often an hourly job. Said beside the field, it takes one tap to correct. */
export function HourlyHint({ side, mode, amount, onUseHourly }) {
  const { language } = useTranslation();
  const isUsualRate = String(amount ?? "").trim() !== "" && Number(amount) === Number(defaultHourlyRates[side]);
  if (mode !== PRICING_FIXED || !isUsualRate) return null;
  function changeToHourly(event) {
    // The answer removes this button, so the focus moves to the field that now says "Hourly".
    const field = event.currentTarget.closest("p").parentElement.querySelector("select");
    onUseHourly();
    field?.focus({ preventScroll: true });
  }
  return (
    <p className="hourly-hint">
      {pricingMessage(language, "usualHourlyRate", { value: formatPrice(Number(amount)) })}{" "}
      <button className="button button--text" type="button" onClick={changeToHourly}>{pricingMessage(language, "useHourly")}</button>
    </p>
  );
}
