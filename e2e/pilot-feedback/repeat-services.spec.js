// Services that repeat, on the real screens, with fictitious services in memory.
// Desktop Chromium + WebKit iPhone 13, light and dark. "Today" is December 26, 2026.
import { expect, isMobile, noHorizontalScroll, test } from "./support.js";

const schedule = (page) => page.evaluate(() => globalThis.__syntheticRepeat);
const service = async (page, id) => (await schedule(page)).find((job) => job.id === id);
const section = (page) => page.locator("details.job-detail-section", { has: page.locator(".repeat-section") });
const day = (page, name) => page.getByRole("button", { name });
const open = async (page, query, now = "2026-12-26T10:00:00-08:00") => {
  await page.clock.setFixedTime(new Date(now));
  await page.goto(`/?${query}`);
};

test("one form creates every service of the repetition, and leaves out the days this house already has", async ({ page }) => {
  await open(page, "screen=new-service&lang=pt");
  await page.getByLabel("Data", { exact: true }).fill("2026-12-28");
  await page.getByLabel(/^Repetir/).selectOption("WEEKLY");
  await day(page, "terça-feira").click();
  // The Tuesdays of the other repetition of this house are already there.
  await expect(day(page, "terça-feira, 5 de janeiro de 2027, já tem serviço")).toHaveAttribute("aria-pressed", "false");
  await day(page, "segunda-feira, 4 de janeiro de 2027").click();
  await page.getByLabel(/^Nome do hóspede/).fill("Hóspede Exemplo");
  const before = (await schedule(page)).length;
  const create = page.getByRole("button", { name: /^Criar \d+ serviços$/ });
  const count = Number(/\d+/.exec(await create.textContent())[0]);
  await create.click();
  await expect(page.getByRole("heading", { name: "Casa Jasmim (exemplo) · 2026-12-28" })).toBeVisible();

  const created = (await schedule(page)).slice(before);
  expect(created).toHaveLength(count);
  expect(created.map((job) => job.scheduledDate)).not.toContain("2027-01-04");
  expect(created.map((job) => job.scheduledDate)).not.toContain("2027-01-05");
  expect(created.filter((job) => job.guestName)).toHaveLength(1);
  expect(created.filter((job) => job.repeat.endsOn)).toEqual([created.at(-1)]);
});

test("the cleaner of one service joins the next ones, except on her days off", async ({ page }) => {
  await open(page, "screen=repeating-service&scenario=week-1&lang=pt");
  await expect(section(page)).toHaveAttribute("open");
  await page.getByRole("button", { name: "Colocar Ana Souza (exemplo) neles também" }).click();
  await expect(day(page, "terça-feira, 12 de janeiro de 2027, indisponível")).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Colocar Ana Souza (exemplo) em 2 serviços" }).click();
  await expect(page.getByText("Ana Souza (exemplo) entrou em mais 2 serviços.")).toBeVisible();
  // The one on her day off still needs someone, so the page keeps asking.
  await expect(page.getByText("Ainda falta cleaner em 1 dos próximos serviços.")).toBeVisible();
  expect((await service(page, "week-2")).assignedCleanerIds).toEqual(["cleaner-ana"]);
  expect((await service(page, "week-3")).assignedCleanerIds).toEqual([]);
});

test("stopping deletes the next services with one reason and keeps the ones she takes out", async ({ page }) => {
  await open(page, "screen=repeating-service&scenario=week-1&lang=pt");
  await page.getByRole("button", { name: "Parar de repetir" }).click();
  await day(page, "terça-feira, 5 de janeiro de 2027").click();
  const stop = page.getByRole("button", { name: "Excluir 2 serviços e parar" });
  await expect(stop).toBeDisabled();
  await page.getByRole("radio", { name: "Cliente cancelou" }).check();
  await stop.click();
  await expect(page.getByText("Repetição encerrada. 2 serviços excluídos.")).toBeVisible();
  await expect(page.getByText("Esta repetição foi encerrada. O app não avisa mais para criar datas.")).toBeVisible();
  const services = await schedule(page);
  expect(services.filter((job) => job.archivedAt).map(({ id, archiveReason }) => [id, archiveReason])).toEqual([
    ["week-3", "CLIENT_CANCELLED"], ["week-4", "CLIENT_CANCELLED"],
  ]);
  expect(services.some((job) => job.repeat?.endsOn)).toBe(false);
});

test("Home asks for more dates before they run out, and stops asking once they exist", async ({ page }) => {
  await open(page, "screen=repeating-home&lang=pt", "2027-01-13T10:00:00-08:00");
  await page.getByRole("button", { name: /Termina em 19 de jan.*Casa Jasmim.*Toda terça-feira/ }).click();
  await expect(section(page)).toBeInViewport();
  await expect(page.getByText("A repetição termina em 19 de jan. de 2027. Crie mais datas ou pare de repetir.")).toBeInViewport();
  await page.getByRole("button", { name: "Criar mais datas" }).click();
  // February 2 has a service of its own on this house.
  await expect(day(page, "terça-feira, 2 de fevereiro de 2027, já tem serviço")).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Criar 7 serviços" }).click();
  await expect(page.getByText("7 serviços criados.")).toBeVisible();
  await expect(page.getByText("A repetição vai até 16 de mar. de 2027.")).toBeVisible();
  await page.getByRole("button", { name: "Voltar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Repetições terminando" })).toHaveCount(0);
});

test("a service on its own becomes the first of a repetition", async ({ page }) => {
  await open(page, "screen=repeating-service&scenario=single&lang=pt");
  await page.getByText("Não repete", { exact: true }).first().click();
  await page.getByLabel(/^Repetir/).selectOption("MONTHLY");
  await expect(page.getByText("Uma vez por mês · 1ª terça-feira")).toBeVisible();
  await page.getByRole("button", { name: "Criar 5 serviços" }).click();
  await expect(page.getByText("5 serviços criados.")).toBeVisible();
  const services = await schedule(page);
  expect(services.filter((job) => job.repeat?.seriesId === "single").map((job) => job.scheduledDate)).toEqual([
    "2027-02-02", "2027-03-02", "2027-04-06", "2027-05-04", "2027-06-01", "2027-07-06",
  ]);
  expect((await service(page, "single")).repeat).toEqual({ seriesId: "single", frequency: "MONTHLY", weekdays: [2], weekOfMonth: 1 });
});

test("fits a small phone in the three languages, in every step", async ({ page }, testInfo) => {
  test.skip(!isMobile(testInfo), "The desktop has room to spare.");
  await page.setViewportSize({ width: 320, height: 640 });
  for (const [lang, buttons] of Object.entries({
    pt: [/^Colocar Ana/, "Criar mais datas", "Parar de repetir"], en: [/^Put Ana/, "Create more dates", "Stop repeating"], es: [/^Poner a Ana/, "Crear más fechas", "Dejar de repetir"],
  })) {
    const cancel = { pt: "Cancelar", en: "Cancel", es: "Cancelar" }[lang];
    await open(page, `screen=repeating-service&scenario=week-1&lang=${lang}`);
    for (const name of buttons) {
      await page.getByRole("button", { name }).click();
      await expect(section(page).getByRole("button", { name: cancel })).toBeVisible();
      expect(await noHorizontalScroll(page), `${lang} ${name}`).toBeLessThanOrEqual(1);
      await section(page).getByRole("button", { name: cancel }).click();
    }
  }
});
