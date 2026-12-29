import { formatDateRange } from "../../lib/presentation.js";

const wallTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function availabilityDateLabel(block, language) {
  return formatDateRange(block.startDate, block.endDate, language);
}

/** Jobs currently expose their scheduled start, without an end or a duration. */
export function blockAtScheduledStart(block, scheduledDate, scheduledStart) {
  if (!scheduledDate || scheduledDate < block.startDate || scheduledDate > block.endDate) return "clear";
  if (!block.startTime) return "blocked";
  if (!wallTime.test(scheduledStart)) return "unknown";
  return scheduledStart >= block.startTime && scheduledStart < block.endTime ? "blocked" : "clear";
}

export { assignedServicesInPeriod } from "../../../functions/src/unavailabilityPeriod.js";
