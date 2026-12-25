import { Timestamp } from "firebase-admin/firestore";
import { expect, test } from "@playwright/test";
import { defaultOrganizationId as managerOrganizationId } from "../src/services/organization/currentOrganization.js";
import { serviceToday } from "../src/features/weekly-close/weeklyCloseModel.js";
import { addServiceDays } from "../src/features/cleaners/cleanerDirectoryActivity.js";
import { getE2eFirestore } from "./globalSetup.js";
import { loginManager } from "./scenarios/support.js";

const shotsDir = process.env.CLEANFLOW_SHOTS_DIR;

test("the Cleaners list shows each cleaner's next service, this week and time off", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const org = getE2eFirestore().collection("organizations").doc(managerOrganizationId);
  const today = serviceToday();
  const now = Timestamp.now();
  // Unique per project so parallel browsers never delete each other's records.
  const suffix = testInfo.project.name.replace(/[^a-z0-9]/gi, "-");
  const job = (id, cleanerId, date, start, status = "ASSIGNED") => [org.collection("jobs").doc(`${id}-${suffix}`), {
    organizationId: managerOrganizationId, propertyId: "e2e-client-property", propertyName: "E2E Client Property",
    clientId: "e2e-linked-client", scheduledDate: date, scheduledStart: start, operationalStatus: status,
    assignedCleanerIds: [cleanerId], assignedCleanerId: cleanerId, createdAt: now, updatedAt: now,
  }];
  const block = (id, cleanerId, startDate, endDate) => [org.collection("cleanerUnavailability").doc(`${id}-${suffix}`), {
    organizationId: managerOrganizationId, cleanerId, startDate, endDate, createdBy: "MANAGER", createdAt: now,
  }];
  const records = [
    job("e2e-directory-next", "e2e-team-cleaner-a", addServiceDays(today, 1), "09:00"),
    job("e2e-directory-later", "e2e-team-cleaner-a", addServiceDays(today, 3), "13:30"),
    job("e2e-directory-done", "e2e-team-cleaner-b", today, "08:00", "COMPLETED"),
    block("e2e-directory-off-now", "e2e-team-cleaner-c", today, addServiceDays(today, 3)),
    block("e2e-directory-off-later", "e2e-team-cleaner-b", addServiceDays(today, 5), addServiceDays(today, 6)),
  ];
  await Promise.all(records.map(([reference, data]) => reference.set(data)));

  try {
    if (!testInfo.project.use.viewport) await page.setViewportSize({ width: 1280, height: 900 });
    await loginManager(page);
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    const cleanersLink = nav.getByRole("button", { name: "Cleaners" });
    if (await cleanersLink.isVisible()) {
      await cleanersLink.click();
    } else {
      await nav.getByRole("button", { name: "More" }).click();
      await page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Cleaners" }).click();
    }

    const cleanerA = page.getByRole("button", { name: "View E2E Team Cleaner A" });
    await expect(cleanerA).toContainText("Next: Tomorrow · 9:00 AM · E2E Client Property", { timeout: 20_000 });
    await expect(cleanerA).toContainText(/jobs? this week/);
    const cleanerB = page.getByRole("button", { name: "View E2E Team Cleaner B" });
    await expect(cleanerB).toContainText(/^.*Off /);
    const cleanerC = page.getByRole("button", { name: "View E2E Team Cleaner C" });
    await expect(cleanerC).toContainText(/Off until|Off today/);
    await expect(page.locator(".cleaner-directory")).not.toContainText("Active");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    if (shotsDir) {
      const width = page.viewportSize()?.width;
      await page.screenshot({ path: `${shotsDir}/cleaners-${testInfo.project.name}-${width}.png`, fullPage: true });
    }
  } finally {
    await Promise.all(records.map(([reference]) => reference.delete()));
  }
});
