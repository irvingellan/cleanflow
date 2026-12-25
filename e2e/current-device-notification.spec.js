import { expect, test } from "@playwright/test";
import { e2eManager } from "./globalSetup.js";

const labels = {
  en: {
    signIn: "Sign in", email: "Email", password: "Password",
    enable: "Turn on", on: "On for this device", test: "Send a test", testing: "Sending a test…",
    accepted: "Test sent. Check whether the notification appeared on this device.",
  },
  pt: {
    signIn: "Entrar", email: "E-mail", password: "Senha",
    enable: "Ativar", on: "Ativas neste aparelho", test: "Enviar teste", testing: "Enviando teste…",
    accepted: "Teste enviado. Veja se a notificação apareceu neste aparelho.",
  },
  es: {
    signIn: "Ingresar", email: "Correo electrónico", password: "Contraseña",
    enable: "Activar", on: "Activas en este dispositivo", test: "Enviar prueba", testing: "Enviando prueba…",
    accepted: "Prueba enviada. Mira si la notificación apareció en este dispositivo.",
  },
};

async function openAccount(page, { locale = "en", state = "ready", permission = "enabled", result = "pending" } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((language) => localStorage.setItem("cleanflow-language", language), locale);
  // Only provider transport is synthetic. Real local Auth and Firestore
  // manager membership still gate the normal shell; no OS permission/push
  // or production credential is needed or claimed by these Chromium checks.
  await page.route("**/src/features/notifications/notificationService.js*", async (route) => {
    await route.fulfill({ contentType: "application/javascript", body: `
      export async function getPushChannelDiagnostics() {
        window.__notificationCheckCalls = (window.__notificationCheckCalls || 0) + 1;
        return { state: ${JSON.stringify(state)} };
      }
      export async function enablePushNotifications() {
        window.__enableCalls = (window.__enableCalls || 0) + 1;
        return { state: ${JSON.stringify(permission)} };
      }
      export function getLocalPushDeviceId() { return "11111111-2222-4333-8444-555555555555"; }
      export function getCachedFcmRegistrationState() { return "registered"; }
      export function getCachedFcmRegistrationDiagnostic() { return { state: "registered", stage: null, code: null }; }
      export async function refreshPushNotifications() { return { state: "registered" }; }
      export async function prepareManagerPushSignOut() { return { deactivated: false, signOutGeneration: 1 }; }
      export function abortManagerPushSignOut() { return true; }
      export async function testCurrentDeviceNotifications() {
        window.__currentDeviceTestCalls = (window.__currentDeviceTestCalls || 0) + 1;
        return ${result === "pending"
    ? 'new Promise((resolve) => { window.__resolveCurrentDeviceTest = resolve; })'
    : JSON.stringify({ state: result })};
      }
    ` });
  });
  await page.route("**/src/features/notifications/notificationHealthReporter.js*", async (route) => {
    await route.fulfill({
      contentType: "application/javascript",
      body: "export async function reportCurrentManagerNotificationHealth() { return true; }",
    });
  });
  await page.goto("/");
  await page.getByLabel(labels[locale].email, { exact: true }).fill(e2eManager.email);
  await page.getByLabel(labels[locale].password, { exact: true }).fill(e2eManager.password);
  await page.getByRole("button", { name: labels[locale].signIn, exact: true }).click();
  // The row stays mounted for health checks; its button lives in the account panel.
  await page.locator(".cf-account-button").click();
  return page.locator(".cf-account-panel");
}

const calls = (page) => page.evaluate(() => ({
  enable: window.__enableCalls || 0, test: window.__currentDeviceTestCalls || 0, check: window.__notificationCheckCalls || 0,
}));
const fitsThePhone = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

for (const locale of Object.keys(labels)) {
  test(`mobile current-device test is explicit, single pending action and acceptance is not phone delivery (${locale})`, async ({ page }) => {
    const text = labels[locale];
    const account = await openAccount(page, { locale });
    const enable = account.getByRole("button", { name: text.enable, exact: true });
    await expect(enable).toBeEnabled();
    expect((await enable.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await calls(page)).toMatchObject({ enable: 0, test: 0 });

    await enable.click();
    await expect(account.getByText(text.on, { exact: true })).toBeVisible();
    expect(await calls(page)).toMatchObject({ enable: 1, test: 0 });

    const button = account.getByRole("button", { name: text.test, exact: true });
    await button.click();
    const pending = account.getByRole("button", { name: text.testing, exact: true });
    await expect(pending).toBeDisabled();
    await expect(pending).toHaveAttribute("aria-busy", "true");
    expect(await calls(page)).toMatchObject({ enable: 1, test: 1 });
    await page.evaluate(() => window.__resolveCurrentDeviceTest({ state: "fcm-accepted" }));
    await expect(account.getByText(text.accepted, { exact: true })).toBeVisible();
    await expect(button).toBeEnabled();
    expect(await calls(page)).toMatchObject({ enable: 1, test: 1 });
    await fitsThePhone(page);
  });
}

test("mobile denied permission exposes settings guidance and check again without silently testing", async ({ page }) => {
  const account = await openAccount(page, { permission: "denied" });
  await account.getByRole("button", { name: "Turn on", exact: true }).click();
  await expect(account.getByText("Blocked on this device", { exact: true })).toBeVisible();
  await expect(account.getByText("Allow CleanFlow notifications in the settings of this device or browser. Then come back here.", { exact: true })).toBeVisible();
  const before = await calls(page);
  await account.getByRole("button", { name: "Check again", exact: true }).click();
  await expect.poll(async () => (await calls(page)).check).toBe(before.check + 1);
  await expect(account.getByRole("button", { name: "Turn on", exact: true })).toBeEnabled();
  await expect(account.getByRole("button", { name: "Check again", exact: true })).toHaveCount(0);
  expect(await calls(page)).toMatchObject({ enable: 1, test: 0 });
  await fitsThePhone(page);
});

test("mobile unsupported browser explains installed iPhone app prerequisite without silent retries", async ({ page }) => {
  const account = await openAccount(page, { state: "unavailable" });
  await expect(account.getByText("Not available in this browser", { exact: true })).toBeVisible();
  await expect(account.getByText("On an iPhone or iPad, open CleanFlow from the Home Screen.", { exact: true })).toBeVisible();
  await expect(account.getByRole("button", { name: "Check again", exact: true })).toBeEnabled();
  await expect(account.getByRole("button", { name: "Turn on", exact: true })).toHaveCount(0);
  expect(await calls(page)).toMatchObject({ enable: 0, test: 0 });
  await fitsThePhone(page);
});
