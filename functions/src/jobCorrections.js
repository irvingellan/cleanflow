import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

export function correctionReason(reason) {
  const note = typeof reason === "string" ? reason.trim() : "";
  if (note.length < 3 || note.length > 200 || /[\p{Cc}\p{Cs}]/u.test(note)) {
    throw new HttpsError("invalid-argument", "A plain-text reason of 3 to 200 characters is required.");
  }
  return note;
}

export function appendJobCorrection(transaction, jobRef, correction) {
  transaction.create(jobRef.collection("corrections").doc(), {
    ...correction,
    at: FieldValue.serverTimestamp(),
  });
}

export function jobHasPayoutMarker(job) {
  return Boolean(job.payoutId || job.payoutPaidAt || Object.keys(job.payoutIdsByCleaner ?? {}).length);
}

export function jobPayoutRecords(transaction, organization, jobId) {
  return transaction.get(organization.collection("payouts").where("jobIds", "array-contains", jobId));
}

export function cleanerWasPaid(job, cleanerId, records) {
  return Boolean(job.payoutId || job.payoutPaidAt || job.payoutIdsByCleaner?.[cleanerId])
    || records.docs.some(doc => {
      const payout = doc.data();
      return !payout.cleanerId || payout.cleanerId === cleanerId;
    });
}
