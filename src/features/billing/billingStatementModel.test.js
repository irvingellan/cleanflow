import { describe, expect, it } from "vitest";
import {
  billableJobMinutes, billableMinutes, buildStatementDraft, centsFromDollars, hourlyAmountCents,
  issueStatement, statementBalance, statementHouses, statementLine, statementMessage,
} from "./billingStatementModel.js";
import { buildWeeklyClose } from "../weekly-close/weeklyCloseModel.js";

const client = { id: "client-a", name: "Synthetic Client A" };
const period = { start: "2026-11-09", end: "2026-11-15" };
const house = { id: "property-1", clientId: "client-a", name: "Lake House", address: "100 Example St" };
const cabin = { id: "property-2", clientId: "client-a", name: "Cabin", address: "200 Example Rd" };
const job = (overrides = {}) => ({
  id: "job-1", clientId: "client-a", propertyId: "property-1", scheduledDate: "2026-11-10",
  operationalStatus: "COMPLETED", dataProvenance: "REAL", clientPrice: 180, ...overrides,
});

describe("money and hours", () => {
  it("converts dollars to cents and refuses fractions of a cent or negatives", () => {
    expect(centsFromDollars(180)).toBe(18000);
    expect(centsFromDollars(19.99)).toBe(1999);
    expect(centsFromDollars(1.005)).toBeNull();
    expect(centsFromDollars(-1)).toBeNull();
    expect(centsFromDollars(undefined)).toBeNull();
    expect(centsFromDollars("180")).toBeNull();
  });

  it("counts only manager-approved hours and never guesses", () => {
    expect(billableMinutes({ start: "11:00", end: "15:30" })).toBeNull();
    expect(billableMinutes({ approved: true, start: "11:00", end: "15:30" })).toBe(270);
    expect(billableMinutes({ approved: true, start: "11:00", end: "15:30", breakMinutes: 30 })).toBe(240);
    expect(billableMinutes({ approved: true, approvedMinutes: 200, start: "11:00", end: "15:30" })).toBe(200);
    expect(billableMinutes({ approved: true, start: "15:00", end: "11:00" })).toBeNull();
    expect(billableMinutes({ approved: true, start: "25:00", end: "26:00" })).toBeNull();
  });

  it("rounds up to a block only when the client policy says so", () => {
    expect(billableMinutes({ approved: true, approvedMinutes: 241 })).toBe(241);
    expect(billableMinutes({ approved: true, approvedMinutes: 241 }, { roundUpToMinutes: 15 })).toBe(255);
  });

  it("multiplies the hourly rate by minutes, half-up to the cent", () => {
    expect(hourlyAmountCents(4500, 270)).toBe(20250);
    expect(hourlyAmountCents(3333, 1)).toBe(56); // 55.55 → 56
    expect(hourlyAmountCents(4500, 0)).toBeNull();
  });
});

describe("statement lines", () => {
  it("bills a fixed-price cleaning with an additional fee and its reason", () => {
    const { line } = statementLine({
      job: job({ billing: { additionalFees: [{ amountCents: 5000, reason: "Excessive dirt" }] } }),
      property: house,
    });
    expect(line).toMatchObject({ address: "100 Example St", mode: "FIXED", baseCents: 18000, feeCents: 5000, totalCents: 23000 });
  });

  it("does not ask for a reason: the charge has its own name on the invoice", () => {
    const { line } = statementLine({ job: job({ billing: { additionalFees: [{ amountCents: 5000 }] } }), property: house });
    expect(line).toMatchObject({ fees: [{ amountCents: 5000, reason: "" }], totalCents: 23000 });
  });

  it("bills an hourly cleaning from approved hours and the rate recorded on the job", () => {
    const { line } = statementLine({
      job: job({ propertyId: "property-2", clientPrice: undefined, billing: { mode: "HOURLY", hourlyRateCents: 4500, hours: { approved: true, start: "11:00", end: "15:30" } } }),
      property: cabin,
    });
    expect(line).toMatchObject({ mode: "HOURLY", minutes: 270, rateCents: 4500, baseCents: 20250, totalCents: 20250 });
  });

  it("keeps missing data as 'needs review', never as zero", () => {
    expect(statementLine({ job: job({ clientPrice: undefined }), property: house }).pending).toBe("price_missing");
    expect(statementLine({ job: job({ billing: { mode: "HOURLY" } }), property: { ...house, defaultHourlyRate: 45 } }).pending).toBe("hourly_rate_missing");
    expect(statementLine({ job: job({ billing: { mode: "HOURLY", hourlyRateCents: 4500, hours: { start: "11:00", end: "12:00" } } }), property: cabin }).pending)
      .toBe("hours_not_approved");
    for (const additionalFees of [[{ amountCents: -5, reason: "x" }], [{ amountCents: 0 }], [{ reason: "x" }], [null]]) {
      expect(statementLine({ job: job({ billing: { additionalFees } }), property: house }).pending).toBe("fee_invalid");
    }
  });
});

