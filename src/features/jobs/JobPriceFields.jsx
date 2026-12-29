import { MoneyInput } from "../../components/MoneyInput.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { PRICING_FIXED, PRICING_HOURLY } from "../billing/billingStatementModel.js";
import { HourlyHint } from "../pricing/HourlyHint.jsx";
import { defaultHourlyRates } from "../pricing/hourlyDefaults.js";
import { pricingMessage } from "../pricing/pricingMessages.js";
import { serviceTypeMessage } from "./serviceTypeMessages.js";

export function JobPriceFields({ values, onChange, disabled, clientOnly = false, cleanerOnly = false }) {
  const { translate, language } = useTranslation();
  const fields = cleanerOnly ? [] : [["clientMode", "clientPrice"]];
  if (!clientOnly) fields.push(["cleanerMode", "cleanerPayout"]);
  const sideOf = (amountKey) => (amountKey === "clientPrice" ? "client" : "cleaner");
  // Switching to hourly prefills the standard rate; a fixed amount is not an hourly rate.
  function changeMode(event, amountKey) {
    onChange(event);
    if (event.target.value === PRICING_HOURLY && values[event.target.name] !== PRICING_HOURLY) {
      onChange({ target: { name: amountKey, value: defaultHourlyRates[sideOf(amountKey)] } });
    }
  }
  return (
    <div className="form-row">
      {fields.map(([modeKey, amountKey]) => (
        <div key={modeKey}>
          <label>
            {serviceTypeMessage(language, modeKey)}
            <select name={modeKey} value={values[modeKey]} onChange={(event) => changeMode(event, amountKey)} disabled={disabled}>
              <option value={PRICING_FIXED}>{pricingMessage(language, "fixed")}</option>
              <option value={PRICING_HOURLY}>{pricingMessage(language, "hourly")}</option>
            </select>
          </label>
          <label>
            {values[modeKey] === PRICING_HOURLY
              ? serviceTypeMessage(language, amountKey + "Hourly")
              : amountKey === "cleanerPayout" && values.fixedPerCleaner ? pricingMessage(language, "teamAmount")
              : translate("jobs." + amountKey)}
            <MoneyInput name={amountKey}
              value={values[amountKey]} onChange={onChange} disabled={disabled} required={clientOnly} />
          </label>
          {!disabled && <HourlyHint side={sideOf(amountKey)} mode={values[modeKey]} amount={values[amountKey]}
            onUseHourly={() => changeMode({ target: { name: modeKey, value: PRICING_HOURLY } }, amountKey)} />}
        </div>
      ))}
    </div>
  );
}
