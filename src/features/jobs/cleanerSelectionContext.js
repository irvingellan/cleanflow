import { blockAtScheduledStart } from "../availability/availabilityModel.js";
import { getAssignedCleanerIds, isAssignmentAwareJob } from "./jobCompatibility.js";

export const cleanerSelectionHistoryLimit = 40;
export const cleanerSelectionScheduleLimit = 60;
export const committedCleanerStatuses = ["ASSIGNED", "IN_PROGRESS", "COMPLETED"];

const completionDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
});

function completedDate(timestamp) {
  const date = timestamp?.toDate?.();
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null;
  const parts = Object.fromEntries(completionDate.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function assignedIds(job) {
  if (isAssignmentAwareJob(job)) return getAssignedCleanerIds(job);
  return typeof job.assignedCleanerId === "string" && job.assignedCleanerId.trim()
    ? [job.assignedCleanerId.trim()] : [];
}

/** Expose only the context needed by the manager picker. */
export function projectCleanerSelectionContext(target, scheduleRows, historyRows, blocks = []) {
  const context = new Map();
  const factsFor = (cleanerId) => {
    if (!context.has(cleanerId)) {
      context.set(cleanerId, { sameDayServices: [], completedHereCount: 0, lastCompletedHereDate: null });
    }
    return context.get(cleanerId);
  };
  for (const job of scheduleRows.slice(0, cleanerSelectionScheduleLimit)) {
    if (job.id === target.jobId || job.archivedAt || job.scheduledDate !== target.scheduledDate
      || !committedCleanerStatuses.includes(job.operationalStatus)) continue;
    const start = typeof job.scheduledStart === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(job.scheduledStart)
      ? job.scheduledStart : null;
    const atThisHouse = Boolean(target.propertyId) && job.propertyId === target.propertyId;
    const propertyName = job.propertyName || null;
    for (const id of assignedIds(job)) {
      const { sameDayServices } = factsFor(id);
      if (!sameDayServices.some((service) => service.start === start
        && service.atThisHouse === atThisHouse && service.propertyName === propertyName)) {
        sameDayServices.push({ start, propertyName, atThisHouse });
      }
    }
  }
  for (const job of historyRows.slice(0, cleanerSelectionHistoryLimit)) {
    if (job.id === target.jobId || job.propertyId !== target.propertyId || job.operationalStatus !== "COMPLETED") continue;
    const date = completedDate(job.completedAt);
    if (!date) continue;
    for (const id of assignedIds(job)) {
      const facts = factsFor(id);
      facts.completedHereCount += 1;
      if (facts.lastCompletedHereDate === null || date > facts.lastCompletedHereDate) {
        facts.lastCompletedHereDate = date;
      }
    }
  }
  for (const block of blocks) {
    const state = blockAtScheduledStart(block, target.scheduledDate, target.scheduledStart);
    if (state === "clear") continue;
    const facts = factsFor(block.cleanerId);
    if (!block.startTime) {
      facts.unavailability = { state: "blocked", periods: [] };
    } else {
      // A full-day block takes precedence regardless of the query's ordering.
      if (facts.unavailability?.periods.length === 0) continue;
      facts.unavailability ??= { state, periods: [] };
      const { periods } = facts.unavailability;
      if (!periods.some(({ startTime, endTime }) => startTime === block.startTime && endTime === block.endTime)) {
        periods.push({ startTime: block.startTime, endTime: block.endTime });
      }
    }
  }
  for (const facts of context.values()) {
    facts.sameDayServices.sort((a, b) => (a.start ?? "24:00").localeCompare(b.start ?? "24:00"));
    facts.unavailability?.periods.sort((a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime));
  }
  return {
    byCleanerId: Object.fromEntries(context),
    historyPartial: historyRows.length > cleanerSelectionHistoryLimit,
    schedulePartial: scheduleRows.length > cleanerSelectionScheduleLimit,
    historyLimit: cleanerSelectionHistoryLimit,
  };
}
