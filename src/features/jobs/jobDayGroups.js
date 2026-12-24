import { serviceToday } from "../weekly-close/weeklyCloseModel.js";

const byStart = (first, second) => (first.scheduledStart || "99:99").localeCompare(second.scheduledStart || "99:99");

/** Finished work belongs to the day it was finished, which is the order it is read in. */
function dayOf(job, isCompleted) {
  const finishedAt = isCompleted && job.completedAt?.toMillis?.();
  return (finishedAt && serviceToday(new Date(finishedAt))) || job.scheduledDate || "";
}

/**
 * Splits a sorted worklist by day, so each date is written once above its services.
 * Open and finished work of the same day stay in separate groups, as the list sorts them.
 */
export function groupJobsByDay(jobs) {
  const groups = new Map();

  for (const job of jobs) {
    const isCompleted = job.operationalStatus === "COMPLETED";
    const date = dayOf(job, isCompleted);
    const key = `${isCompleted ? "completed" : "open"}-${date || "undated"}`;
    if (!groups.has(key)) groups.set(key, { key, date, isCompleted, jobs: [] });
    groups.get(key).jobs.push(job);
  }

  for (const group of groups.values()) {
    if (group.isCompleted) group.jobs.sort(byStart);
  }
  return [...groups.values()];
}
