import { httpsCallable } from "firebase/functions";
import { functions } from "../../services/firebase/client.js";

/** A null amount returns to the calculated one. */
export async function adjustCleanerPay({ jobId, assignmentId, amountCents, reason }) {
  const { data } = await httpsCallable(functions, "adjustCleanerPay", { timeout: 15_000 })({
    jobId, assignmentId, amountCents, reason,
  });
  return data;
}
