import { expect, test } from "@playwright/test";
import { e2eManager, getE2eFirestore } from "./globalSetup.js";

async function signIn(page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email").fill(e2eManager.email);
  await page.getByLabel("Password").fill(e2eManager.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Operations dashboard" }),
  ).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("Dashboard needs-assignment metric preserves its Jobs filter through detail navigation", async ({
  page,
}) => {
  await page
    .locator(".dashboard-summary")
    .getByRole("button", { name: /Needs a cleaner/ })
    .click();

  await expect(page.getByRole("heading", { name: "Cleaning jobs" })).toBeVisible();
  const needsAssignment = page.getByRole("button", {
    name: "Needs a cleaner", exact: true,
  });
  await expect(needsAssignment).toHaveAttribute("aria-pressed", "true");

  await page
    .getByRole("button", { name: "View E2E Needs Assignment Property" })
    .click();
  await expect(
    page.getByRole("heading", { name: "E2E Needs Assignment Property" }),
  ).toBeVisible();

  await page.getByRole("button", { name: /Back/ }).click();
  await expect(page.getByRole("heading", { name: "Cleaning jobs" })).toBeVisible();
  await expect(needsAssignment).toHaveAttribute("aria-pressed", "true");
});

test("Dashboard Needs Attention returns to Dashboard through Job Detail", async ({ page }) => {
  const attentionItem = page
    .locator(".attention-list .attention-item")
    .filter({ hasText: "E2E Needs Assignment Property" });

  await expect(attentionItem).toBeVisible();
  await attentionItem.click();
  await expect(
    page.getByRole("heading", { name: "E2E Needs Assignment Property" }),
  ).toBeVisible();

  await page.getByRole("button", { name: /Back/ }).click();
  await expect(
    page.getByRole("heading", { name: "Operations dashboard" }),
  ).toBeVisible();
});

test("Jobs completed filter and search persist after opening a Job detail", async ({ page }) => {
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", {
    name: "Jobs",
  }).click();
  await expect(page.getByRole("heading", { name: "Cleaning jobs" })).toBeVisible();

  const completed = page.getByRole("button", { name: "Completed", exact: true });
  await completed.click();
  await page.getByRole("searchbox", { name: "Search" }).fill("completed");
  await expect(completed).toHaveAttribute("aria-pressed", "true");

  await page
    .getByRole("button", { name: "View E2E Completed Property" })
    .click();
  await expect(
    page.getByRole("heading", { name: "E2E Completed Property" }),
  ).toBeVisible();

  await page.getByRole("button", { name: /Back/ }).click();
  await expect(completed).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("completed");
});

test("an assigned Job starts safely in the emulator", async ({ page }) => {
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", {
    name: "Jobs",
  }).click();
  await expect(page.getByRole("heading", { name: "Cleaning jobs" })).toBeVisible();

  await page
    .getByRole("button", { name: "View E2E Assigned Property" })
    .click();
  await page.locator(".job-detail-section > summary", { hasText: /^Checklist$/ }).click();
  await expect(page.getByRole("button", { name: "Start cleaning" })).toBeVisible();

  await page.getByRole("button", { name: "Start cleaning" }).click();
  await expect(page.getByText("Cleaning in progress")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start cleaning" })).toHaveCount(0);
});

test("a v2 Job supports an additive manager roster before work starts", async ({ page }) => {
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", {
    name: "Jobs",
  }).click();
  await page.getByRole("button", { name: "View E2E Team Property" }).click();
  await page.locator(".job-detail-section > summary", { hasText: "Cleaner & assignment" }).click();
  await page.locator(".job-detail-section > summary", { hasText: "Offers" }).click();

  const offers = page.locator(".offer-status-item");
  await expect(
    offers.filter({ hasText: "E2E Team Cleaner C" }).getByRole("button", { name: "Confirm", exact: true }),
  ).toHaveCount(0);
  await offers.filter({ hasText: "E2E Team Cleaner A" }).getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("1 cleaner assigned")).toBeVisible();
  await offers.filter({ hasText: "E2E Team Cleaner B" }).getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("2 cleaners assigned")).toBeVisible();

  const roster = page.locator(".assignment-roster");
  const cleanerA = roster.locator(".assignment-roster__item").filter({ hasText: "E2E Team Cleaner A" });
  await cleanerA.getByRole("button", { name: "Remove" }).click();
  await cleanerA.getByRole("button", { name: "Remove from job" }).click();
  await expect(page.getByText("1 cleaner assigned")).toBeVisible();
  await expect(roster.getByRole("status")).toHaveText("E2E Team Cleaner A is no longer on this job.");
  await expect(offers.filter({ hasText: "E2E Team Cleaner A" })).toContainText("No longer on this job");
  await expect(roster.locator("strong", { hasText: "E2E Team Cleaner B" })).toBeVisible();

  const db = getE2eFirestore();
  const jobSnapshot = await db
    .collection("organizations")
    .doc("cleanflow-demo")
    .collection("jobs")
    .doc("e2e-team-job")
    .get();
  const assignments = await jobSnapshot.ref.collection("assignments").get();
  const assignmentByCleanerId = Object.fromEntries(
    assignments.docs.map((snapshot) => [snapshot.data().cleanerId, snapshot.data()]),
  );

  expect(jobSnapshot.data().assignedCleanerIds).toEqual(["e2e-team-cleaner-b"]);
  expect(jobSnapshot.data().checklistContextRevision).toBe(3);
  expect(assignmentByCleanerId["e2e-team-cleaner-a"]).toMatchObject({
    isActive: false,
    sourceOfferId: "e2e-team-cleaner-a",
  });
  expect(assignmentByCleanerId["e2e-team-cleaner-b"]).toMatchObject({
    isActive: true,
    sourceOfferId: "e2e-team-cleaner-b",
  });
  // Whoever left is not suggested again as an interested cleaner.
  expect((await jobSnapshot.ref.collection("offers").doc("e2e-team-cleaner-a").get()).data())
    .toMatchObject({ status: "INTERESTED", managerDecision: "NOT_SELECTED" });
});

