import { formatDateRange } from "../../lib/presentation.js";

export function availabilityDateLabel(block, language) {
  return formatDateRange(block.startDate, block.endDate, language);
}

export { assignedServicesInPeriod, blockAtScheduledStart } from "../../../functions/src/unavailabilityPeriod.js";
