import { FieldValue } from "firebase-admin/firestore";

/**
 * Background record of when a cleaner worked in the app, one document per
 * cleaner and service: organizations/{org}/jobs/{job}/workActivity/{cleanerId}.
 *
 * It is written only by the server, with server time, while the cleaner saves
 * a checklist answer, saves a photo or sends the checklist: first action, first
 * photo, last action and first send. It is kept apart
 * from the hours the cleaner reports, so the two can be compared later. It is
 * not an arrival time: the first action happens after she opens the checklist.
 * No trigger listens to this path, so recording it never rebuilds the agenda.
 */
export const workActivityRefreshMilliseconds = 5 * 60 * 1000;
export const workActivitySources = Object.freeze({ answer: "CHECKLIST_ANSWER", photo: "CHECKLIST_PHOTO", sent: "CHECKLIST_SENT" });

// Same limits as a checklist capability's cleaner ID, plus Firestore's reserved names.
function validDocumentId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 256 && !id.includes("/")
    && id !== "." && id !== ".." && !/^__.*__$/.test(id);
}

export function workActivityReference(database, organizationId, jobId, cleanerId) {
  if (![organizationId, jobId, cleanerId].every(validDocumentId)) return null;
  return database.doc(`organizations/${organizationId}/jobs/${jobId}/workActivity/${cleanerId}`);
}

function milliseconds(value) {
  return typeof value?.toMillis === "function" ? value.toMillis() : null;
}

/**
 * Call after every transaction read and before the first write. `snapshot` is
 * the read of `reference`. The last action moves at most every 5 minutes, so
 * each tap on the checklist does not add a write. The first saved photo and the
 * first send are kept once set; sending the checklist always moves the last action.
 */
export function recordWorkActivity(transaction, reference, snapshot, { organizationId, jobId, cleanerId, now, source }) {
  if (!reference) return;
  const at = FieldValue.serverTimestamp();
  const sent = source === workActivitySources.sent;
  const photo = source === workActivitySources.photo;
  const current = snapshot?.exists ? snapshot.data() : null;
  if (!current) {
    transaction.create(reference, {
      organizationId, jobId, cleanerId,
      firstActionAt: at, firstActionSource: source, lastActionAt: at,
      ...(photo && { firstPhotoAt: at }),
      ...(sent && { checklistSentAt: at }),
    });
    return;
  }
  const last = milliseconds(current.lastActionAt);
  const stale = current.lastActionAt == null || (last !== null && now.getTime() - last >= workActivityRefreshMilliseconds);
  const update = {
    ...((sent || stale) && { lastActionAt: at }),
    // The first photo is often taken on arrival, so it is kept as its own start signal.
    ...(photo && !current.firstPhotoAt && { firstPhotoAt: at }),
    ...(sent && !current.checklistSentAt && { checklistSentAt: at }),
  };
  if (Object.keys(update).length) transaction.update(reference, update);
}
