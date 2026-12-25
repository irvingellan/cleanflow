import { describe, expect, it } from "vitest";
import { buildStatementDraft } from "./billingStatementModel.js";
import { statementDocument, statementFileName, statementLanguages, statementText } from "./statementDocument.js";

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
    expect(statementDocument(draft, { language: "en" })).toEqual({
      language: "en", title: "Cleaning statement", company: "", client: "Synthetic Client A", period: "Nov 9 – 15, 2026", note: "",
      houses: [
        { key: "lake", name: "Lake House", address: "100 Example St", total: "$2,400.00", rows: [
          { date: "Nov 10", detail: "", amount: "$1,180.00" },
          { date: "Nov 13", detail: "Deep cleaning", amount: "$1,180.00" },
          { date: "", detail: "Carpet stains", amount: "$40.00" },
        ] },
        { key: "cabin", name: "Cabin", address: "", total: null, rows: [{ date: "Nov 12", detail: "2 h 30 min × $45.00/h", amount: "$112.50" }] },
      ],
      count: "3 cleanings", subtotalLabel: "Subtotal", totalLabel: "Total", total: "$2,512.50",
    });
  });

  it("speaks the client's language and keeps US dollars", () => {
    expect(statementLanguages).toEqual(["en", "pt", "es"]);
    expect(statementDocument(draft, { language: "pt" })).toMatchObject({ title: "Demonstrativo de limpezas", count: "3 limpezas", total: "$2,512.50" });
    expect(statementDocument(draft, { language: "es" })).toMatchObject({ title: "Estado de cuenta", count: "3 limpiezas", total: "$2,512.50" });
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
    expect(statementText(statementDocument(draft, { language: "en", company: " Example Cleaning ", note: " Thank you! " }))).toBe([
      "Hi! Here is the cleaning statement for Synthetic Client A, Nov 9 – 15, 2026.", "",
      "*Lake House*", "100 Example St",
      "Nov 10 · $1,180.00", "Nov 13 · Deep cleaning · $1,180.00", "Carpet stains · $40.00", "Subtotal: $2,400.00", "",
      "*Cabin*", "Nov 12 · 2 h 30 min × $45.00/h · $112.50", "",
      "*Total: $2,512.50* (3 cleanings)", "",
      "Thank you!", "",
      "Example Cleaning",
    ].join("\n"));
  });

  it("greets in Portuguese and Spanish, and says one cleaning in the singular", () => {
    const one = buildStatementDraft({ client, period, properties, jobs: [job()] });
    expect(statementText(statementDocument(one, { language: "pt" }))).toMatch(/^Olá! Este é o demonstrativo de limpezas de Synthetic Client A, 9 – 15 de nov\. de 2026\.\n[\s\S]*\(1 limpeza\)$/);
    expect(statementText(statementDocument(one, { language: "es" }))).toMatch(/^¡Hola! Este es el estado de cuenta de las limpiezas de Synthetic Client A, 9–15 nov 2026\.\n[\s\S]*\(1 limpieza\)$/);
  });
});

it("names the file by client and first day, without characters a phone or a computer refuses", () => {
  expect(statementFileName({ clientName: "José & Ana / Praia: Nº 2", period })).toBe("statement-jose-ana-praia-no-2-2026-11-09.pdf");
  expect(statementFileName({ clientName: "", period })).toBe("statement-2026-11-09.pdf");
});
