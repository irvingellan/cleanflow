import { updateJobPricingForManager } from "../jobPricingUpdate.js";
import { adjustCleanerPayForManager } from "../cleanerPayAdjustment.js";
import { correctJobPricesForManager } from "../jobPriceCorrection.js";
import { db } from "../runtime/firebase.js";
import { organizationIdForRequest } from "../runtime/organization.js";

export function correctJobPrices(request) {
  return correctJobPricesForManager(db, request, organizationIdForRequest(request));
}

export function updateJobPricing(request) {
  return updateJobPricingForManager(db, request, organizationIdForRequest(request));
}

export function adjustCleanerPay(request) {
  return adjustCleanerPayForManager(db, request, organizationIdForRequest(request));
}
