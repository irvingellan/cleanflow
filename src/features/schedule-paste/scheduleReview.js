import { defaultServiceType } from "../../../functions/src/serviceTypes.js";
import { newJobInput, newJobPriceValues } from "../jobs/newJob.js";
import { readJobPriceForm } from "../jobs/jobPricingForm.js";
import { addDays, daysBetween } from "./scheduleDates.js";
import { foldText } from "./scheduleTextScan.js";

// The same start the new-service form suggests.
export const assumedStart = "11:00";
const farAheadDays = 180;
const longestPeriodDays = 31;
const liveStatuses = new Set(["UNASSIGNED", "OFFERED", "ASSIGNED", "IN_PROGRESS", "COMPLETED"]);
// The other notes only inform: "stay", "otherTime" and "nextDay".
const notesToCheck = new Set(["houseGuess", "dateGuess", "cancels", "moves", "corrects", "weekdayMismatch", "arrival", "repeats", "past", "farAhead", "removedBefore", "repeated", "unsure", "today"]);

const isLive = (job) => !job.archivedAt && liveStatuses.has(job.operationalStatus);

/** Rows asking the same thing share one answer: an unknown name, the same doubtful houses, or no house at all. */
function houseQuestion({ propertyId, houseText, propertyOptions }) {
  if (propertyId) return null;
  return propertyOptions.length ? `options:${propertyOptions.join("|")}` : `name:${foldText(houseText)}`;
}

/** The first answer counts for every row with the same question; the other rows can still be changed one by one. */
export function chooseHouse({ edits, answers }, row, propertyId) {
  const shared = row.houseQuestion && answers[row.houseQuestion];
  if (row.houseQuestion && (!shared || shared.key === row.key)) {
    return { edits, answers: { ...answers, [row.houseQuestion]: { key: row.key, propertyId } } };
  }
  return { edits: { ...edits, [row.key]: { ...edits[row.key], propertyId } }, answers };
}

/**
 * Compares what the text says with the schedule. Only "ready" rows start marked;
 * everything doubtful waits for the manager, who can still mark it.
 */
export function reviewSchedule({ services, properties, jobs, edits, answers = {}, today }) {
  const propertiesById = new Map(properties.map((property) => [property.id, property]));
  const planned = new Set();

  return services.map((service) => {
    const edit = edits[service.key] ?? {};
    const sharedQuestion = houseQuestion(service);
    const answeredHouse = edit.propertyId ?? answers[sharedQuestion]?.propertyId;
    const property = propertiesById.get(answeredHouse ?? service.propertyId) ?? null;
    const date = edit.date ?? service.date;
    const serviceType = edit.serviceType ?? service.serviceType ?? defaultServiceType;
    const cleanerCount = edit.cleanerCount ?? service.cleanerCount ?? 1;
    const time = edit.time ?? service.time ?? assumedStart;
    const isTimeAssumed = !edit.time && !service.time;
    const prices = property ? newJobPriceValues({ property, serviceType, cleanerCount }) : null;
    const question = !property ? "house" : !date ? "date" : !readJobPriceForm(prices) ? "price" : null;

    // A chosen day settles every doubt about the date, but not a request to cancel, move or correct.
    const notes = service.notes.filter((note) => !edit.date || ["cancels", "moves", "corrects"].includes(note));
    if (service.isHouseGuess && property && !answeredHouse) notes.push("houseGuess");
    let existing = null;
    let nearby = null;
    if (property && date) {
      const sameHouse = jobs.filter((job) => job.propertyId === property.id);
      const sameDay = sameHouse.filter((job) => job.scheduledDate === date);
      existing = sameDay.find((job) => isLive(job) && job.scheduledStart === time) ?? sameDay.find(isLive) ?? null;
      if (existing && !isTimeAssumed && existing.scheduledStart && existing.scheduledStart !== time) notes.push("otherTime");
      if (!existing && sameDay.length) notes.push("removedBefore");
      if (date < today) notes.push("past");
      if (date === today && isTimeAssumed) notes.push("today");
      if (daysBetween(today, date) > farAheadDays) notes.push("farAhead");
      if (planned.has(`${property.id}|${date}`)) notes.push("repeated");
      planned.add(`${property.id}|${date}`);
      nearby = existing ? null : sameHouse.find((job) => isLive(job) && [addDays(date, -1), addDays(date, 1)].includes(job.scheduledDate)) ?? null;
      if (nearby) notes.push("nextDay");
    }

    const status = question ? "question" : existing ? "scheduled" : notes.some((note) => notesToCheck.has(note)) ? "check" : "ready";
    return {
      key: service.key, source: service.source, heading: service.heading, houseText: service.houseText, houseQuestion: sharedQuestion,
      propertyOptions: service.propertyOptions.map((id) => propertiesById.get(id)).filter(Boolean),
      dateOptions: edit.date ? null : service.dateOptions, dateChoices: service.dateChoices, stayFrom: edit.date ? null : service.stayFrom,
      property, date, time, isTimeAssumed, serviceType, cleanerCount, guestName: service.guestName, prices,
      question, notes, existing, nearby, status,
      canCreate: !question, isSelected: !question && (edit.isSelected ?? status === "ready"),
    };
  });
}

/** Exactly what the new-service form saves. The pasted text never goes along: cleaners can read a service's notes. */
export function rowToJobInput(row) {
  return newJobInput(row.property, {
    ...row.prices, serviceType: row.serviceType, scheduledDate: row.date, scheduledStart: row.time,
    guestName: row.guestName, notes: "", requiredCleanerCount: String(row.cleanerCount),
  });
}

/** The stretches of the schedule to read: every date with the day before and the day after it. */
export function agendaPeriods(dates) {
  const periods = [];
  for (const date of [...new Set(dates.filter(Boolean))].sort()) {
    const current = periods.at(-1);
    if (current && daysBetween(current.start, date) < longestPeriodDays) current.end = addDays(date, 1);
    else periods.push({ start: addDays(date, -1), end: addDays(date, 1) });
  }
  return periods;
}
