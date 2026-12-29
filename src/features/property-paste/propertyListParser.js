import { foldText } from "../schedule-paste/scheduleTextScan.js";
import { addressStrength, emailPattern, isPhone, isTitle, isTitleRow, readColumns, roleOfTitle } from "./propertyListColumns.js";

export const maximumPastedProperties = 200;
const maximumText = 200_000;
const maximumPrice = 100_000;
const escaped = { "\t": "\\t", "|": "\\|", ";": ";", ",": "," };

const oneLine = (text) => text.replace(/\s+/g, " ").trim();
const unitPart = /^(?:#|apt|apto|apartment|apartamento|unit|unidade|unidad|suite|ste|casa|bloco)?\.?\s*#?\s*(?:\d{1,4}[a-z]?|[a-z])$/;

/** "123 Main St, Unit 2" of "123 Main St, Unit 2, San Diego". */
function streetOf(address) {
  const [street, next = ""] = address.split(",").map((part) => part.trim());
  return unitPart.test(foldText(next)) ? `${street}, ${next}` : street;
}

/** Rows and cells. A cell with a line break inside arrives between quotes. */
function splitTable(text, delimiter) {
  const mark = escaped[delimiter];
  const cell = new RegExp(`(?:"((?:[^"]|"")*)"|([^\\n${mark}]*))(${mark}|\\n|$)`, "y");
  const rows = [[]];
  for (let match = cell.exec(text); match; match = cell.exec(text)) {
    const [, quoted, bare, end] = match;
    rows.at(-1).push((quoted === undefined ? bare : quoted.replaceAll("\"\"", "\"")).trim());
    if (!end) break;
    if (end === "\n") rows.push([]);
  }
  return rows.filter((cells) => cells.some(Boolean));
}

function delimiterOf(lines) {
  const share = (mark) => lines.filter((line) => line.includes(mark)).length / lines.length;
  if (share("\t") >= 0.3) return "\t";
  if (share("|") >= 0.6) return "|";
  if (share(";") >= 0.6) return ";";
  const titles = lines[0].split(",").map((cell) => cell.replaceAll("\"", "").trim());
  return titles.length > 1 && isTitleRow(titles) ? "," : null;
}

/** An amount in dollars as the form writes it, "" for an empty cell and null for anything that is not one plain amount. */
function readAmount(written) {
  const text = foldText(written).replace(/^(?:usd?|r)?\s*\$?\s*|\s*(?:usd|dollars?|dolares)$/g, "");
  if (!text) return "";
  if (!/^\d[\d.,]*$/.test(text)) return null;
  const [, whole, cents = ""] = /^([\d.,]*?)(?:[.,](\d{1,2}))?$/.exec(text) ?? [];
  if (whole === undefined || !/^(?:\d+|\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*)$/.test(whole)) return null;
  const amount = Number(`${whole.replace(/[.,]/g, "")}.${cents || 0}`);
  return amount <= maximumPrice ? String(amount) : null;
}

function tableRow(cells, columns) {
  const written = (role) => columns.filter((column) => column.role === role).map(({ index, title }) => ({ title, text: cells[index] ?? "" })).filter(({ text }) => text);
  const joined = (role, separator) => written(role).map(({ text }) => oneLine(text)).join(separator);
  const labelled = (role) => {
    const isSeveral = columns.filter((column) => column.role === role).length > 1;
    return written(role).map(({ title, text }) => (isSeveral && title ? `${title}: ${oneLine(text)}` : oneLine(text))).join(" · ");
  };
  const amount = (role) => readAmount(written(role)[0]?.text ?? "");
  const prices = [amount("clientPrice"), amount("cleanerPrice")];
  return {
    name: joined("name", " "), address: written("address").map(({ text }) => text.split("\n").map(oneLine).filter(Boolean).join(", ")).join(", "),
    client: joined("client", " "), phone: oneLine(written("phone")[0]?.text ?? ""), email: oneLine(written("email")[0]?.text ?? ""),
    clientPrice: prices[0] ?? "", cleanerPrice: prices[1] ?? "", hasUnreadPrice: prices.includes(null),
    code: labelled("code"), notes: labelled("notes"),
  };
}

const bullet = /^\s*(?:[-*•·]\s*|\d{1,3}[.)]\s+)/;
const amountInText = /(?:us|r)?\$\s*\d[\d.,]*(?:\s*\/\s*h\w*)?/i;
const phoneInText = /\+?\(?\d[\d\s().-]{8,}\d/g;
const courtesy = /^(?:hi|hello|hey|oi+|ola|hola|bom dia|boa tarde|boa noite|good (?:morning|afternoon|evening)|buen[oa]s (?:dias|tardes|noches)|thanks?|thank you|obrigad[oa]|gracias|valeu|ok)(?: (?:you|everyone|all|gente|pessoal|so much|much|muito|muchas|a todos))*$/;
const listWord = /\b(?:list|lista|houses?|casas?|homes?|propert(?:y|ies)|propriedades?|propiedades?|imove(?:l|is)|inmuebles?|address(?:es)?|enderecos?|direcciones)\b/;

/** "Address: 8 Cedar Ave" line by line: the labels are the titles, and a label seen again starts the next property. */
function tableOfLabels(lines) {
  const entries = lines.map((line) => /^([^:]{2,40}):\s+(\S.*)$/.exec(line.replace(bullet, "").trim())).filter((entry) => entry && roleOfTitle(entry[1]));
  const titles = [...new Set(entries.map(([, title]) => title))];
  if (new Set(titles.map(roleOfTitle)).size < 2 || entries.length < lines.length * 0.6) return null;
  const rows = [];
  for (const [, title, value] of entries) {
    const column = titles.indexOf(title);
    if (!rows.length || rows.at(-1)[column]) rows.push(titles.map(() => ""));
    rows.at(-1)[column] = value;
  }
  return [titles, ...rows];
}

/** "Harbor Rentals:" above some lines, or "Client: Harbor Rentals". Undefined for a line that is no heading. */
function headingOf(line) {
  const [, label, value] = /^([^:]{1,60}):\s*(.*)$/.exec(line) ?? [];
  if (!label) return undefined;
  if (value) return roleOfTitle(label) === "client" ? value.trim() : undefined;
  return listWord.test(foldText(label)) || label.split(/\s+/).length > 6 || /[,!?]/.test(label) ? null : label.trim();
}

function writtenRow(line, client) {
  const hasUnreadPrice = amountInText.test(line);
  let rest = line.replace(amountInText, " ");
  const email = emailPattern.exec(rest)?.[0] ?? "";
  rest = rest.replace(email, " ");
  const phone = [...rest.matchAll(phoneInText)].map(([found]) => found.trim()).find(isPhone) ?? "";
  rest = rest.replace(phone, " ");
  const texts = [];
  let address = "";
  let isAddressFirst = false;
  for (const part of rest.split(/\s+[-–—|]\s+|\s*[|;\t]\s*|:\s+|\s{3,}/)) {
    const pieces = part.split(",").map(oneLine).filter((piece) => /[\p{L}\d]/u.test(piece));
    const strengths = pieces.map(addressStrength);
    const start = address ? -1 : strengths.indexOf(Math.max(1, ...strengths));
    texts.push(...(start < 0 ? pieces : pieces.slice(0, start)));
    if (start >= 0) {
      isAddressFirst = !texts.length;
      address = pieces.slice(start).join(", ");
    }
  }
  const words = texts.filter((text) => /\p{L}/u.test(text));
  // "8 Cedar Ave - Ana Costa" is an address and whose it is.
  if (isAddressFirst && words.length === 1 && !client) words.unshift("");
  const [name = "", writtenClient = ""] = words;
  return { name, address, client: writtenClient || client, phone, email, clientPrice: "", cleanerPrice: "", hasUnreadPrice, code: "", notes: "" };
}

function readLines(lines) {
  const ignoredLines = [];
  const rows = [];
  let client = "";
  for (const original of lines) {
    const line = original.replace(bullet, "").trim();
    const heading = headingOf(line);
    if (heading === undefined) {
      if (rows.length === 0 && isTitle(line)) continue;
      const isCourtesy = courtesy.test(foldText(line).replace(/[^a-z ]/g, "").trim());
      if (/\p{L}/u.test(line) && !isCourtesy) rows.push({ ...writtenRow(line, client), source: line });
      else ignoredLines.push(original.trim());
    } else if (heading === null) ignoredLines.push(original.trim());
    else client = heading;
  }
  return { rows, ignoredLines };
}

/** A key by content, so what the manager corrected stays on its row when the text grows. */
function withKeys(rows) {
  const times = new Map();
  return rows.map((row) => {
    const content = foldText(row.source);
    const time = (times.get(content) ?? 0) + 1;
    times.set(content, time);
    return { ...row, key: `${content}#${time}` };
  });
}

/**
 * Reads a pasted list of properties: a table with or without titles, a file exported by another app, or written lines.
 * `chosen` holds what the manager said a column is, by its position.
 */
export function readPropertyList(text, { chosen = {} } = {}) {
  const isLong = text.length > maximumText;
  const content = text.slice(0, maximumText).replace(/\r\n?/g, "\n");
  const lines = content.split("\n").filter((line) => line.trim());
  if (!lines.length) return { columns: [], rows: [], ignoredLines: [], isCut: false };

  const delimiter = delimiterOf(lines);
  const table = delimiter === "|"
    ? splitTable(lines.map((line) => line.trim().replace(/^\||\|$/g, "")).filter((line) => /[^\s|:-]/.test(line)).join("\n"), delimiter)
    : delimiter ? splitTable(content, delimiter) : tableOfLabels(lines);
  let columns = [];
  let read;
  if (table) {
    const sourceOf = (row) => row.map(oneLine).filter(Boolean).join(" · ");
    // The name of the list can be above the titles.
    const start = table.slice(0, 5).findIndex(isTitleRow);
    const titles = table[start] ?? null;
    const body = table.slice(start + 1).filter((row) => !titles || row.some((cell, index) => cell !== (titles[index] ?? "")));
    columns = readColumns(titles, body, chosen);
    read = { rows: body.map((row) => ({ ...tableRow(row, columns), source: sourceOf(row) })), ignoredLines: table.slice(0, Math.max(start, 0)).map(sourceOf) };
  } else read = readLines(lines);

  const rows = withKeys(read.rows.map((row) => ({ ...row, name: (row.name || streetOf(row.address) || row.client).slice(0, 120) })).filter(({ name }) => name));
  return { columns, rows: rows.slice(0, maximumPastedProperties), ignoredLines: read.ignoredLines, isCut: isLong || rows.length > maximumPastedProperties };
}
