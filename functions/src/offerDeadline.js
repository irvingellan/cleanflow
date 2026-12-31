import { isValidScheduledDate } from "./unavailabilityPeriod.js";

/**
 * When an invitation stops being answerable, or null while none was issued. The date saved with it is only the
 * minimum: a service that is still ahead still needs somebody, so its invitations last until that day is over.
 * UTC-12 is the last place where the day ends, so this never cuts an evening short in any company's city.
 */
export function offerDeadlineMs(offer, job) {
  const issuedUntil = offer?.publicOfferExpiresAt?.toMillis?.();
  if (!Number.isFinite(issuedUntil)) return null;
  return isValidScheduledDate(job?.scheduledDate)
    ? Math.max(issuedUntil, Date.parse(`${job.scheduledDate}T23:59:59-12:00`)) : issuedUntil;
}
