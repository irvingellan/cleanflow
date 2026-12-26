import { currentOrganizationId, defaultOrganizationId } from "../../services/organization/currentOrganization.js";
import { PRICING_HOURLY } from "../billing/billingStatementModel.js";

// The first company's standard hourly rates (confirmed 2026-11-19 and 2026-11-21):
// the client pays $45/h and the cleaner earns $25/h. They only prefill an
// editable field when the manager switches a price to hourly; she can change
// them before saving, and nothing is charged or paid from these constants.
const firstCompanyRates = Object.freeze({ client: "45", cleaner: "25" });
const noRates = Object.freeze({ client: "", cleaner: "" });

// Another company never sees these amounts: its hourly fields start empty.
export function defaultHourlyRates() {
  return currentOrganizationId() === defaultOrganizationId ? firstCompanyRates : noRates;
}

// Gabi (2026-11-25): move-out, post-construction and touch-up jobs are usually
// billed by the hour. Selecting one of them prefills hourly on each side that has
// no saved property rate. The amounts stay editable before saving. It is the first
// company's own habit, so it applies only there.
export const hourlyByDefaultServiceTypes = Object.freeze(["MOVE_IN_OUT", "POST_CONSTRUCTION", "AIRBNB_TOUCH_UP"]);

export function withHourlyServiceDefaults(values, serviceType, rates) {
  if (currentOrganizationId() !== defaultOrganizationId || !hourlyByDefaultServiceTypes.includes(serviceType)) return values;
  const standard = defaultHourlyRates();
  const next = { ...values };
  if (rates?.client?.state !== "ready") Object.assign(next, { clientMode: PRICING_HOURLY, clientPrice: standard.client });
  if (rates?.cleaner?.state !== "ready") {
    Object.assign(next, { cleanerMode: PRICING_HOURLY, cleanerPayout: standard.cleaner, fixedPerCleaner: false });
  }
  return next;
}
