import { defaultServiceType, normalizeServiceType } from "../../../functions/src/serviceTypes.js";
import { formatDateRange, formatPrice } from "../../lib/presentation.js";
import { serviceTypeLabel } from "../jobs/serviceTypeMessages.js";
import { formatWorkedMinutes } from "../pricing/WorkedTimeForm.jsx";
import { statementHouses } from "./billingStatementModel.js";

// What the client reads. The sheet on the screen, the WhatsApp message and the PDF
// are all written from the same document, so they never say different things.
const messages = {
  en: {
    title: "Cleaning statement", subtotal: "Subtotal", total: "Total",
    count: (count) => `${count} ${count === 1 ? "cleaning" : "cleanings"}`,
    greeting: (client, period) => `Hi! Here is the cleaning statement${client && ` for ${client}`}, ${period}.`,
  },
  pt: {
    title: "Demonstrativo de limpezas", subtotal: "Subtotal", total: "Total",
    count: (count) => `${count} ${count === 1 ? "limpeza" : "limpezas"}`,
    greeting: (client, period) => `Olá! Este é o demonstrativo de limpezas${client && ` de ${client}`}, ${period}.`,
  },
  es: {
    title: "Estado de cuenta", subtotal: "Subtotal", total: "Total",
    count: (count) => `${count} ${count === 1 ? "limpieza" : "limpiezas"}`,
    greeting: (client, period) => `¡Hola! Este es el estado de cuenta de las limpiezas${client && ` de ${client}`}, ${period}.`,
  },
};
const locales = { en: "en-US", pt: "pt-BR", es: "es-ES" };

export const statementLanguages = Object.keys(messages);

const text = (value) => (typeof value === "string" ? value.trim() : "");
const money = (cents) => formatPrice(cents / 100);

function shortDate(value, language) {
  return new Intl.DateTimeFormat(locales[language], { day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
}

/** The type only when it is not the usual cleaning, and how an hourly amount was reached. */
function lineDetail(line, language) {
  const type = normalizeServiceType(line.serviceType);
  return [
    type !== defaultServiceType && serviceTypeLabel(language, type),
    line.minutes !== undefined && `${formatWorkedMinutes(line.minutes)} × ${money(line.rateCents)}/h`,
  ].filter(Boolean).join(" · ");
}

export function statementDocument(draft, { language = "en", company = "", note = "" } = {}) {
  const words = messages[language] ? language : "en";
  const t = messages[words];
  return {
    language: words,
    title: t.title,
    company: text(company),
    client: draft.clientName,
    period: formatDateRange(draft.period.start, draft.period.end, words).replace(/\s/g, " "), // no thin spaces in a message
    note: text(note),
    houses: statementHouses(draft.lines).map((house) => {
      const rows = house.lines.flatMap((line) => [
        { date: shortDate(line.date, words), detail: lineDetail(line, words), amount: money(line.baseCents) },
        ...line.fees.map((fee) => ({ date: "", detail: fee.reason, amount: money(fee.amountCents) })),
      ]);
      // One amount is its own subtotal.
      return { key: house.key, name: house.name, address: house.address, rows, total: rows.length > 1 ? money(house.totalCents) : null };
    }),
    count: t.count(draft.lines.length),
    subtotalLabel: t.subtotal,
    totalLabel: t.total,
    total: money(draft.totalCents),
  };
}

const bold = (value) => `*${value.replaceAll("*", "")}*`;

/** The whole statement as one message, in WhatsApp's own format. */
export function statementText(document) {
  const t = messages[document.language];
  return [
    [t.greeting(document.client, document.period)],
    ...document.houses.map((house) => [
      house.name && bold(house.name),
      house.address,
      ...house.rows.map(({ date, detail, amount }) => [date, detail, amount].filter(Boolean).join(" · ")),
      house.total && `${document.subtotalLabel}: ${house.total}`,
    ]),
    [`${bold(`${document.totalLabel}: ${document.total}`)} (${document.count})`],
    [document.note],
    [document.company],
  ].map((block) => block.filter(Boolean).join("\n")).filter(Boolean).join("\n\n");
}

export function statementFileName({ clientName, period }) {
  const name = text(clientName).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return ["statement", name, period.start].filter(Boolean).join("-") + ".pdf";
}
