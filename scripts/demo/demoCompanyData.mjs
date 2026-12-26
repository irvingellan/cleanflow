// Fictional data for the public demonstration company.
//
// Every name, address, phone number and e-mail here is invented. Phone numbers use
// the 555-01xx range reserved for fiction, e-mails use example.com, and every
// address is in the invented "Example City". Dates are relative to the day the
// seed runs, so the demo always shows a recent history and an upcoming schedule.
import { buildCurrentJobCreateData } from "../../src/features/jobs/jobCompatibility.js";
import { defaultOrganizationId, isOrganizationId } from "../../src/services/organization/currentOrganization.js";

export const demoOrganizationId = "sample-cleaning-demo";
export const demoCompanyName = "Sample Cleaning Co.";
export const demoManagerEmail = "manager@sample-cleaning.example.com";

const clients = [
  ["northstar", "Northstar Stays", "bookings@northstar-stays.example.com", "EMAIL"],
  ["bluebird", "Bluebird Rentals", "ops@bluebird-rentals.example.com", "WHATSAPP"],
  ["coastal-key", "Coastal Key Management", "team@coastal-key.example.com", "EMAIL"],
  ["dana-whitfield", "Dana Whitfield", "dana.whitfield@example.com", "PHONE"],
  ["marco-ilves", "Marco Ilves", "marco.ilves@example.com", "WHATSAPP"],
  ["priya-raman", "Priya Raman", "priya.raman@example.com", "EMAIL"],
  ["oakline-offices", "Oakline Offices", "facilities@oakline.example.com", "EMAIL"],
  ["harlow-family", "The Harlow Family", "harlow.family@example.com", "PHONE"],
  ["seaside-retreats", "Seaside Retreats", "hello@seaside-retreats.example.com", "WHATSAPP"],
  ["june-okafor", "June Okafor", "june.okafor@example.com", "EMAIL"],
];

// [id, name, client, service type, client price, cleaner pay, weekly visits]
const properties = [
  ["lantern-loft", "Lantern Loft", "northstar", "AIRBNB_TOUCH_UP", 160, 85, 2],
  ["cedar-cottage", "Cedar Cottage", "northstar", "STANDARD", 210, 110, 2],
  ["tidepool-suite", "Tidepool Suite", "northstar", "AIRBNB_TOUCH_UP", 145, 75, 2],
  ["sunset-bungalow", "Sunset Bungalow", "bluebird", "STANDARD", 240, 125, 1],
  ["canyon-retreat", "Canyon Retreat", "bluebird", "DEEP_CLEANING", 390, 200, 0.5],
  ["palm-court-4b", "Palm Court 4B", "coastal-key", "STANDARD", 180, 95, 1],
  ["palm-court-7a", "Palm Court 7A", "coastal-key", "STANDARD", 180, 95, 1],
  ["harbor-view", "Harbor View House", "coastal-key", "AIRBNB_TOUCH_UP", 200, 105, 1.5],
  ["whitfield-home", "Whitfield Home", "dana-whitfield", "STANDARD", 230, 120, 0.5],
  ["ilves-apartment", "Ilves Apartment", "marco-ilves", "STANDARD", 150, 80, 0.5],
  ["raman-townhouse", "Raman Townhouse", "priya-raman", "DEEP_CLEANING", 320, 165, 0.25],
  ["oakline-floor-2", "Oakline Offices, Floor 2", "oakline-offices", "STANDARD", 280, 140, 1],
  ["oakline-floor-3", "Oakline Offices, Floor 3", "oakline-offices", "STANDARD", 280, 140, 1],
  ["harlow-house", "Harlow House", "harlow-family", "STANDARD", 260, 135, 0.5],
  ["dune-cabin", "Dune Cabin", "seaside-retreats", "AIRBNB_TOUCH_UP", 170, 90, 1.5],
  ["driftwood-villa", "Driftwood Villa", "seaside-retreats", "AIRBNB_TOUCH_UP", 260, 135, 1],
  ["shell-studio", "Shell Studio", "seaside-retreats", "AIRBNB_TOUCH_UP", 120, 65, 1],
  ["okafor-condo", "Okafor Condo", "june-okafor", "STANDARD", 175, 90, 0.5],
  ["maple-duplex", "Maple Duplex", "bluebird", "MOVE_IN_OUT", 420, 215, 0.15],
  ["birch-lane-new", "Birch Lane New Build", "dana-whitfield", "POST_CONSTRUCTION", 540, 270, 0.1],
];

