import { dayHeading, formatDate, formatServiceTime } from "../../lib/presentation.js";
import { serviceToday } from "../weekly-close/weeklyCloseModel.js";
import { serviceTypeLabel } from "./serviceTypeMessages.js";

/** Day, time and kind of a service, for the line under a title. "Today" or the weekday first: a date alone takes a second to place. */
export function ServiceWhen({ job, language, translate }) {
  const day = dayHeading(job.scheduledDate, serviceToday(), language)?.title;
  const date = formatDate(job.scheduledDate, translate, language);
  return (
    <>
      <span>{day ? `${day}, ${date}` : date}</span>
      {job.scheduledStart && <span>{formatServiceTime(job.scheduledStart, language) ?? job.scheduledStart}</span>}
      <span>{serviceTypeLabel(language, job.serviceType)}</span>
    </>
  );
}
