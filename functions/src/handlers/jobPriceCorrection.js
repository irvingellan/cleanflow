import { updateJobPricingForManager } from "../jobPricingUpdate.js";
import { askCleanerPayChangeForManager } from "../cleanerPayProposal.js";
import { adjustCleanerPayForManager } from "../cleanerPayAdjustment.js";
import { correctJobPricesForManager } from "../jobPriceCorrection.js";
import { db, organizationId } from "../runtime/firebase.js";

export function correctJobPrices(request) {
  return correctJobPricesForManager(db, request, organizationId);
}

export function updateJobPricing(request) {
  return updateJobPricingForManager(db, request, organizationId);
}

export function askCleanerPayChange(request) {
  return askCleanerPayChangeForManager(db, request, organizationId);
}

export function adjustCleanerPay(request) {
  return adjustCleanerPayForManager(db, request, organizationId);
}
