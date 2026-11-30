import { expect, it } from "vitest";
import { jobScheduleAvailability } from "./jobScheduleAvailability.js";

const job = { operationalStatus: "ASSIGNED" };
const blank = { status: "DRAFT", draft: { revision: 0 }, evidence: [] };

it.each([
  ["no checklist", null],
  ["a blank checklist", blank],
  ["a blank checklist without a saved draft", { status: "DRAFT", draft: null }],
])("allows a new date with %s", (_, run) => {
  expect(jobScheduleAvailability(job, { run })).toBeNull();
});

it.each([
  ["saved answers", { ...blank, draft: { revision: 1 } }],
  ["photos", { ...blank, evidence: [{ evidenceId: "photo" }] }],
  ["a submitted checklist", { ...blank, status: "READY_FOR_REVIEW" }],
])("locks the date with %s", (_, run) => {
  expect(jobScheduleAvailability(job, { run })).toBe("jobs.scheduleLockedByChecklist");
});