test("a v2 Job can offer, collect interest, and assign multiple cleaners before work starts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", {
    name: "Jobs",
  }).click();
  await page.getByRole("button", { name: "View E2E V2 Offer Property" }).click();

  const quickOfferAction = page.locator(".job-intents__next");
  await expect(quickOfferAction).toBeVisible();
  expect((await quickOfferAction.boundingBox()).y).toBeLessThan(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Next step: Offer cleaning to cleaners", exact: true }).click();
  await page.getByLabel("E2E Team Cleaner A").check();
  await page.getByLabel("E2E Team Cleaner B").check();
  await page.getByRole("button", { name: "Create offers" }).click();
  await expect(page.getByRole("heading", { name: "E2E V2 Offer Property" })).toBeVisible();
  await expect(page.locator(".offers-section__success")).toContainText("Offers created (2)");
  await expect(page.getByRole("button", { name: "Create public link" }).first()).toBeVisible();
  await expect(page.locator(".offers-section")).toBeInViewport();

  const offers = page.locator(".offer-status-item");
  await expect(page.getByRole("button", { name: "Simulate offer" })).toHaveCount(0);

  // Public Offer response is covered at the Function boundary. Set deterministic
  // emulator fixture responses here so this manager test does not depend on dev UI.
  const db = getE2eFirestore();
  const offersReference = db
    .collection("organizations")
    .doc("cleanflow-demo")
    .collection("jobs")
    .doc("e2e-v2-offer-job")
    .collection("offers");
  await Promise.all(
    ["e2e-team-cleaner-a", "e2e-team-cleaner-b"].map((cleanerId) =>
      offersReference.doc(cleanerId).update({ status: "INTERESTED", respondedAt: new Date() }),
    ),
  );
  await page.getByRole("button", { name: "Refresh offers" }).click();
  await page.locator(".job-detail-section > summary", { hasText: "Cleaner & assignment" }).click();

  await offers
    .filter({ hasText: "E2E Team Cleaner A" })
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(page.getByText("1 cleaner assigned")).toBeVisible();
  await offers
    .filter({ hasText: "E2E Team Cleaner B" })
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(page.getByText("2 cleaners assigned")).toBeVisible();

  const jobSnapshot = await db
    .collection("organizations")
    .doc("cleanflow-demo")
    .collection("jobs")
    .doc("e2e-v2-offer-job")
    .get();
  const assignments = await jobSnapshot.ref.collection("assignments").get();
  const offerSnapshots = await jobSnapshot.ref.collection("offers").get();

  expect(jobSnapshot.data()).toMatchObject({
    operationalStatus: "ASSIGNED",
    assignedCleanerIds: ["e2e-team-cleaner-a", "e2e-team-cleaner-b"],
    checklistContextRevision: 2,
  });
  expect(assignments.docs.filter((snapshot) => snapshot.data().isActive).length).toBe(2);
  expect(offerSnapshots.docs.map((snapshot) => snapshot.data().status).sort()).toEqual([
    "INTERESTED",
    "INTERESTED",
  ]);
});

test("Client property navigation returns to the originating Client", async ({ page }) => {
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", {
    name: "Clients",
  }).click();
  await expect(page.getByRole("heading", { name: "Clients" })).toBeVisible();

  await page.getByRole("button", { name: "View E2E Linked Client" }).click();
  await expect(page.getByRole("heading", { name: "E2E Linked Client" })).toBeVisible();

  await page.getByRole("button", { name: /^E2E Client Property/ }).click();
  await expect(page.getByRole("heading", { name: "E2E Client Property" })).toBeVisible();

  await page.getByRole("button", { name: /Back/ }).click();
  await expect(page.getByRole("heading", { name: "E2E Linked Client" })).toBeVisible();
});

