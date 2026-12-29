import { describe, expect, it } from "vitest";
import { readPropertyList } from "./propertyListParser.js";

const table = (...rows) => rows.map((cells) => cells.join("\t")).join("\n");
const read = (text, options) => readPropertyList(text, options);
const only = (rows, ...fields) => rows.map((row) => Object.fromEntries(fields.map((field) => [field, row[field]])));
const roles = ({ columns }) => columns.map(({ role }) => role);

describe("a table with titles", () => {
  it("reads property, address, client and prices", () => {
    const list = read(table(
      ["Property", "Address", "Client", "Client price", "Cleaner pay"],
      ["Harbor Loft", "123 Main St, San Diego, CA 92101", "Harbor Rentals", "$180.00", "90"],
      ["Cedar House", "8 Cedar Ave, Encinitas", "Ana Costa", "1,285.00", ""],
    ));
    expect(roles(list)).toEqual(["name", "address", "client", "clientPrice", "cleanerPrice"]);
    expect(only(list.rows, "name", "address", "client", "clientPrice", "cleanerPrice")).toEqual([
      { name: "Harbor Loft", address: "123 Main St, San Diego, CA 92101", client: "Harbor Rentals", clientPrice: "180", cleanerPrice: "90" },
      { name: "Cedar House", address: "8 Cedar Ave, Encinitas", client: "Ana Costa", clientPrice: "1285", cleanerPrice: "" },
    ]);
  });

  it.each([
    ["Portuguese", ["Imóvel", "Endereço", "Proprietário", "Telefone", "Preço do cliente", "Valor da cleaner", "Senha da porta", "Observações"]],
    ["Spanish", ["Propiedad", "Dirección", "Dueño", "Teléfono", "Precio cliente", "Pago a la cleaner", "Código de la puerta", "Notas"]],
  ])("knows the titles in %s", (_, titles) => {
    const list = read(table(titles, ["Casa Azul", "8 Cedar Ave", "Ana Costa", "(619) 555-0142", "150", "75", "0000#", "Dois gatos"]));
    expect(roles(list)).toEqual(["name", "address", "client", "phone", "clientPrice", "cleanerPrice", "code", "notes"]);
  });

  it("reads the customer list another app exports: the address is the property", () => {
    const list = read(table(
      ["First Name", "Last Name", "Company", "Email", "Mobile Phone", "Street 1", "City", "State", "Zip code", "Country", "Frequency"],
      ["Ana", "Costa", "", "ana@example.com", "+1 619 555 0142", "8 Cedar Ave", "Encinitas", "CA", "92024", "USA", "Weekly"],
    ));
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0]).toMatchObject({
      name: "8 Cedar Ave", client: "Ana Costa", email: "ana@example.com", phone: "+1 619 555 0142", address: "8 Cedar Ave, Encinitas, CA, 92024",
    });
    expect(list.columns.filter(({ role }) => !role).map(({ title }) => title)).toEqual(["Company", "Country", "Frequency"]);
  });

  it("uses the address where the job is, not the one for the bill, when there are both", () => {
    const titles = ["First Name", "Last Name", "Display Name", "Billing Street 1", "Billing City", "Service Street 1", "Service City"];
    const both = read(table(titles, ["Ana", "Costa", "Ana Costa", "9 Office Rd", "Vista", "8 Cedar Ave", "Encinitas"]));
    expect(both.rows[0]).toMatchObject({ name: "8 Cedar Ave", address: "8 Cedar Ave, Encinitas", client: "Ana Costa" });
    expect(read(table(titles.slice(0, 5), ["Ana", "Costa", "Ana Costa", "9 Office Rd", "Vista"])).rows[0]).toMatchObject({ address: "9 Office Rd, Vista" });
  });

  it("takes a plain Name for the person when the list has phones, and for the property when it does not", () => {
    expect(read(table(["Name", "Phone", "Address"], ["Ana Costa", "619 555 0142", "8 Cedar Ave"])).rows[0]).toMatchObject({ client: "Ana Costa", name: "8 Cedar Ave" });
    expect(read(table(["Name", "Address"], ["Cedar House", "8 Cedar Ave"])).rows[0]).toMatchObject({ client: "", name: "Cedar House" });
    expect(read(table(["Name", "Phone", "Owner"], ["Cedar House", "619 555 0142", "Ana Costa"])).rows[0]).toMatchObject({ client: "Ana Costa", name: "Cedar House" });
  });

  it("does not take a price by the hour for the price of a job, and says so", () => {
    const list = read(table(["Property", "Price", "Cleaner pay"], ["Harbor Loft", "$45/h", "25 per hour"], ["Cedar House", "150", "75"]));
    expect(only(list.rows, "clientPrice", "cleanerPrice", "hasUnreadPrice")).toEqual([
      { clientPrice: "", cleanerPrice: "", hasUnreadPrice: true }, { clientPrice: "150", cleanerPrice: "75", hasUnreadPrice: false },
    ]);
    expect(roles(read(table(["Property", "Hourly rate"], ["Harbor Loft", "45"])))).toEqual(["name", null]);
  });

  it.each([
    ["180", "180"], ["$180.50", "180.5"], ["US$ 1,285.00", "1285"], ["1.285,00", "1285"], ["1,285", "1285"], ["89,90", "89.9"], ["0", "0"],
  ])("reads the amount %s", (written, amount) => {
    expect(read(table(["Property", "Price"], ["Harbor Loft", written])).rows[0]).toMatchObject({ clientPrice: amount, hasUnreadPrice: false });
  });

  it.each([["-50"], ["150 / 180"], ["ask"], ["1,2,3"], ["99999999"]])("leaves out %s instead of guessing an amount", (written) => {
    expect(read(table(["Property", "Price"], ["Harbor Loft", written])).rows[0]).toMatchObject({ clientPrice: "", hasUnreadPrice: true });
  });

  it("keeps a cell with a line break together, as spreadsheets copy it", () => {
    const list = read("Property\tAddress\tNotes\nHarbor Loft\t\"123 Main St\nUnit 2\"\t\"Say \"\"hi\"\" to the cat\"\nCedar House\t8 Cedar Ave\t");
    expect(only(list.rows, "name", "address", "notes")).toEqual([
      { name: "Harbor Loft", address: "123 Main St, Unit 2", notes: "Say \"hi\" to the cat" }, { name: "Cedar House", address: "8 Cedar Ave", notes: "" },
    ]);
  });

  it("reads a file with commas and one with semicolons", () => {
    expect(read("Property,Address,Client\n\"Harbor Loft\",\"123 Main St, San Diego\",Harbor Rentals").rows[0])
      .toMatchObject({ name: "Harbor Loft", address: "123 Main St, San Diego", client: "Harbor Rentals" });
    expect(read("Casa;Endereço;Cliente\nCasa Azul;Rua das Flores, 20;Ana Costa").rows[0])
      .toMatchObject({ name: "Casa Azul", address: "Rua das Flores, 20", client: "Ana Costa" });
  });

  it("reads a table written with bars", () => {
    const list = read("| Property | Client |\n| --- | --- |\n| Harbor Loft | Harbor Rentals |");
    expect(only(list.rows, "name", "client")).toEqual([{ name: "Harbor Loft", client: "Harbor Rentals" }]);
  });

  it("says which code is which when there are several", () => {
    const two = read(table(["Property", "Door code", "Gate code"], ["Harbor Loft", "0000", "1111"], ["Cedar House", "2222", ""]));
    expect(only(two.rows, "code")).toEqual([{ code: "Door code: 0000 · Gate code: 1111" }, { code: "Door code: 2222" }]);
    expect(read(table(["Property", "Lockbox"], ["Harbor Loft", "0000"])).rows[0].code).toBe("0000");
  });

  it("follows the manager when she says what a column is", () => {
    const text = table(["Property", "Contact", "Amount"], ["Harbor Loft", "Harbor Rentals", "180"]);
    expect(roles(read(text))).toEqual(["name", null, "clientPrice"]);
    const list = read(text, { chosen: { 1: "client", 2: "cleanerPrice" } });
    expect(list.rows[0]).toMatchObject({ client: "Harbor Rentals", clientPrice: "", cleanerPrice: "180" });
    expect(read(text, { chosen: { 0: null } }).rows).toEqual([]);
  });

  it("finds the titles under the name of the list, and does not take a property for a title", () => {
    const list = read(table(["Clients 2026", "", ""], ["Property", "Contact", "Client"], ["Guest House", "Leo", "Main Street Rentals"]));
    expect(only(list.rows, "name", "client")).toEqual([{ name: "Guest House", client: "Main Street Rentals" }]);
    expect(list.ignoredLines).toEqual(["Clients 2026"]);
    expect(only(read(table(["Beach House", "Home Rentals"], ["Casa Azul", "Ana Costa"])).rows, "name", "client")).toEqual([
      { name: "Beach House", client: "Home Rentals" }, { name: "Casa Azul", client: "Ana Costa" },
    ]);
  });

  it("tells the units of one building apart", () => {
    expect(only(read(table(["Building", "Property", "Unit"], ["A", "Harbor Towers", "204"], ["A", "Harbor Towers", "305"])).rows, "name"))
      .toEqual([{ name: "Harbor Towers 204" }, { name: "Harbor Towers 305" }]);
    expect(only(read(table(["Street", "Unit", "City"], ["123 Main St", "204", "San Diego"], ["123 Main St", "Apt 3", "San Diego"])).rows, "name", "address")).toEqual([
      { name: "123 Main St, 204", address: "123 Main St, 204, San Diego" }, { name: "123 Main St, Apt 3", address: "123 Main St, Apt 3, San Diego" },
    ]);
  });

  it("does not repeat an empty row nor the titles in the middle", () => {
    const list = read(table(["Property", "Client"], ["", ""], ["Harbor Loft", "Harbor Rentals"], ["Property", "Client"], ["Cedar House", "Ana Costa"]));
    expect(only(list.rows, "name")).toEqual([{ name: "Harbor Loft" }, { name: "Cedar House" }]);
  });
});

