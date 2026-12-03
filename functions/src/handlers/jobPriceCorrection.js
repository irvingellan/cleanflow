import { correctJobPricesForManager } from "../jobPriceCorrection.js";
import { db } from "../runtime/firebase.js";
import { organizationIdForRequest } from "../runtime/organization.js";

export function correctJobPrices(request) {
  return correctJobPricesForManager(db, request, organizationIdForRequest(request));
}