test("a manager-created Job keeps optional guest context from a linked Property", async ({ page }) => {
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", {
    name: "Properties",
  }).click();

  await page.getByRole("button", { name: "View E2E Client Property" }).click();
  await expect(page.getByRole("heading", { name: "E2E Client Property" })).toBeVisible();

  await page.getByRole("main").getByRole("button", { name: "New job" }).click();
  await page.getByRole("textbox", { name: "Date" }).fill("2026-09-15");
  await page.getByRole("textbox", { name: "Scheduled time" }).fill("10:00");
  await page.getByLabel("Guest name (optional)").fill("E2E Guest");
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("heading", { name: "E2E Client Property" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Job created" })).toHaveCount(0);
  const history = page.locator(".job-detail-section", { has: page.locator("summary", { hasText: "History & administration" }) });
  await history.locator("summary").click();
  await expect(history.getByText("E2E Guest")).toBeVisible();
  await expect(history.getByText("10:00 AM", { exact: true })).toBeVisible();
});

test("manager fast path creates a Job from Jobs and surfaces its Offer action on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", {
    name: "Jobs",
  }).click();
  await expect(page.getByRole("heading", { name: "Cleaning jobs" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.locator(".cf-services").getByRole("button", { name: "New job", exact: true }).click();
  await expect(page.getByRole("heading", { name: "New job" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Property details" })).toHaveCount(0);

  const form = page.locator(".cleaning-form");
  const property = form.getByRole("combobox", { name: "Property" });
  await form.getByRole("searchbox").fill("E2E Client Property");
  await expect(property.locator("option")).toHaveCount(2);
  await property.selectOption("e2e-client-property");
  await expect(property).toHaveValue("e2e-client-property");
  await expect(form.getByRole("textbox", { name: "Scheduled time" })).toHaveValue("11:00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const date = new Date();
  date.setDate(date.getDate() + 7);
  const scheduledDate = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  await form.getByRole("textbox", { name: "Date" }).fill(scheduledDate);
  await form.getByRole("textbox", { name: "Notes" }).fill("E2E manager fast path");
  await form.getByRole("button", { name: "Create job" }).click();

  await expect(page.getByText("Job details", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "E2E Client Property" })).toBeVisible();
  const offerAction = page.locator(".job-intents__next");
  await expect(offerAction.getByRole("button", { name: "Next step: Offer cleaning to cleaners", exact: true })).toBeVisible();
  expect((await offerAction.boundingBox()).y).toBeLessThan(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const createdJobs = await getE2eFirestore()
    .collection("organizations")
    .doc("cleanflow-demo")
    .collection("jobs")
    .where("notes", "==", "E2E manager fast path")
    .get();
  expect(createdJobs.size).toBe(1);
  expect(createdJobs.docs[0].data()).toMatchObject({
    propertyId: "e2e-client-property",
    scheduledDate,
    scheduledStart: "11:00",
    operationalStatus: "UNASSIGNED",
  });
});

test("a manager without developer access revisits deleted services and their reason", async ({ page }) => {
  const jobs = getE2eFirestore().collection("organizations").doc("cleanflow-demo").collection("jobs");
  const template = (await jobs.where("propertyId", "==", "e2e-needs-assignment-property").limit(1).get()).docs[0];
  const deleted = jobs.doc("e2e-deleted-job");
  await deleted.set({
    ...template.data(),
    propertyName: "E2E Deleted Property",
    archivedAt: new Date(),
    archivedBy: "another-manager",
    archiveReason: "CLIENT_CANCELLED",
    archiveNote: null,
  });

  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Operations dashboard" })).toBeVisible();
      await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Jobs" }).click();
      await expect(page.getByRole("heading", { name: "Cleaning jobs" })).toBeVisible();
      // The open list never shows a deleted service, and this manager has no developer switch.
      await expect(page.getByRole("button", { name: "View E2E Deleted Property" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Show deleted" })).toHaveCount(0);

      await page.getByRole("button", { name: /^Filters/ }).click();
      await page.getByLabel("Status").selectOption("deleted");
      const row = page.getByRole("button", { name: "View E2E Deleted Property" });
      await expect(row).toContainText("The client cancelled");
      await expect(page.locator(".cf-job-row")).toHaveCount(1);
      if (process.env.CLEANFLOW_E2E_SHOTS) {
        await page.screenshot({ path: `${process.env.CLEANFLOW_E2E_SHOTS}/deleted-list-${viewport.width}.png` });
      }

      await row.click();
      await expect(page.getByRole("heading", { name: "E2E Deleted Property" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Restore" })).toHaveCount(0);
      if (process.env.CLEANFLOW_E2E_SHOTS) {
        await page.screenshot({ path: `${process.env.CLEANFLOW_E2E_SHOTS}/deleted-detail-${viewport.width}.png`, fullPage: true });
      }
      await page.getByRole("button", { name: /Back/ }).first().click();
      await expect(page.getByRole("button", { name: "View E2E Deleted Property" })).toBeVisible();
    }
  } finally {
    await deleted.delete();
  }
});
