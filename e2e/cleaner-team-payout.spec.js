import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { defaultOrganizationId as managerOrganizationId } from "../src/services/organization/currentOrganization.js";
import { getE2eFirestore } from "./globalSetup.js";
import { loginManager } from "./scenarios/support.js";

test("two manager payment transactions settle only the selected cleaner's share", async ({ page }) => {
  const org = getE2eFirestore().collection("organizations").doc(managerOrganizationId);
  const job = org.collection("jobs").doc("sample-share-" + randomUUID());
  const first = "sample-first", second = "sample-second", third = "sample-third";
  await job.set({
    organizationId: managerOrganizationId, schemaVersion: 2, serviceType: "STANDARD",
    operationalStatus: "COMPLETED", assignedCleanerIds: [first, second, third],
    requiredCleanerCount: 3, cleanerPayout: 100, clientPrice: 142.17,
    scheduledDate: "2026-11-01", dataProvenance: "DEMO",
  });
  await loginManager(page);
  const results = await page.evaluate(async ({ jobId, first, second }) => {
    const { recordPayout } = await import("/src/features/payouts/payoutService.js");
    const pay = id => recordPayout({ cleaner: { id, name: "Sample cleaner" }, jobIds: [jobId], paymentMethod: "CASH", note: "" });
    return Promise.allSettled([pay(first), pay(first), pay(second)]).then(rows => rows.map(row =>
      row.status === "fulfilled" ? { status: row.status, amount: row.value.amount } : { status: row.status, code: row.reason.code }));
  }, { jobId: job.id, first, second });
  expect(results.filter(x => x.status === "fulfilled").map(x => x.amount).sort()).toEqual([33.33, 33.34]);
  expect(results.filter(x => x.status === "rejected")).toEqual([{ status: "rejected", code: "job-not-payable" }]);
  const storedJob = (await job.get()).data();
  expect(storedJob.cleanerPayout).toBe(100);
  expect(storedJob.clientPrice).toBe(142.17);
  expect(storedJob).not.toHaveProperty("payoutId");
  expect(Object.keys(storedJob.payoutIdsByCleaner).sort()).toEqual([first, second].sort());
  for (const [id, amount] of [[first, 3334], [second, 3333]]) {
    const receipt = await org.collection("payouts").doc(storedJob.payoutIdsByCleaner[id]).get();
    expect(receipt.data()).toMatchObject({ cleanerId: id, jobAmountsCents: { [job.id]: amount }, amount: amount / 100, jobIds: [job.id] });
  }
  expect((await org.collection("payouts").where("jobIds", "array-contains", job.id).get()).size).toBe(2);
});

test("a completed hourly job pays an approved share exactly once while another is pending", async ({ page }) => {
  const org = getE2eFirestore().collection("organizations").doc(managerOrganizationId);
  const job = org.collection("jobs").doc("sample-hourly-" + randomUUID());
  const approved = "sample-approved";
  const pending = "sample-pending";
  await job.set({
    organizationId: managerOrganizationId, schemaVersion: 2, serviceType: "STANDARD",
    operationalStatus: "COMPLETED", assignedCleanerIds: [approved, pending], requiredCleanerCount: 2,
    pay: { mode: "HOURLY", rateCents: 3200 }, billing: { mode: "HOURLY", hourlyRateCents: 4600 },
    cleanerPayout: 250, scheduledDate: "2026-11-01", dataProvenance: "DEMO",
  });
  for (const cleanerId of [approved, pending]) {
    await job.collection("assignments").doc(cleanerId).set({
      jobId: job.id, cleanerId, organizationId: managerOrganizationId, isActive: true, source: "MANAGER_DIRECT",
      paySnapshot: { offeredPay: { mode: "HOURLY", rateCents: 2835 } },
    });
  }
  await loginManager(page);
  const results = await page.evaluate(async ({ jobId, approved, pending }) => {
    const { approveWorkedTime } = await import("/src/features/pricing/workedTimeService.js");
    const { recordPayout } = await import("/src/features/payouts/payoutService.js");
    const approval = await approveWorkedTime(jobId, approved, 121);
    const pay = id => recordPayout({ cleaner: { id, name: "Sample cleaner" }, jobIds: [jobId], paymentMethod: "CASH", note: "" });
    const settlements = await Promise.allSettled([pay(approved), pay(approved), pay(pending)]);
    return { approval, amounts: settlements.filter(row => row.status === "fulfilled").map(row => row.value.amount),
      errors: settlements.filter(row => row.status === "rejected").map(row => row.reason.code) };
  }, { jobId: job.id, approved, pending });
  expect(results).toEqual({
    approval: { minutes: 120, payoutCents: 5670 }, amounts: [56.7], errors: ["job-not-payable", "job-not-payable"],
  });
  const data = (await job.get()).data();
  expect(Object.keys(data.payoutIdsByCleaner)).toEqual([approved]);
  const receipt = (await org.collection("payouts").doc(data.payoutIdsByCleaner[approved]).get()).data();
  expect(receipt).toMatchObject({ cleanerId: approved, amount: 56.7, jobAmountsCents: { [job.id]: 5670 } });
  expect(data.billing).not.toHaveProperty("hours");
});

