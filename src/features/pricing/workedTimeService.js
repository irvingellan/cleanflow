import { collection, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../../services/firebase/client.js";
import { currentOrganizationId } from "../../services/organization/currentOrganization.js";

export async function approveWorkedTime(jobId, assignmentId, minutes) {
  const { data } = await httpsCallable(functions, "approveWorkedTime", { timeout: 15_000 })({ jobId, assignmentId, minutes });
  return data;
}

export async function refreshApprovedClientHours(jobId, assignmentId) {
  const { data } = await httpsCallable(functions, "approveWorkedTime", { timeout: 15_000 })({ jobId, assignmentId, refreshClientHours: true });
  return data;
}

export async function removeWorkedTimeApproval(jobId, assignmentId) {
  const { data } = await httpsCallable(functions, "removeWorkedTimeApproval", { timeout: 15_000 })({ jobId, assignmentId });
  return data;
}

/**
 * The app's background record of each cleaner's checklist activity on this service,
 * keyed by cleaner ID. Only the server writes it; managers read it to compare with
 * the hours the cleaner reported.
 */
export function subscribeToJobWorkActivity(jobId, onChange, onError) {
  const reference = collection(db, "organizations", currentOrganizationId(), "jobs", jobId, "workActivity");
  // Only server answers: an offline, empty cache must not read as "no activity".
  return onSnapshot(reference, { includeMetadataChanges: true }, snapshot => {
    if (!snapshot.metadata.fromCache) onChange(Object.fromEntries(snapshot.docs.map(record => [record.id, record.data()])));
  }, onError);
}