describe("statement draft", () => {
  const draftOf = (jobs, options = {}) => buildStatementDraft({ client, period, jobs, properties: [house, cabin], ...options });

  it("charges a cleaning whose property has no address, and says which one", () => {
    const draft = draftOf([job()], { properties: [{ ...house, address: " " }] });
    expect(draft.lines).toEqual([expect.objectContaining({ address: "", totalCents: 18000 })]);
    expect(draft).toMatchObject({ totalCents: 18000, withoutAddress: ["Lake House"], readyToIssue: false });
    // The property was deleted: the name saved in the job is what is left of it.
    expect(draftOf([job({ propertyId: "gone", propertyName: "Old House" })])).toMatchObject({ totalCents: 18000, withoutAddress: ["Old House"] });
  });

  it("never drops a cleaning in silence when its property is now under another client", () => {
    const draft = draftOf([job()], { properties: [{ ...house, clientId: "client-b" }] });
    expect(draft.pending).toEqual([expect.objectContaining({ jobId: "job-1", pending: "property_not_client", propertyName: "Lake House" })]);
    expect(draft).toMatchObject({ lines: [], totalCents: 0 });
  });

  it("names the cleanings of the past days that nobody marked as completed", () => {
    const draft = draftOf([
      job({ id: "forgotten", operationalStatus: "ASSIGNED", scheduledDate: "2026-11-11" }),
      job({ id: "today", operationalStatus: "IN_PROGRESS", scheduledDate: "2026-11-12" }),
      job({ id: "later", operationalStatus: "ASSIGNED", scheduledDate: "2026-11-13" }),
      job({ id: "cancelled", operationalStatus: "CANCELLED", scheduledDate: "2026-11-10" }),
    ], { today: "2026-11-12" });
    expect(draft.waiting).toEqual([
      { jobId: "forgotten", date: "2026-11-11", propertyName: "Lake House" },
      { jobId: "today", date: "2026-11-12", propertyName: "Lake House" },
    ]);
    // An invoice sent before the period ends says what the next one still has to charge.
    expect(draft.upcoming).toEqual([{ jobId: "later", date: "2026-11-13", propertyName: "Lake House" }]);
  });

  it("leaves demonstration records out, as the Weekly close does", () => {
    const draft = draftOf([job({ dataProvenance: "DEMO" }), job({ id: "unknown", dataProvenance: "UNKNOWN" })]);
    expect(draft).toMatchObject({ lines: [], pending: [], totalCents: 0 });
    expect(draft.excluded.map(({ reason }) => reason)).toEqual(["not_real", "not_real"]);
  });

  it("charges exactly what the Weekly close shows for the client", () => {
    const team = { schemaVersion: 2, assignedCleanerIds: ["a"], cleanerPayout: 90 };
    const approved = { source: "APPROVED_ASSIGNMENTS", approved: true, approvedMinutes: 155, roster: ["a"] };
    const jobs = [
      job({ ...team, id: "fixed" }),
      job({ ...team, id: "cents", clientPrice: 149.99, scheduledDate: "2026-11-11" }),
      job({ ...team, id: "free", clientPrice: 0, scheduledDate: "2026-11-11" }),
      job({ ...team, id: "hourly", propertyId: "property-2", clientPrice: 999, billing: { mode: "HOURLY", hourlyRateCents: 4333, hours: approved } }),
      job({ ...team, id: "no-rate", propertyId: "property-2", clientPrice: undefined, billing: { mode: "HOURLY", hours: approved } }),
      job({ ...team, id: "no-hours", propertyId: "property-2", clientPrice: undefined, billing: { mode: "HOURLY", hourlyRateCents: 4500 } }),
      job({ ...team, id: "no-price", clientPrice: undefined }),
      job({ ...team, id: "broken-price", clientPrice: "180" }),
      job({ ...team, id: "extra", billing: { additionalFees: [{ amountCents: 5000 }, { amountCents: 1550, reason: "Carpet stains" }] } }),
      job({ ...team, id: "hourly-extra", propertyId: "property-2", clientPrice: undefined,
        billing: { mode: "HOURLY", hourlyRateCents: 4500, hours: approved, additionalFees: [{ amountCents: 4000 }] } }),
      job({ ...team, id: "broken-extra", billing: { additionalFees: [{ amountCents: "50" }] } }),
      job({ ...team, id: "archived", archivedAt: "2026-11-11" }),
      job({ ...team, id: "sample", dataProvenance: "DEMO" }),
    ];
    const [weekly] = buildWeeklyClose({ period, jobs, clients: [client], properties: [house, cabin], cleanerNamesById: { a: "Ana" } }).clients;
    const draft = draftOf(jobs);
    const known = weekly.jobs.filter(({ clientCharge }) => clientCharge !== null);
    expect(Object.fromEntries(draft.lines.map((line) => [line.jobId, line.totalCents / 100])))
      .toEqual(Object.fromEntries(known.map((row) => [row.id, row.clientCharge])));
    expect(draft.totalCents / 100).toBe(weekly.knownClientCharges);
    expect(draft.pending.map(({ jobId }) => jobId).sort())
      .toEqual(weekly.jobs.filter(({ clientCharge }) => clientCharge === null).map(({ id }) => id).sort());
  });

  it("groups the cleanings by house, with what each house costs", () => {
    const { lines } = draftOf([
      job({ id: "c", scheduledDate: "2026-11-13" }),
      job({ id: "b", scheduledDate: "2026-11-12", propertyId: "property-2", clientPrice: 95.5, serviceType: "DEEP_CLEANING" }),
      job({ id: "a" }),
    ]);
    expect(statementHouses(lines)).toEqual([
      { key: "property-1", name: "Lake House", address: "100 Example St", totalCents: 36000, lines: [lines[0], lines[2]] },
      { key: "property-2", name: "Cabin", address: "200 Example Rd", totalCents: 9550, lines: [lines[1]] },
    ]);
    expect(lines[1].serviceType).toBe("DEEP_CLEANING");
  });

  const jobs = [
    job({ id: "job-2", scheduledDate: "2026-11-12" }),
    job({ id: "job-1", billing: { additionalFees: [{ amountCents: 4000, reason: "Excessive dirt" }] } }),
    job({ id: "job-3", operationalStatus: "ASSIGNED" }),
    job({ id: "job-4", archivedAt: "2026-11-11" }),
    job({ id: "job-5", scheduledDate: "2026-11-16" }),
    job({ id: "job-6", clientId: "client-b" }),
    job({ id: "job-8", scheduledDate: "2026-11-14", clientPrice: undefined }),
    job({ id: "job-9", scheduledDate: "2026-11-13" }),
  ];

  it("includes only this client's completed cleanings in the period, in date order", () => {
    const draft = buildStatementDraft({ client, period, jobs, properties: [house, cabin], billedJobIds: new Set(["job-9"]) });
    expect(draft.lines.map((line) => line.jobId)).toEqual(["job-1", "job-2"]);
    expect(draft.pending).toEqual([expect.objectContaining({ jobId: "job-8", pending: "price_missing" })]);
    expect(draft.excluded).toEqual(expect.arrayContaining([
      { jobId: "job-3", reason: "not_completed" },
      { jobId: "job-4", reason: "archived" },
      { jobId: "job-9", reason: "already_billed" },
    ]));
    expect(draft).toMatchObject({ subtotalCents: 36000, feeCents: 4000, totalCents: 40000, readyToIssue: false });
  });

  it("is ready to issue only when nothing needs review", () => {
    const draft = buildStatementDraft({ client, period, jobs: jobs.slice(0, 2), properties: [house] });
    expect(draft.readyToIssue).toBe(true);
    expect(buildStatementDraft({ client, period, jobs: [], properties: [house] }).readyToIssue).toBe(false);
  });

  it("rejects an invalid period", () => {
    expect(() => buildStatementDraft({ client, period: { start: "2026-11-15", end: "2026-11-09" }, jobs })).toThrow(RangeError);
    expect(() => buildStatementDraft({ client, period: { start: "2026-02-30", end: "2026-03-01" }, jobs })).toThrow(RangeError);
  });
});