// [id, name, language, team type, payment method]
const cleaners = [
  ["ana-souza", "Ana Souza", "pt", "SOLO", "ZELLE"],
  ["lucia-romero", "Lucía Romero", "es", "SOLO", "VENMO"],
  ["grace-miller", "Grace Miller", "en", "SOLO", "ZELLE"],
  ["mariana-costa", "Mariana Costa", "pt", "COUPLE", "CASH"],
  ["diego-herrera", "Diego Herrera", "es", "SOLO", "ZELLE"],
  ["emma-clarke", "Emma Clarke", "en", "SOLO", "CHECK"],
  ["rosa-delgado", "Rosa Delgado", "es", "TEAM", "VENMO"],
  ["beatriz-lima", "Beatriz Lima", "pt", "SOLO", "ZELLE"],
  ["noah-bennett", "Noah Bennett", "en", "SOLO", "CASH"],
];

const streets = ["Lantern Way", "Gull Street", "Seabreeze Court", "Juniper Road", "Harbor Lane", "Willow Terrace",
  "Kestrel Avenue", "Coral Drive", "Meadow Path", "Bayberry Place"];
const startTimes = ["08:30", "09:00", "10:00", "11:00", "12:30", "14:00"];
const issueTexts = [
  ["SUPPLIES", "Paper towels and dish soap are running low."],
  ["BROKEN_ITEM", "The bathroom fan makes a loud noise."],
  ["ACCESS", "The lockbox code did not work on the first try."],
  ["HEAVY_CLEANING", "Kitchen needed extra time after a large party."],
];

/** A small deterministic generator, so every reset produces the same company. */
function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function dateKeyPlus(today, days) {
  const [year, month, day] = today.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, 12));
  return date.toISOString().slice(0, 10);
}

/** Noon UTC of a date key plus a number of hours: a stable instant for timestamps. */
function instant(dateKey, hours = 0) {
  return new Date(`${dateKey}T12:00:00Z`).getTime() + hours * 3_600_000;
}

function phone(index) {
  return `+1 (619) 555-01${String(10 + index).padStart(2, "0")}`;
}

/**
 * Builds the whole company as plain records. Timestamps are milliseconds since
 * the epoch, so the writer decides how to store them (Admin SDK Timestamps).
 */