test("paying an approved hourly share and correcting the hours agree on one amount", async ({ page }) => {
  const org = getE2eFirestore().collection("organizations").doc(managerOrganizationId);
  const job = org.collection("jobs").doc("sample-concurrent-" + randomUUID());
  const cleanerId = "sample-cleaner";
  const assignment = job.collection("assignments").doc("sample-assignment");
  await job.set({
    organizationId: managerOrganizationId, schemaVersion: 2, serviceType: "STANDARD",
    operationalStatus: "COMPLETED", assignedCleanerIds: [cleanerId], requiredCleanerCount: 1,
    pay: { mode: "HOURLY", rateCents: 2200 }, scheduledDate: "2026-11-01", dataProvenance: "DEMO",
  });
  await assignment.set({
    jobId: job.id, cleanerId, organizationId: managerOrganizationId, isActive: true, source: "MANAGER_DIRECT",
  });
  await loginManager(page);
  const outcome = await page.evaluate(async ({ jobId, assignmentId, cleanerId }) => {
    const { approveWorkedTime } = await import("/src/features/pricing/workedTimeService.js");
    const { recordPayout } = await import("/src/features/payouts/payoutService.js");
    await approveWorkedTime(jobId, assignmentId, 60);
    const [paid, correction] = await Promise.allSettled([
      recordPayout({ cleaner: { id: cleanerId }, jobIds: [jobId], paymentMethod: "CASH", note: "" }),
      approveWorkedTime(jobId, assignmentId, 120),
    ]);
    return {
      payout: paid.status === "fulfilled" ? paid.value : null,
      correctionError: correction.status === "rejected" ? correction.reason.code : null,
    };
  }, { jobId: job.id, assignmentId: assignment.id, cleanerId });
  expect(outcome.payout?.amount).toBe(outcome.correctionError ? 22 : 44);
  if (outcome.correctionError) expect(outcome.correctionError).toBe("functions/failed-precondition");
  const cents = (await assignment.get()).data().payoutCents;
  const receipt = (await org.collection("payouts").doc(outcome.payout.id).get()).data();
  expect(receipt.jobAmountsCents[job.id]).toBe(cents);
  expect((await job.get()).data().payoutIdsByCleaner).toEqual({ [cleanerId]: outcome.payout.id });
});

async function fixedTeam(scheduledDate) {
  const org = getE2eFirestore().collection("organizations").doc(managerOrganizationId);
  const job = org.collection("jobs").doc("sample-adjusted-" + randomUUID());
  const [first, second] = ["sample-adjusted-first", "sample-adjusted-second"];
  await job.set({
    organizationId: managerOrganizationId, schemaVersion: 2, serviceType: "STANDARD", operationalStatus: "COMPLETED",
    assignedCleanerIds: [first, second], requiredCleanerCount: 2, cleanerPayout: 100, clientPrice: 180,
    clientId: "sample-client", clientName: "Sample client", propertyId: "sample-property", propertyName: "Sample house",
    scheduledDate, dataProvenance: "REAL",
  });
  for (const cleanerId of [first, second]) {
    await job.collection("assignments").doc(cleanerId).set({ jobId: job.id, cleanerId, organizationId: managerOrganizationId,
      isActive: true, source: "MANAGER_DIRECT", paySnapshot: { offeredCompensation: 50 } });
  }
  return { org, job, first, second };
}

