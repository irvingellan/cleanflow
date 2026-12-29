import { withReadDeadline } from "../../services/firebase/serverReads.js";
import { getClientContact } from "../clients/clientService.js";
import { getClientPeriodJobs } from "../jobs/jobService.js";
import { getPropertyAddressesById } from "../properties/propertyService.js";
import { serviceToday } from "../weekly-close/weeklyCloseModel.js";
import { buildStatementDraft } from "./billingStatementModel.js";
import { getStatementSettings } from "./statementRecords.js";

const propertiesPerRead = 30;

async function propertiesOf(jobs) {
  const ids = [...new Set(jobs.map((job) => job.propertyId).filter((id) => typeof id === "string" && id && !id.includes("/")))];
  const groups = [];
  for (let index = 0; index < ids.length; index += propertiesPerRead) groups.push(ids.slice(index, index + propertiesPerRead));
  return (await withReadDeadline(Promise.all(groups.map((group) => getPropertyAddressesById(group))))).flat();
}

/** Reads one client's statement for some dates, with what the company keeps for all of them. Nothing is written. */
export async function loadClientStatement(client, period) {
  try {
    return await readStatement(client, period);
  } catch (error) {
    // Safari can send a read through a connection already closed: the next one goes through a new one.
    if (!["unknown", "unavailable"].includes(error?.code)) throw error;
    return readStatement(client, period);
  }
}

async function readStatement({ clientId, clientName }, period) {
  const [contact, jobs, settings] = await Promise.all([
    getClientContact(clientId), getClientPeriodJobs(clientId, period), getStatementSettings(),
  ]);
  const draft = buildStatementDraft({
    client: { id: clientId, name: contact?.name || clientName },
    period, jobs, properties: await propertiesOf(jobs), today: serviceToday(),
  });
  return { draft, settings, phone: contact?.whatsapp || contact?.phone || "", paymentWeekday: contact?.paymentWeekday ?? null };
}
