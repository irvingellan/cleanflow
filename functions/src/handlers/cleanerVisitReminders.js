import { logger } from "firebase-functions";
import { deliverVisitReminders } from "../cleanerVisitReminders.js";
import { addCalendarDays, localDateKey, pilotReminderTimezone } from "../managerReminders.js";
import { managerInboxTypes } from "../notificationInboxEvents.js";
import { db, liveMessaging, organizationReference } from "../runtime/firebase.js";
import { cleanerPushMode } from "./cleanerPush.js";
import { deliverManagerReminder } from "./managerNotifications.js";

const listedCleaners = 5;

export async function processCleanerVisitReminders({
  now = new Date(), sendFcm = (messages) => liveMessaging().sendEach(messages),
} = {}) {
  const organization = organizationReference();
  const targetDate = addCalendarDays(localDateKey(now), 1);
  const result = await deliverVisitReminders({
    database: db, organization, mode: cleanerPushMode(), targetDate, sendFcm, logger,
  });
  if (!result) return { targetDate, skipped: "nothing-to-remind" };

  const { jobCount, reached, missed } = result;
  const unreached = await Promise.all(missed.slice(0, listedCleaners).map((id) => organization.collection("cleaners").doc(id).get()));
  return deliverManagerReminder({
    type: managerInboxTypes.reminded, targetDate, timezone: pilotReminderTimezone,
    jobCount, attentionCount: missed.length, reached, notReached: missed.length,
    // Names stay inside the app: the push and the log carry only the counts.
    summary: {
      reached, notReached: missed.length,
      names: unreached.map((cleaner) => cleaner.data()?.name).filter((name) => typeof name === "string" && name),
    },
  });
}

export function sendCleanerVisitReminders() {
  return processCleanerVisitReminders();
}
