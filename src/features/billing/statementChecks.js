import { defaultHourlyRates } from "../pricing/hourlyDefaults.js";
import { centsFromDollars, PRICING_FIXED } from "./billingStatementModel.js";

const usualHourlyCents = centsFromDollars(Number(defaultHourlyRates.client));

/** Fixed prices equal to the usual hourly rate: often an hourly job whose price was typed as a fixed one. */
export function linesToCheck(lines) {
  return lines.filter(({ mode, baseCents }) => mode === PRICING_FIXED && baseCents === usualHourlyCents);
}