export function buildDemoCompany({ organizationId = demoOrganizationId, today, historyDays = 182, futureDays = 45 } = {}) {
  if (!isOrganizationId(organizationId) || organizationId === defaultOrganizationId) {
    throw new Error("The demo company needs its own organization ID, never the default one.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today ?? "")) throw new Error("Supply today's date as YYYY-MM-DD.");
  const random = generator(20261202);
  const pick = (values) => values[Math.floor(random() * values.length)];
  const provenance = { organizationId, dataProvenance: "REAL", demoCompany: true };
  const createdAt = instant(dateKeyPlus(today, -historyDays - 7));

  const clientRecords = clients.map(([id, name, email, channel], index) => ({
    id,
    data: { ...provenance, name, email, phone: phone(index), preferredCommunicationChannel: channel, active: true,
      createdAt, updatedAt: createdAt },
  }));
  const clientNames = new Map(clients.map(([id, name]) => [id, name]));

  const propertyRecords = properties.map(([id, name, clientId, , clientPrice, cleanerPay], index) => ({
    id,
    data: {
      ...provenance, name, clientId, clientName: clientNames.get(clientId), active: true,
      address: `${100 + index * 17} ${streets[index % streets.length]}, Example City, CA 90000`,
      defaultClientPrice: clientPrice, defaultCleanerPrice: cleanerPay,
      cleanerInstructions: "Sample instructions: start in the kitchen, finish with the floors.",
      keyCodeInfo: "Sample lockbox by the side door.",
      createdAt, updatedAt: createdAt,
    },
  }));

  const cleanerRecords = cleaners.map(([id, name, preferredLanguage, teamType, preferredPaymentMethod], index) => ({
    id,
    data: {
      ...provenance, name, phone: phone(20 + index), preferredLanguage, active: true, cityOrRegion: "Example City",
      teamType, preferredPaymentMethod, paymentContact: "", internalNotes: "",
      createdAt, updatedAt: createdAt,
    },
  }));

  const jobs = [];
  const unpaidFromDay = -6; // The last week stays unpaid, for the weekly close.
  for (let day = -historyDays; day <= futureDays; day += 1) {
    const dateKey = dateKeyPlus(today, day);
    const weekday = new Date(`${dateKey}T12:00:00Z`).getUTCDay();
    for (const [index, [propertyId, propertyName, clientId, serviceType, clientPrice, cleanerPay, perWeek]] of properties.entries()) {
      // Short-term rentals turn over on weekends too; offices only on weekdays.
      const weekend = weekday === 0 || weekday === 6;
      if (propertyId.startsWith("oakline") && weekend) continue;
      // Today always has work on the board: the first homes are always scheduled.
      if (!(day === 0 && index < 4) && random() >= perWeek / 7) continue;
      const cleaner = pick(cleanerRecords);
      const id = `${propertyId}-${dateKey}`;
      const job = {
        ...buildCurrentJobCreateData({
          organizationId, propertyId, propertyName, clientId, clientName: clientNames.get(clientId),
          scheduledDate: dateKey, scheduledStart: pick(startTimes), clientPrice, cleanerPayout: cleanerPay,
          notes: "", serviceType,
        }),
        demoCompany: true,
        createdAt: instant(dateKey, -24 * (3 + Math.floor(random() * 10))),
      };
      const record = { id, data: job, assignment: null, offers: [] };
      if (day < 0 || (day === 0 && random() < 0.5)) {
        Object.assign(job, {
          operationalStatus: "COMPLETED", assignedCleanerIds: [cleaner.id], checklistContextRevision: 1,
          completedAt: instant(dateKey, 3), unpaid: day >= unpaidFromDay,
        });
        record.assignment = cleaner;
      } else if (day === 0) {
        Object.assign(job, { operationalStatus: "IN_PROGRESS", assignedCleanerIds: [cleaner.id], startedAt: instant(dateKey, -2) });
        record.assignment = cleaner;
      } else if (day <= 2 && random() < 0.35) {
        // Short notice: still looking for someone.
        if (random() < 0.5) {
          job.operationalStatus = "OFFERED";
          job.offeredAt = instant(dateKeyPlus(today, -1));
          record.offers = [pick(cleanerRecords), pick(cleanerRecords)].filter((value, index, list) => list.indexOf(value) === index)
            .map((offered, index) => ({ cleaner: offered, status: index === 0 ? "INTERESTED" : "PENDING" }));
        }
      } else if (day <= 21 || random() < 0.6) {
        Object.assign(job, { operationalStatus: "ASSIGNED", assignedCleanerIds: [cleaner.id] });
        record.assignment = cleaner;
      }
      jobs.push(record);
    }
  }

  // Paid weekly per cleaner, except the most recent week.
  const payouts = [];
  const paidJobs = jobs.filter(({ data }) => data.operationalStatus === "COMPLETED" && !data.unpaid);
  const byWeekAndCleaner = new Map();
  for (const job of paidJobs) {
    const offset = Math.floor((instant(job.data.scheduledDate) - instant(dateKeyPlus(today, -historyDays))) / (7 * 86_400_000));
    const key = `${offset}:${job.assignment.id}`;
    byWeekAndCleaner.set(key, [...(byWeekAndCleaner.get(key) ?? []), job]);
  }
  for (const [key, group] of byWeekAndCleaner) {
    const cleaner = group[0].assignment;
    const id = `payout-${key.replace(":", "-")}`;
    const jobAmountsCents = Object.fromEntries(group.map((job) => [job.id, Math.round(job.data.cleanerPayout * 100)]));
    const lastDate = group.map((job) => job.data.scheduledDate).sort().at(-1);
    const paidAt = instant(dateKeyPlus(lastDate, 2));
    payouts.push({
      id,
      data: {
        organizationId, cleanerId: cleaner.id, cleanerNameSnapshot: cleaner.data.name, jobIds: group.map((job) => job.id),
        jobAmountsCents, amount: Object.values(jobAmountsCents).reduce((sum, cents) => sum + cents, 0) / 100,
        paymentMethod: cleaner.data.preferredPaymentMethod || "ZELLE", status: "PAID", note: "", createdAt: paidAt, paidAt,
        demoCompany: true,
      },
    });
    for (const job of group) job.data.payoutIdsByCleaner = { [cleaner.id]: id };
  }
  for (const job of jobs) delete job.data.unpaid;

  const recent = jobs.filter(({ data }) => data.operationalStatus === "COMPLETED"
    && data.scheduledDate >= dateKeyPlus(today, -10)).slice(-issueTexts.length);
  const issues = recent.map((job, index) => ({
    jobId: job.id,
    id: `issue-${index + 1}`,
    data: {
      jobId: job.id, propertyId: job.data.propertyId, cleanerId: job.assignment.id, cleanerName: job.assignment.data.name,
      category: issueTexts[index][0], description: issueTexts[index][1], status: index === 0 ? "RESOLVED" : "OPEN",
      createdAt: job.data.completedAt,
      ...(index === 0 ? { resolvedAt: job.data.completedAt + 3_600_000, resolutionNote: "Client informed; replaced next visit." } : {}),
    },
  }));

  return {
    organization: { id: organizationId, data: { name: demoCompanyName, demo: true, createdAt } },
    clients: clientRecords, properties: propertyRecords, cleaners: cleanerRecords, jobs, payouts, issues,
  };
}
