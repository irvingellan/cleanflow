import { resolveJobPricing } from "../pricing/pricingModel.js";
import { withHourlyServiceDefaults } from "../pricing/hourlyDefaults.js";
import { jobPriceFormValues, readJobPriceForm } from "./jobPricingForm.js";

/** The amounts a new service starts with for its house, type and team. A rate nobody set stays blank. */
export function newJobPriceValues({ property = null, serviceType, cleanerCount = 1 }) {
  const rates = resolveJobPricing({ serviceType }, { property, cleanerCount });
  return withHourlyServiceDefaults(jobPriceFormValues(rates), serviceType, rates);
}

/** What createJob receives for the values of the new-service form, or null when an amount is invalid. */
export function newJobInput(property, values) {
  const prices = readJobPriceForm(values);
  if (!prices) return null;
  const cleanerCount = Number(values.requiredCleanerCount);
  return {
    propertyId: property.id,
    propertyName: property.name ?? "",
    ...(property.clientId ? { clientId: property.clientId } : {}),
    clientName: property.clientName ?? "",
    serviceType: values.serviceType,
    scheduledDate: values.scheduledDate,
    scheduledStart: values.scheduledStart,
    ...prices,
    notes: values.notes.trim(),
    guestName: values.guestName,
    ...(cleanerCount > 1 ? { requiredCleanerCount: cleanerCount } : {}),
  };
}
