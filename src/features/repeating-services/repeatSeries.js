import { isArchived } from "../../lib/archiveState.js";
import { blockAtScheduledStart } from "../availability/availabilityModel.js";
import { addDaysToKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { isAutomaticOfferJob } from "../jobs/automaticOffers.js";
import { isJobFilled, requiredCleanerCount, rosterCleanerIds } from "../jobs/offerSlots.js";
import { normalizeRepeat } from "./repeatDates.js";

/** How long before its last day a repetition asks for more dates, here and on Home. */
export const repeatNoticeDays = 14;

const isLive = (job) => !isArchived(job) && job.operationalStatus !== "CANCELLED";

/**
 * The repetition of one service, from the services of its house: what comes after this one, where it ends,
 * and which service the next dates copy. Null for a service that does not repeat.
 */
export function readRepeatSeries(job, houseJobs, today) {
  const repeat = normalizeRepeat(job.repeat);
  if (!repeat) return null;
  const { seriesId, endsOn: _endOfThisOne, ...rule } = repeat;
  const services = houseJobs.filter((other) => other.repeat?.seriesId === seriesId);
  const live = services.filter(isLive);
  const from = job.scheduledDate > today ? job.scheduledDate : today;
  const ends = services.filter((other) => other.repeat.endsOn);
  const endsOn = ends.map((other) => other.repeat.endsOn).sort().at(-1) ?? null;
  const model = live.at(-1) ?? null;
  return {
    seriesId, rule, endsOn, model, endIds: ends.map(({ id }) => id),
    following: live.filter((other) => other.id !== job.id && other.scheduledDate >= from),
    // The planned end keeps "every two weeks" on the right week, even when the last service was moved.
    continuesAfter: endsOn ?? model?.scheduledDate ?? job.scheduledDate,
  };
}

/** "soon" in its last days, "past" after them, and null while there is time or once it was stopped. */
export function repeatEnding(endsOn, today) {
  if (!endsOn || endsOn > addDaysToKey(today, repeatNoticeDays)) return null;
  return endsOn < today ? "past" : "soon";
}

/** The same limits the server checks before one cleaner joins several services at once. */
export function servicesWithoutCleaner(jobs, cleanerId) {
  return jobs.filter((job) => job.schemaVersion === 2 && ["UNASSIGNED", "ASSIGNED"].includes(job.operationalStatus)
    && !isAutomaticOfferJob(job) && !job.manualReplacementOffer && !isJobFilled(job) && !rosterCleanerIds(job).includes(cleanerId));
}

/**
 * On Home, one decision covers a repetition without a cleaner, so its next service speaks for the others.
 * For each service without a cleaner from today on: which one speaks for it, on what day, and for how many.
 */
export function openRepeats(openJobs, today) {
  const bySeries = new Map();
  const byJob = new Map();
  for (const { id, repeat, operationalStatus, scheduledDate } of openJobs) {
    const seriesId = normalizeRepeat(repeat)?.seriesId;
    if (!seriesId || operationalStatus !== "UNASSIGNED" || !(scheduledDate >= today)) continue;
    if (!bySeries.has(seriesId)) bySeries.set(seriesId, { nextId: id, nextDate: scheduledDate, count: 0 });
    const open = bySeries.get(seriesId);
    open.count += 1;
    byJob.set(id, open);
  }
  return byJob;
}

export function isDeletable(job) {
  return !isArchived(job) && ["UNASSIGNED", "OFFERED", "ASSIGNED"].includes(job.operationalStatus);
}

/** A new service like this one. The guest and everything that happened on its day stay behind. */
export function copiedJobInput(job) {
  const { propertyId, propertyName = "", clientId, clientName = "", serviceType, scheduledStart, notes = "", clientPrice, cleanerPayout, billing, pay } = job;
  return {
    propertyId, propertyName, ...(clientId && { clientId }), clientName, serviceType, scheduledStart, notes, clientPrice, cleanerPayout,
    billing: billing?.mode ? { mode: billing.mode, hourlyRateCents: billing.hourlyRateCents } : undefined,
    pay, requiredCleanerCount: requiredCleanerCount(job),
  };
}

/** Her days off start unmarked. Another service on the same day is only something to check: many cleaners do two. */
export function cleanerDays(jobs, { cleanerId, blocks, cleanerJobs, choices }) {
  return jobs.map((job) => {
    const isOff = blocks.some((block) => block.cleanerId === cleanerId
      && blockAtScheduledStart(block, job.scheduledDate, job.scheduledStart) !== "clear");
    const isBusy = cleanerJobs.some((other) => other.id !== job.id && other.scheduledDate === job.scheduledDate
      && ["ASSIGNED", "IN_PROGRESS"].includes(other.operationalStatus));
    return { key: job.id, date: job.scheduledDate, isOff, isBusy, isSelected: choices[job.id] ?? !isOff };
  });
}
