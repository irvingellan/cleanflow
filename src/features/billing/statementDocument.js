import { defaultServiceType, normalizeServiceType } from "../../../functions/src/serviceTypes.js";
import { formatDateRange, formatPrice } from "../../lib/presentation.js";
import { serviceTypeLabel } from "../jobs/serviceTypeMessages.js";
import { formatWorkedMinutes } from "../pricing/WorkedTimeForm.jsx";
import { statementHouses } from "./billingStatementModel.js";

// What the client reads. The sheet on the screen, the WhatsApp message and the PDF
// are all written from the same document, so they never say different things.
const messages = {
  en: {
    title: "Invoice", client: "Bill to", issued: "Invoice date", period: "Service dates", due: "Due date",
    extra: "Additional Cleaning Fee", subtotal: "Subtotal", total: "Total", pay: "How to pay",
    count: (count) => `${count} ${count === 1 ? "cleaning" : "cleanings"}`,
    greeting: (client, period) => `Hi! Here is the invoice${client && ` for ${client}`}, ${period}.`,
  },
  pt: {
    title: "Fatura", client: "Cliente", issued: "Data da fatura", period: "Período", due: "Vencimento",
    extra: "Taxa adicional de limpeza", subtotal: "Subtotal", total: "Total", pay: "Como pagar",
    count: (count) => `${count} ${count === 1 ? "limpeza" : "limpezas"}`,
    greeting: (client, period) => `Olá! Esta é a fatura${client && ` de ${client}`}, ${period}.`,
  },
  es: {
    title: "Factura", client: "Cliente", issued: "Fecha de la factura", period: "Período", due: "Vencimiento",
    extra: "Cargo adicional de limpieza", subtotal: "Subtotal", total: "Total", pay: "Cómo pagar",
    count: (count) => `${count} ${count === 1 ? "limpieza" : "limpiezas"}`,
    greeting: (client, period) => `¡Hola! Esta es la factura${client && ` de ${client}`}, ${period}.`,
  },
};
const locales = { en: "en-US", pt: "pt-BR", es: "es-ES" };

export const statementLanguages = Object.keys(messages);

const text = (value) => (typeof value === "string" ? value.trim() : "");
const money = (cents) => formatPrice(cents / 100);

function day(value, language, options) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return "";
  return new Intl.DateTimeFormat(locales[language], { day: "numeric", month: "short", timeZone: "UTC", ...options })
    .format(date).replace(/\s/g, " "); // no thin spaces in a message
}

/** The next day the client pays, today included; empty when the client has no fixed day (0 is Sunday). */
export function nextPaymentDay(today, weekday) {
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return "";
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + (weekday - date.getUTCDay() + 7) % 7);
  return date.toISOString().slice(0, 10);
}

/** Whether a typed date can be paid by: whole, and not in the past. */
export const isPaymentDate = (date, today) => date.length === today.length && date >= today;

/** The type only when it is not the usual cleaning, and how an hourly amount was reached. */
function lineDetail(line, language) {
  const type = normalizeServiceType(line.serviceType);
  return [
    type !== defaultServiceType && serviceTypeLabel(language, type),
    line.minutes !== undefined && `${formatWorkedMinutes(line.minutes)} × ${money(line.rateCents)}/h`,
  ].filter(Boolean).join(" · ");
}

export function statementDocument(draft, {
  language = "en", company = "", logo = null, howToPay = "", note = "", issuedOn = "", dueOn = "",
} = {}) {
  const words = messages[language] ? language : "en";
  const t = messages[words];
  const period = formatDateRange(draft.period.start, draft.period.end, words).replace(/\s/g, " ");
  const houses = statementHouses(draft.lines);
  return {
    language: words,
    title: t.title,
    company: text(company),
    logo,
    clientLabel: t.client,
    client: draft.clientName,
    period,
    facts: [
      { key: "issued", label: t.issued, value: day(issuedOn, words, { year: "numeric" }) },
      { key: "period", label: t.period, value: period },
      { key: "due", label: t.due, value: day(dueOn, words, { weekday: "long", year: "numeric" }) },
    ].filter(({ value }) => value),
    houses: houses.map((house) => {
      const rows = house.lines.flatMap((line) => [
        { date: day(line.date, words), detail: lineDetail(line, words), amount: money(line.baseCents) },
        ...line.fees.map((fee) => ({ date: "", detail: [t.extra, fee.reason].filter(Boolean).join(": "), amount: money(fee.amountCents) })),
      ]);
      // One amount is its own subtotal, and one house has the total.
      const total = houses.length > 1 && rows.length > 1 ? money(house.totalCents) : null;
      return { key: house.key, name: house.name, address: house.address, rows, total };
    }),
    count: t.count(draft.lines.length),
    subtotalLabel: t.subtotal,
    totalLabel: t.total,
    total: money(draft.totalCents),
    payLabel: t.pay,
    howToPay: text(howToPay),
    note: text(note),
  };
}

const bold = (value) => `*${value.replaceAll("*", "")}*`;

/** The whole invoice as one message, in WhatsApp's own format. */
export function statementText(document) {
  const t = messages[document.language];
  const due = document.facts.find(({ key }) => key === "due");
  return [
    [t.greeting(document.client, document.period)],
    ...document.houses.map((house) => [
      house.name && bold(house.name),
      house.address,
      ...house.rows.map(({ date, detail, amount }) => [date, detail, amount].filter(Boolean).join(" · ")),
      house.total && `${document.subtotalLabel}: ${house.total}`,
    ]),
    [`${bold(`${document.totalLabel}: ${document.total}`)} (${document.count})`, due && `${due.label}: ${due.value}`],
    document.howToPay ? [bold(document.payLabel), document.howToPay] : [],
    [document.note],
    [document.company],
  ].map((block) => block.filter(Boolean).join("\n")).filter(Boolean).join("\n\n");
}

export function statementFileName({ clientName, period }) {
  const name = text(clientName).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return ["invoice", name, period.start].filter(Boolean).join("-") + ".pdf";
}
