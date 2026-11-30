import { getAssignedCleanerIds } from "./jobCompatibility.js";

export const jobArchiveReasons = ["CLIENT_CANCELLED", "MISTAKE_OR_DUPLICATE", "OTHER"];
export const jobArchiveNoteMaxLength = 200;

/** Deleting a service always records why; "Other" needs a short explanation. */
export function isValidJobArchiveReason({ reason, note } = {}) {
  const text = typeof note === "string" ? note.trim() : "";
  return jobArchiveReasons.includes(reason)
    && text.length <= jobArchiveNoteMaxLength
    && (reason !== "OTHER" || text.length > 0);
}

/** Restoring keeps these fields, so the last reason stays in the record. */
export function buildJobArchiveReason({ reason, note } = {}) {
  if (!isValidJobArchiveReason({ reason, note })) {
    throw new Error("A valid reason is required to delete a service.");
  }
  return { archiveReason: reason, archiveNote: (note || "").trim() || null };
}

/** Deleting one of these removes it from a cleaner's agenda with a cancellation notice. */
export function jobArchiveNotifiesCleaner(job) {
  return ["ASSIGNED", "IN_PROGRESS"].includes(job?.operationalStatus)
    && (getAssignedCleanerIds(job).length > 0 || Boolean(job?.assignedCleanerId));
}

export function jobArchiveReasonLabel(job, translate) {
  const label = jobArchiveReasons.includes(job?.archiveReason)
    ? translate(`jobArchive.reason.${job.archiveReason}`)
    : translate("jobArchive.reasonMissing");
  return job?.archiveNote ? `${label}: ${job.archiveNote}` : label;
}

/** "Deleted on DATE by you — REASON". Only the uid is stored, so other names are left out. */
export function jobArchiveSummary(job, { translate, language, currentUid }) {
  const date = typeof job?.archivedAt?.toDate === "function"
    ? new Intl.DateTimeFormat({ pt: "pt-BR", es: "es-US" }[language] || "en-US", { dateStyle: "medium" })
      .format(job.archivedAt.toDate())
    : null;
  const byYou = Boolean(currentUid) && job?.archivedBy === currentUid;
  const key = date
    ? (byYou ? "jobArchive.deletedOnByYou" : "jobArchive.deletedOn")
    : (byYou ? "jobArchive.deletedByYou" : "jobArchive.deleted");
  return `${translate(key, { date })} — ${jobArchiveReasonLabel(job, translate)}`;
}
