import { describe, expect, it } from "vitest";
import { buildStatementDraft } from "./billingStatementModel.js";
import { nextPaymentDay, statementDocument, statementFileName, statementLanguages, statementText } from "./statementDocument.js";

const client = { id: "client-a", name: "Synthetic Client A" };
const period = { start: "2026-11-09", end: "2026-11-15" };
const properties = [
  { id: "lake", clientId: "client-a", name: "Lake House", address: "100 Example St" },
  { id: "cabin", clientId: "client-a", name: "Cabin", address: "" },
];
const job = (overrides = {}) => ({
  id: "job-1", clientId: "client-a", propertyId: "lake", scheduledDate: "2026-11-10", serviceType: "STANDARD",
  operationalStatus: "COMPLETED", dataProvenance: "REAL", clientPrice: 1180, ...overrides,
});
const draft = buildStatementDraft({ client, period, properties, jobs: [
  job(),
  job({ id: "job-2", scheduledDate: "2026-11-13", serviceType: "DEEP_CLEANING", billing: { additionalFees: [{ amountCents: 4000, reason: "Carpet stains" }] } }),
  job({ id: "job-3", scheduledDate: "2026-11-12", propertyId: "cabin", clientPrice: undefined,
    billing: { mode: "HOURLY", hourlyRateCents: 4500, hours: { approved: true, approvedMinutes: 150 } } }),
] });

describe("statement document", () => {
  it("tells the client each cleaning by house, with the address, the date and the amount", () => {
    expect(statementDocument(draft, { language: "en", issuedOn: "2026-11-16" })).toEqual({
      language: "en", title: "Invoice", company: "", logo: null, client: "Synthetic Client A", clientLabel: "Bill to",
      period: "Nov 9 – 15, 2026", facts: [
        { key: "issued", label: "Invoice date", value: "Nov 16, 2026" },
        { key: "period", label: "Service dates", value: "Nov 9 – 15, 2026" },
      ],
      houses: [
        { key: "lake", name: "Lake House", address: "100 Example St", total: "$2,400.00", rows: [
          { date: "Nov 10", detail: "", amount: "$1,180.00" },
          { date: "Nov 13", detail: "Deep cleaning", amount: "$1,180.00" },
          { date: "", detail: "Additional Cleaning Fee: Carpet stains", amount: "$40.00" },
        ] },
        { key: "cabin", name: "Cabin", address: "", total: null, rows: [{ date: "Nov 12", detail: "2 h 30 min × $45.00/h", amount: "$112.50" }] },
      ],
      count: "3 cleanings", subtotalLabel: "Subtotal", totalLabel: "Total", total: "$2,512.50",
      payLabel: "How to pay", howToPay: "", note: "",
    });
  });

  it("does not repeat the total as the subtotal of the only house", () => {
    const oneHouse = buildStatementDraft({ client, period, properties, jobs: [job(), job({ id: "job-2", scheduledDate: "2026-11-13" })] });
    expect(statementDocument(oneHouse)).toMatchObject({ total: "$2,360.00", houses: [{ key: "lake", total: null }] });
  });

  it("names the extra charge by itself when it has no reason", () => {
    const extra = buildStatementDraft({ client, period, properties, jobs: [job({ billing: { additionalFees: [{ amountCents: 4000 }] } })] });
    const detail = (language) => statementDocument(extra, { language }).houses[0].rows[1].detail;
    expect(statementLanguages.map(detail)).toEqual(["Additional Cleaning Fee", "Taxa adicional de limpeza", "Cargo adicional de limpieza"]);
  });

  it("says when it is due, with the day of the week, only when there is a date", () => {
    const due = (language, dueOn) => statementDocument(draft, { language, issuedOn: "2026-11-16", dueOn }).facts.find(({ key }) => key === "due");
    expect(due("en", "2026-11-17")).toEqual({ key: "due", label: "Due date", value: "Tuesday, Nov 17, 2026" });
    expect(due("pt", "2026-11-17")).toEqual({ key: "due", label: "Vencimento", value: "terça-feira, 17 de nov. de 2026" });
    expect(due("es", "2026-11-17").label).toBe("Vencimiento");
    expect(due("en", "")).toBeUndefined();
    expect(due("en", "2026-02-30")).toBeUndefined();
  });

  it("carries the logo and how to pay as the manager saved them", () => {
    const logo = { data: "data:image/jpeg;base64,/9j/AA==", width: 400, height: 170 };
    expect(statementDocument(draft, { language: "pt", company: " Example Cleaning ", logo, howToPay: " Zelle: 555 0100\nOu cheque " }))
      .toMatchObject({ company: "Example Cleaning", logo, payLabel: "Como pagar", howToPay: "Zelle: 555 0100\nOu cheque" });
  });

  it("speaks the client's language and keeps US dollars", () => {
    expect(statementLanguages).toEqual(["en", "pt", "es"]);
    expect(statementDocument(draft, { language: "pt" })).toMatchObject({ title: "Fatura", clientLabel: "Cliente", count: "3 limpezas", total: "$2,512.50" });
    expect(statementDocument(draft, { language: "es" })).toMatchObject({ title: "Factura", clientLabel: "Cliente", count: "3 limpiezas", total: "$2,512.50" });
  });

  it("carries nothing the client should not see", () => {
    const secret = job({ notes: "PRIVATE", keyCodeInfo: "PRIVATE", cleanerPayout: 777, assignedCleanerName: "PRIVATE" });
    const { document, text } = ((built) => ({ document: built, text: statementText(built) }))(
      statementDocument(buildStatementDraft({ client, period, properties: [{ ...properties[0], accessInstructions: "PRIVATE" }], jobs: [secret] }), { language: "en" }),
    );
    expect(JSON.stringify(document) + text).not.toMatch(/PRIVATE|777/);
  });
});