describe("a table without titles", () => {
  it("tells the columns by what is in them", () => {
    const list = read(table(
      ["Harbor Loft", "123 Main St, San Diego", "Harbor Rentals", "619-555-0142", "office@example.com", "180"],
      ["Cedar House", "8 Cedar Ave, Encinitas", "Ana Costa", "619-555-0199", "ana@example.com", "150"],
    ));
    expect(roles(list)).toEqual(["name", "address", "client", "phone", "email", null]);
    expect(list.columns[5]).toMatchObject({ title: "", sample: "180" });
    expect(list.rows).toHaveLength(2);
  });

  it("takes people with a phone for clients", () => {
    expect(read(table(["Ana Costa", "619-555-0142", "8 Cedar Ave"], ["Leo Sample", "619-555-0199", "9 Cedar Ave"])).rows[0])
      .toMatchObject({ client: "Ana Costa", name: "8 Cedar Ave" });
  });
});

describe("a written list", () => {
  it("reads one property per line", () => {
    const list = read("Harbor Loft - 123 Main St, San Diego, CA 92101 - Harbor Rentals\n• Cedar House, 8 Cedar Ave, Encinitas\n3) Casa Azul");
    expect(list.columns).toEqual([]);
    expect(only(list.rows, "name", "address", "client")).toEqual([
      { name: "Harbor Loft", address: "123 Main St, San Diego, CA 92101", client: "Harbor Rentals" },
      { name: "Cedar House", address: "8 Cedar Ave, Encinitas", client: "" },
      { name: "Casa Azul", address: "", client: "" },
    ]);
  });

  it("names a property by its street when the line is only an address", () => {
    expect(only(read("1820 Maple Dr, Encinitas, CA 92024\n8 Cedar Ave").rows, "name", "address")).toEqual([
      { name: "1820 Maple Dr", address: "1820 Maple Dr, Encinitas, CA 92024" }, { name: "8 Cedar Ave", address: "8 Cedar Ave" },
    ]);
  });

  it("knows whose properties are under a heading", () => {
    const list = read("Here are the houses:\n\nHarbor Rentals:\n- Harbor Loft\n- Harbor Studio, 125 Main St\n\nCliente: Ana Costa\nCedar House");
    expect(only(list.rows, "name", "client")).toEqual([
      { name: "Harbor Loft", client: "Harbor Rentals" }, { name: "Harbor Studio", client: "Harbor Rentals" }, { name: "Cedar House", client: "Ana Costa" },
    ]);
    expect(list.ignoredLines).toEqual(["Here are the houses:"]);
  });

  it("keeps the phone and the e-mail, and never reads an amount here", () => {
    const list = read("Cedar House, 8 Cedar Ave - Ana Costa - (619) 555-0142 - ana@example.com - $150");
    expect(list.rows[0]).toMatchObject({ name: "Cedar House", client: "Ana Costa", phone: "(619) 555-0142", email: "ana@example.com", clientPrice: "", hasUnreadPrice: true });
  });

  it("reads an address with the client after it, and a name before a colon", () => {
    expect(only(read("8 Cedar Ave, Encinitas - Ana Costa\nCasa Azul: Rua das Flores, 20").rows, "name", "address", "client")).toEqual([
      { name: "8 Cedar Ave", address: "8 Cedar Ave, Encinitas", client: "Ana Costa" }, { name: "Casa Azul", address: "Rua das Flores, 20", client: "" },
    ]);
  });

  it("reads forms with a label on each line", () => {
    const list = read("Name: Cedar House\nAddress: 8 Cedar Ave\nOwner: Ana Costa\nLockbox: 0000\n\nName: Harbor Loft\nOwner: Harbor Rentals\nPrice: $180");
    expect(roles(list)).toEqual(["name", "address", "client", "code", "clientPrice"]);
    expect(only(list.rows, "name", "address", "client", "code", "clientPrice")).toEqual([
      { name: "Cedar House", address: "8 Cedar Ave", client: "Ana Costa", code: "0000", clientPrice: "" },
      { name: "Harbor Loft", address: "", client: "Harbor Rentals", code: "", clientPrice: "180" },
    ]);
  });

  it("leaves out the greeting, the title and the thanks around the list", () => {
    const list = read("Hola\nLista de casas\nCasa Azul\nHarbor Loft    123 Main St    Harbor Rentals\n¡Gracias!");
    expect(only(list.rows, "name", "address", "client")).toEqual([
      { name: "Casa Azul", address: "", client: "" }, { name: "Harbor Loft", address: "123 Main St", client: "Harbor Rentals" },
    ]);
    expect(list.ignoredLines).toEqual(["Hola", "¡Gracias!"]);
    expect(only(read("Hello Kitty House\nOla Loft").rows, "name")).toEqual([{ name: "Hello Kitty House" }, { name: "Ola Loft" }]);
  });

  it("skips the title of a single copied column", () => {
    expect(only(read("Properties\nHarbor Loft\nCedar House").rows, "name")).toEqual([{ name: "Harbor Loft" }, { name: "Cedar House" }]);
  });
});

it("reads the first 200 properties of a huge list and says it", () => {
  const many = Array.from({ length: 230 }, (_, index) => `House ${index + 1}`).join("\n");
  const list = read(many);
  expect(list.rows).toHaveLength(200);
  expect(list.isCut).toBe(true);
  expect(read("House 1").isCut).toBe(false);
});

it("gives each row a key that stays when another row is added below", () => {
  const first = read("Harbor Loft\nCedar House");
  const second = read("Harbor Loft\nCedar House\nCasa Azul\nHarbor Loft");
  expect(second.rows.slice(0, 2).map(({ key }) => key)).toEqual(first.rows.map(({ key }) => key));
  expect(new Set(second.rows.map(({ key }) => key)).size).toBe(4);
});

it("finds nothing in an empty text", () => {
  expect(read("  \n ")).toEqual({ columns: [], rows: [], ignoredLines: [], isCut: false });
});
