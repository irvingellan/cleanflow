// "Paste schedule" on the real screen, with fictitious houses and an in-memory
// schedule. Desktop Chromium + WebKit iPhone 13, light and dark.
import { expect, test, noHorizontalScroll } from "./support.js";

const message = [
  "Oi! Consegue limpar a Beach House dia 28 às 11h?",
  "Casa Verde sexta 10h, 2 cleaners",
  "Loft 30/12 9h",
  "Chalé Azul 03/01 12h",
  "Obrigada!",
].join("\n");

const field = (page) => page.getByLabel("Mensagem ou lista");
const marked = (page) => page.getByRole("checkbox", { checked: true });
const savedServices = (page) => page.evaluate(() => globalThis.__syntheticSchedule);

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-22T10:00:00-08:00"));
  await page.goto("/?screen=paste&lang=pt");
});

test("a message becomes services to review, and only the clear ones start marked", async ({ page }) => {
  await field(page).fill(message);
  await expect(page.getByText("4 serviços no texto")).toBeVisible();
  await expect(marked(page)).toHaveCount(2);
  await expect(page.getByRole("checkbox", { name: /^Criar Beach House em seg, 28 de dez/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Criar Casa Verde em sex, 25 de dez/ })).toBeChecked();
  await expect(page.getByText("Qual destas casas?")).toBeVisible();
  await expect(page.getByText("Qual casa é “Chalé Azul”?")).toBeVisible();
  // The button stays in reach along the whole list.
  await expect(page.getByRole("button", { name: "Criar 2 serviços" })).toBeInViewport({ ratio: 1 });
  expect(await noHorizontalScroll(page)).toBeLessThanOrEqual(1);
});

test("creates only what is marked, keeps the text out of the service and does not offer it twice", async ({ page }) => {
  await field(page).fill(message);
  await page.getByRole("button", { name: "Criar 2 serviços" }).click();
  await expect(page.getByRole("heading", { name: "2 serviços criados" })).toBeVisible();
  expect(await savedServices(page)).toEqual([
    expect.objectContaining({ propertyId: "beach", scheduledDate: "2026-12-28", scheduledStart: "11:00", notes: "" }),
    expect.objectContaining({ propertyId: "verde", scheduledDate: "2026-12-25", scheduledStart: "10:00", requiredCleanerCount: 2, notes: "" }),
  ]);

  await page.getByRole("button", { name: "Abrir Beach House" }).click();
  await page.getByRole("button", { name: "Voltar de Beach House" }).click();
  await expect(page.getByRole("heading", { name: "2 serviços criados" })).toBeVisible();

  await page.getByRole("button", { name: "Voltar à lista" }).click();
  await expect(page.getByText("2 já na agenda")).toBeVisible();
  await expect(marked(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Marque o que criar" })).toBeDisabled();
});

test("undo takes the created services out of the schedule and offers them again", async ({ page }) => {
  await field(page).fill(message);
  await page.getByRole("button", { name: "Criar 2 serviços" }).click();
  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Desfeito. Os serviços saíram da agenda.")).toBeVisible();
  expect((await savedServices(page)).map(({ archiveReason }) => archiveReason)).toEqual(["MISTAKE_OR_DUPLICATE", "MISTAKE_OR_DUPLICATE"]);
  await expect(page.getByRole("button", { name: "Criar 2 serviços" })).toBeEnabled();
});

test("a table copied from a spreadsheet keeps its columns", async ({ page }) => {
  const rows = [["Casa", "Data", "Hora", "Cleaner"], ["Beach House", "12/28/2026", "11:00 AM", "Ana"], ["Sunset Villa", "12/29/2026", "1:30 PM", ""]];
  await field(page).evaluate((element, table) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/html", `<table>${table.map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</table>`);
    clipboardData.setData("text/plain", table.flat().join("\n"));
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, rows);
  await expect(page.getByText("2 serviços no texto")).toBeVisible();
  await expect(marked(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Criar 2 serviços" }).click();
  await expect(page.getByRole("heading", { name: "2 serviços criados" })).toBeVisible();
  expect((await savedServices(page)).map((job) => [job.propertyId, job.scheduledDate, job.scheduledStart])).toEqual([
    ["beach", "2026-12-28", "11:00"], ["sunset", "2026-12-29", "13:30"],
  ]);
});