describe("statement as a WhatsApp message", () => {
  it("reads well on a phone, with the total in bold", () => {
    expect(statementText(statementDocument(draft, {
      language: "en", company: " Example Cleaning ", note: " Thank you! ", howToPay: "Zelle: 555 0100", issuedOn: "2026-11-16", dueOn: "2026-11-17",
    }))).toBe([
      "Hi! Here is the invoice for Synthetic Client A, Nov 9 – 15, 2026.", "",
      "*Lake House*", "100 Example St",
      "Nov 10 · $1,180.00", "Nov 13 · Deep cleaning · $1,180.00", "Additional Cleaning Fee: Carpet stains · $40.00", "Subtotal: $2,400.00", "",
      "*Cabin*", "Nov 12 · 2 h 30 min × $45.00/h · $112.50", "",
      "*Total: $2,512.50* (3 cleanings)", "Due date: Tuesday, Nov 17, 2026", "",
      "*How to pay*", "Zelle: 555 0100", "",
      "Thank you!", "",
      "Example Cleaning",
    ].join("\n"));
  });

  it("greets in Portuguese and Spanish, and says one cleaning in the singular", () => {
    const one = buildStatementDraft({ client, period, properties, jobs: [job()] });
    expect(statementText(statementDocument(one, { language: "pt" }))).toMatch(/^Olá! Esta é a fatura de Synthetic Client A, 9 – 15 de nov\. de 2026\.\n[\s\S]*\(1 limpeza\)$/);
    expect(statementText(statementDocument(one, { language: "es" }))).toMatch(/^¡Hola! Esta es la factura de Synthetic Client A, 9–15 nov 2026\.\n[\s\S]*\(1 limpieza\)$/);
  });
});

it("names the file by client and first day, without characters a phone or a computer refuses", () => {
  expect(statementFileName({ clientName: "José & Ana / Praia: Nº 2", period })).toBe("invoice-jose-ana-praia-no-2-2026-11-09.pdf");
  expect(statementFileName({ clientName: "", period })).toBe("invoice-2026-11-09.pdf");
});

it("finds the next day the client pays, counting today", () => {
  // 2026-12-28 is a Monday.
  expect(nextPaymentDay("2026-12-28", 2)).toBe("2026-12-29");
  expect(nextPaymentDay("2026-12-30", 5)).toBe("2027-01-01");
  expect(nextPaymentDay("2026-12-28", 1)).toBe("2026-12-28");
  expect(nextPaymentDay("2026-12-28", 0)).toBe("2027-01-03");
  for (const weekday of [null, undefined, 7, -1, 1.5, "2"]) expect(nextPaymentDay("2026-12-28", weekday)).toBe("");
});