test("an adjusted share is paid at its new amount and the weekly close shows it as paid", async ({ page }) => {
  const { org, job, first, second } = await fixedTeam("2025-03-12");
  try {
    await loginManager(page);
    const result = await page.evaluate(async ({ jobId, first, second }) => {
      const { adjustCleanerPay } = await import("/src/features/pricing/cleanerPayService.js");
      const { recordPayout } = await import("/src/features/payouts/payoutService.js");
      const { getUnpaidCompletedJobs } = await import("/src/features/payouts/payoutService.js");
      const { groupUnpaidJobsByCleaner } = await import("/src/features/payouts/payoutGrouping.js");
      const { loadCleanerAgenda } = await import("/src/features/cleaner-agenda/cleanerAgendaService.js");
      const { loadWeeklyClose } = await import("/src/features/weekly-close/weeklyCloseService.js");
      // The manager's payouts list and the agenda's payment tab, before and after paying.
      const screens = async () => {
        const groups = groupUnpaidJobsByCleaner((await getUnpaidCompletedJobs()).filter(item => item.id === jobId), []);
        const agenda = await loadCleanerAgenda({ start: "2025-03-10", end: "2025-03-16" });
        return { payouts: groups.map(group => [group.cleaner.id, group.total]).sort(),
          agenda: agenda.completed.flatMap(group => group.rows.filter(item => item.jobId === jobId).map(item => [item.payout, Boolean(item.paid)])) };
      };
      const close = async () => {
        const model = await loadWeeklyClose({ start: "2025-03-10", end: "2025-03-16" });
        const row = model.jobs.find(item => item.id === jobId);
        return { shares: row.cleanerShares.map(share => share.amount), status: row.payoutStatus, paid: row.paidAmount,
          client: row.clientCharge, reasons: row.attentionReasons.filter(reason => /payout|mismatch/.test(reason)) };
      };
      const change = amountCents => adjustCleanerPay({ jobId, assignmentId: first, amountCents, reason: "Sample extra work" });
      const adjusted = await change(8050);
      const before = await close();
      const listed = await screens();
      const pay = (id, shownTotalCents) => recordPayout({ cleaner: { id, name: "Sample cleaner" }, jobIds: [jobId],
        paymentMethod: "CASH", note: "", shownTotalCents });
      // The review was opened before the adjustment, so its total is no longer right.
      const outdated = await pay(first, 5000).then(() => null, error => error.code);
      const amounts = [(await pay(first, 8050)).amount, (await pay(second)).amount];
      const refused = await change(9000).then(() => null, error => [error.code, error.details?.reason]);
      return { adjusted, before, listed, outdated, amounts, refused, after: await close(), settled: await screens() };
    }, { jobId: job.id, first, second });
    expect(result.adjusted).toEqual({ unchanged: false });
    expect(result.before).toMatchObject({ shares: [80.5, 50], client: 180 });
    expect(result.listed).toEqual({ payouts: [[first, 80.5], [second, 50]],
      agenda: [[80.5, false], [50, false]] });
    expect(result.settled).toEqual({ payouts: [], agenda: [[80.5, true], [50, true]] });
    expect(result.outdated).toBe("job-not-payable");
    expect(result.amounts).toEqual([80.5, 50]);
    expect(result.refused).toEqual(["functions/failed-precondition", "cleaner-already-paid"]);
    expect(result.after).toEqual({ shares: [80.5, 50], status: "PAID", paid: 130.5, client: 180, reasons: [] });
    expect((await job.collection("assignments").doc(second).get()).data()).not.toHaveProperty("payAdjustment");
    const stored = (await job.get()).data();
    expect(stored).toMatchObject({ cleanerPayout: 100, clientPrice: 180, hasPayAdjustments: true });
    // Every payment carries its own check, which the Rules require on an adjusted Job.
    expect(stored.payoutAdjustmentChecks).toEqual(stored.payoutIdsByCleaner);
  } finally {
    for (const receipt of (await org.collection("payouts").where("jobIds", "array-contains", job.id).get()).docs) await receipt.ref.delete();
    await getE2eFirestore().recursiveDelete(job);
  }
});

test("paying a share and adjusting it at the same time agree on one amount", async ({ page }) => {
  await loginManager(page);
  for (let round = 0; round < 4; round += 1) {
    const { org, job, first } = await fixedTeam("2025-04-09");
    try {
      const outcome = await page.evaluate(async ({ jobId, first, adjustFirst }) => {
        const { adjustCleanerPay } = await import("/src/features/pricing/cleanerPayService.js");
        const { recordPayout } = await import("/src/features/payouts/payoutService.js");
        const pay = () => recordPayout({ cleaner: { id: first }, jobIds: [jobId], paymentMethod: "CASH", note: "" });
        const adjust = () => adjustCleanerPay({ jobId, assignmentId: first, amountCents: 8050, reason: "Sample extra work" });
        const started = adjustFirst ? [adjust(), pay()].reverse() : [pay(), adjust()];
        const [paid, adjustment] = await Promise.allSettled(started);
        return { payoutId: paid.value?.id ?? null, payError: paid.reason?.code ?? null, adjustError: adjustment.reason?.code ?? null };
      }, { jobId: job.id, first, adjustFirst: round % 2 === 1 });
      const stored = (await job.collection("assignments").doc(first).get()).data().payAdjustment?.amountCents ?? null;
      expect(stored).toBe(outcome.adjustError ? null : 8050);
      if (outcome.adjustError) expect(outcome.adjustError).toBe("functions/failed-precondition");
      const receipts = (await org.collection("payouts").where("jobIds", "array-contains", job.id).get()).docs;
      const links = (await job.get()).data().payoutIdsByCleaner ?? {};
      if (outcome.payError) {
        // The adjustment landed first: nothing is recorded, and the manager reviews the new amount.
        expect([outcome.payError, stored, receipts.length, links]).toEqual(["job-not-payable", 8050, 0, {}]);
      } else {
        expect(links).toEqual({ [first]: outcome.payoutId });
        expect(receipts.map(receipt => receipt.data().jobAmountsCents[job.id])).toEqual([stored ?? 5000]);
      }
      expect((await job.collection("corrections").get()).size).toBe(stored === null ? 0 : 1);
    } finally {
      for (const receipt of (await org.collection("payouts").where("jobIds", "array-contains", job.id).get()).docs) await receipt.ref.delete();
      await getE2eFirestore().recursiveDelete(job);
    }
  }
});