describe("issued statement and payments", () => {
  const draft = buildStatementDraft({ client, period, jobs: [job(), job({ id: "job-2", scheduledDate: "2026-11-12" })], properties: [house] });
  const issued = issueStatement(draft, { number: "CF-2026-0001", issuedAt: new Date("2026-11-16T18:00:00Z"), issuedByUid: "manager-1" });

  it("freezes the issued snapshot", () => {
    expect(Object.isFrozen(issued)).toBe(true);
    expect(issued).toMatchObject({ status: "ISSUED", totalCents: 36000, jobIds: ["job-1", "job-2"] });
    draft.lines[0].totalCents = 1;
    expect(issued.lines[0].totalCents).toBe(18000);
  });

  it("refuses to issue a draft that still needs review", () => {
    const pendingDraft = buildStatementDraft({ client, period, jobs: [job({ clientPrice: undefined })], properties: [house] });
    expect(() => issueStatement(pendingDraft, { number: "CF-1", issuedAt: new Date(), issuedByUid: "m" })).toThrow(RangeError);
  });

  it("tracks unpaid, partial, paid and overpaid from recorded payments only", () => {
    const pay = (id, amountCents, extra = {}) => ({ id, amountCents, statementNumber: "CF-2026-0001", ...extra });
    expect(statementBalance(issued, [])).toEqual({ paidCents: 0, balanceCents: 36000, status: "UNPAID" });
    expect(statementBalance(issued, [pay("p1", 20000)]).status).toBe("PARTIALLY_PAID");
    expect(statementBalance(issued, [pay("p1", 20000), pay("p1", 20000), pay("p2", 16000)]))
      .toEqual({ paidCents: 36000, balanceCents: 0, status: "PAID" });
    expect(statementBalance(issued, [pay("p1", 40000)]).status).toBe("OVERPAID");
    expect(statementBalance(issued, [pay("p1", 36000, { voided: true }), pay("p2", 36000, { statementNumber: "CF-X" })]).status).toBe("UNPAID");
  });

  it("writes a short message without addresses", () => {
    const message = statementMessage(issued, { formatMoney: (cents) => `$${(cents / 100).toFixed(2)}`, formatDate: (date) => date });
    expect(message).toContain("CF-2026-0001");
    expect(message).toContain("2 cleanings · Total $360.00");
    expect(message).not.toContain("Example St");
  });
});

it("accepts the rounded aggregate of approved crew minutes including zero and more than a day", () => {
  const hours = { source: "APPROVED_ASSIGNMENTS", approved: true, roster: ["a", "b"] };
  expect(billableMinutes({ ...hours, approvedMinutes: 0 })).toBe(0);
  expect(billableMinutes({ ...hours, approvedMinutes: 1800 })).toBe(1800);
  expect(billableMinutes({ ...hours, approvedMinutes: 3000 })).toBeNull();
  expect(billableMinutes({ approved: true, approvedMinutes: 1800 })).toBeNull();
});

it("ties crew totals to the approved assignments when the same cleaner returns", () => {
  const hours = { source: "APPROVED_ASSIGNMENTS", approved: true, roster: ["cleaner"], approvedMinutes: 60 };
  const legacy = { assignedCleanerIds: ["cleaner"], billing: { hours } };
  expect(billableJobMinutes(legacy)).toBe(60);
  const current = { ...legacy, billing: { hours: { ...hours, assignmentIds: ["current"] } },
    approvedAssignments: { current: "cleaner" } };
  expect(billableJobMinutes(current)).toBe(60);
  expect(billableJobMinutes({ ...current, approvedAssignments: { previous: "cleaner" } })).toBeNull();
});
