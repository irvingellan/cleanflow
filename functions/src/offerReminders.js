import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { cleanersAwayFor } from "./cleanerUnavailability.js";
import { requireMission2Writes } from "./mission2WriteControl.js";
import {
  cleanerInbox, cleanerInboxTypes, inboxEventId, inboxEventRecord, offerInboxGeneration, validInboxSegment,
} from "./notificationInboxEvents.js";
import { offerReminderIsDue } from "./offerReminderDue.js";

/** The reminder and its mark on the offer are one write, so two taps can never remind twice. */
async function storeReminders(transaction, database, { organization, jobId, actorUid, now }) {
  const jobRef = organization.collection("jobs").doc(jobId);
  const [snapshot, offers] = await Promise.all([transaction.get(jobRef), transaction.get(jobRef.collection("offers"))]);
  const job = snapshot.data();
  if (!job || job.organizationId !== organization.id) throw new HttpsError("not-found", "Job not found.");
  await requireMission2Writes(transaction, database);

  const unanswered = offers.docs.filter((offer) => offerReminderIsDue(offer.data(), job, now));
  const away = await cleanersAwayFor(transaction, organization, unanswered.map((offer) => offer.id), job);
  return unanswered.filter((offer) => !away.has(offer.id)).map((offer) => {
    const cleanerId = offer.id;
    const eventId = inboxEventId("cleaner-offer-reminder", organization.id, jobId, cleanerId, now);
    transaction.create(cleanerInbox(organization, cleanerId).doc(eventId), inboxEventRecord({
      eventId, organizationId: organization.id, cleanerId, jobId, type: cleanerInboxTypes.offerReminder,
      offerId: offer.id, offerGeneration: offerInboxGeneration(offer.data()),
    }));
    transaction.update(offer.ref, { remindedAt: FieldValue.serverTimestamp(), remindedByUid: actorUid });
    return { cleanerId, eventId };
  });
}

/**
 * Tells again everybody who has not answered this Job's offer. `missed` lists who has it only
 * inside the app, because no phone of hers received the notice.
 */
export async function remindUnansweredOffersForManager(database, { organizationId, jobId, actorUid, deliver, now = Date.now }) {
  if (!validInboxSegment(jobId)) throw new HttpsError("invalid-argument", "Select a Job.");
  const organization = database.collection("organizations").doc(organizationId);
  const reminders = await database.runTransaction((transaction) => (
    storeReminders(transaction, database, { organization, jobId, actorUid, now: now() })
  ));
  const reached = await Promise.all(reminders.map(({ cleanerId, eventId }) => (
    deliver(cleanerId, eventId).then((outcome) => outcome?.acceptedByFcmDevices > 0, () => false)
  )));
  return {
    reminded: reminders.map(({ cleanerId }) => cleanerId),
    missed: reminders.filter((_, index) => !reached[index]).map(({ cleanerId }) => cleanerId),
  };
}
