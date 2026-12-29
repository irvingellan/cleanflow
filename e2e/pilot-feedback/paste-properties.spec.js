// "Paste list" on the real screen, with fictitious properties and clients kept in memory.
// Desktop Chromium + WebKit iPhone 13, light and dark.
import { expect, test, noHorizontalScroll } from "./support.js";

const sheet = [
  ["Property name", "Address", "Client", "Client price", "Cleaner pay", "Lockbox", "Beds"],
  ["Harbor Loft", "123 Main Street", "Harbor Rentals", "$180.00", "$110.00", "0000", "2"],
  ["Cedar House", "8 Cedar Ave, Encinitas", "Ana Costa", "$1,285.00", "$640.00", "0000", "5"],
  ["Garden Studio", "40 Ocean View Blvd", "Harbor Rentals", "$45/h", "", "", "1"],
];
const field = (page) => page.getByRole("textbox", { name: "Lista de propriedades", exact: true });
const directory = (page) => page.evaluate(() => globalThis.__syntheticDirectory);
const row = (page, name) => page.getByRole("listitem", { name, exact: true });

async function pasteSheet(page) {
  await field(page).evaluate((element, table) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/html", `<table>${table.map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</table>`);
    clipboardData.setData("text/plain", table.flat().join("\n"));
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, sheet);
}

test.beforeEach(async ({ page }) => { await page.goto("/?screen=paste-properties&lang=pt"); });

test("the rows of a spreadsheet become properties to check, without showing the codes", async ({ page }) => {
  await pasteSheet(page);
  await expect(page.getByRole("heading", { name: "3 propriedades na lista" })).toBeVisible();
  await expect(page.getByText("2 novas · 1 já cadastrada")).toBeVisible();
  await expect(row(page, "Harbor Loft").getByRole("checkbox")).toBeDisabled();
  await expect(row(page, "Cedar House")).toContainText("Cliente $1,285.00 · Cleaner $640.00");
  await expect(row(page, "Cedar House")).toContainText("cliente novo");
  await expect(row(page, "Cedar House")).toContainText("Também vai: chave ou código");
  await expect(row(page, "Garden Studio")).toContainText("Um valor ficou de fora");
  await expect(page.getByRole("listitem").getByText("0000")).toHaveCount(0);
  // The button stays in reach along the whole list.
  await expect(page.getByRole("button", { name: "Cadastrar 2 propriedades" })).toBeInViewport({ ratio: 1 });
  expect(await noHorizontalScroll(page)).toBeLessThanOrEqual(1);
});

test("adds the new client once and the marked properties, and undo takes both away", async ({ page }) => {
  await pasteSheet(page);
  await page.getByRole("button", { name: "Cadastrar 2 propriedades" }).click();
  await expect(page.getByRole("heading", { name: "2 propriedades cadastradas" })).toBeVisible();
  await expect(page.getByText("1 cliente novo foi junto.")).toBeVisible();
  const added = await directory(page);
  expect(added.clients.map(({ name }) => name)).toEqual(["Harbor Rentals", "Ana Costa"]);
  expect(added.properties).toEqual([
    expect.objectContaining({ name: "Cedar House", address: "8 Cedar Ave, Encinitas", clientName: "Ana Costa", defaultClientPrice: 1285, defaultCleanerPrice: 640, keyCodeInfo: "0000", active: true }),
    expect.objectContaining({ name: "Garden Studio", clientId: "harbor", clientName: "Harbor Rentals" }),
  ]);
  expect(added.properties[1]).not.toHaveProperty("defaultClientPrice", expect.anything());

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Desfeito. Elas saíram das suas propriedades e dos seus clientes.")).toBeVisible();
  const undone = await directory(page);
  expect(undone.properties).toEqual([]);
  expect(undone.clients.map(({ name }) => name)).toEqual(["Harbor Rentals"]);
  await expect(page.getByRole("button", { name: "Cadastrar 2 propriedades" })).toBeEnabled();
});

test("one answer says whose the written properties are", async ({ page }) => {
  await field(page).fill("Casa Azul, 8 Cedar Ave\nCasa Verde, 10 Cedar Ave\nObrigada!");
  await expect(page.getByRole("heading", { name: "2 propriedades estão sem cliente na lista" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Marque o que cadastrar" })).toBeDisabled();
  await page.getByLabel("Quem é o cliente?").selectOption({ label: "Outro cliente…" });
  await page.getByLabel("Nome do cliente").fill("Ana Costa");
  await page.getByRole("button", { name: "Usar em todas" }).click();
  await expect(row(page, "Casa Azul")).toContainText("Ana Costa");
  await page.getByRole("button", { name: "Cadastrar 2 propriedades" }).click();
  await expect(page.getByRole("heading", { name: "2 propriedades cadastradas" })).toBeVisible();
  expect((await directory(page)).clients.map(({ name }) => name)).toEqual(["Harbor Rentals", "Ana Costa"]);
});

test("a column that was not understood is one choice away", async ({ page }) => {
  await pasteSheet(page);
  await page.getByText("Colunas", { exact: true }).click();
  await expect(page.getByLabel("Lockbox")).toHaveValue("code");
  await page.getByLabel("Beds").selectOption({ label: "Observações" });
  await expect(row(page, "Cedar House")).toContainText("Também vai: chave ou código, observações");
  expect(await noHorizontalScroll(page)).toBeLessThanOrEqual(1);
});
