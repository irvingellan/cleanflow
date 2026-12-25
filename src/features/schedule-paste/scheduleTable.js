import { findDates } from "./scheduleDates.js";
import { findTimes } from "./scheduleTimes.js";
import { blank, foldText } from "./scheduleTextScan.js";

const roles = [
  ["cleaningDate", /^(?:cleaning|service|limpeza|servico)\s+(?:date|day)$|^(?:data|dia|fecha)\s+(?:da|do|de|de\s+la|del)\s+(?:limpeza|servico|limpieza|servicio)$/],
  ["checkout", /^(?:check\s*-?\s*out|saida|salida|departure)(?:\s+(?:date|day))?$|^(?:data|dia|fecha|date|day)\s+(?:(?:d[aeo]|del|la|of)\s+)*(?:check\s*-?\s*out|saida|salida|departure)$/],
  ["time", /^(?:(?:arrival\s+|time\s+)?window|times?|horas?|hours?|horarios?|janela|ventana|slot|start(?:\s+time)?|inicio|(?:check\s*-?\s*out|saida|salida|departure|cleaning|service|limpeza|limpieza)\s+(?:times?|horas?|horarios?)|(?:times?|horas?|horarios?)\s+(?:(?:d[aeo]|del|la|of|for|the)\s+)*(?:check\s*-?\s*out|saida|salida|departure|cleaning|service|limpeza|limpieza|inicio))$/],
  ["date", /^(?:date|data|fecha|day|dia|when|quando|cuando|scheduled(?:\s+for)?|agendado(?:\s+para)?)$/],
  ["house", /^(?:property|properties|propriedade|propiedad|imovel|inmueble|house|casa|home|listing|anuncio|address|endereco|direccion|unit|name|nome|nombre|local|location|place|title|titulo)$/],
  ["type", /^(?:type|tipo|service(?:\s+type)?|servico|servicio|tipo\s+de\s+(?:servico|servicio|limpeza))$/],
  ["guest", /^(?:guest(?:\s+name)?|hospede|huesped|nome\s+do\s+hospede)$/],
  ["client", /^(?:client|cliente|owner|proprietari[oa]|dono|dona)$/],
];
const typeWords = [
  ["POST_CONSTRUCTION", /\bobra\b|construction|construcao/], ["MOVE_IN_OUT", /\bmove\b|mudanca|mudanza/], ["DEEP_CLEANING", /\bdeep\b|pesada|profunda/],
  ["AIRBNB_TOUCH_UP", /touch|retoque/], ["STANDARD", /standard|regular|padrao|estandar|turnover/],
];

const cellsOf = (line, delimiter) => (delimiter === "|" ? line.trim().replace(/^\||\|$/g, "") : line).split(delimiter).map((cell) => cell.trim());

/** Recognizes a row of column names, so "Created" or "Check-in" is never taken for the cleaning day. */
export function tableColumns(line) {
  const delimiter = ["\t", "|", ";"].find((candidate) => line.includes(candidate));
  if (!delimiter) return null;
  const names = cellsOf(line, delimiter).map((cell) => foldText(cell).replace(/[^a-z\s-]/g, " ").trim());
  const columns = names.map((name) => roles.find(([, pattern]) => pattern.test(name))?.[0] ?? null);
  const has = (...wanted) => columns.some((role) => wanted.includes(role));
  return has("house", "client") && has("date", "checkout", "cleaningDate") ? { delimiter, columns } : null;
}

export function readTableRow(line, { delimiter, columns }, { matcher, today, order }) {
  const cells = cellsOf(line, delimiter);
  const read = (role) => cells.filter((_, index) => columns[index] === role).filter(Boolean).join(", ");
  const dateRole = ["cleaningDate", "checkout", "date"].find((role) => columns.includes(role));
  let dateText = foldText(read(dateRole));
  const dates = findDates(dateText, { today, order });
  for (const { index, end } of dates) dateText = blank(dateText, index, end);
  const timeText = foldText(read("time"));
  // In a time column, "11" alone is an hour.
  const times = [...findTimes(/^\d{1,2}$/.test(timeText) ? `at ${timeText}` : timeText), ...findTimes(dateText)].slice(0, 1).map((entry) => ({ ...entry, value: entry.time }));
  const houseText = read("house").slice(0, 60);
  const houses = matcher.find(foldText(read("house")));
  const type = foldText(read("type"));
  const serviceType = typeWords.find(([, pattern]) => pattern.test(type))?.[0];
  const dateSource = read(dateRole).match(/\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?/)?.[0] ?? "";
  return {
    isRow: true, houses: (houses.length ? houses : matcher.find(foldText(read("client")))).map((house) => ({ ...house, text: houseText })), dates: dates.map((date) => ({ ...date, text: dateSource })), times,
    types: serviceType ? [{ index: 0, value: serviceType }] : [], counts: [], guestName: read("guest").slice(0, 120), strongWords: [], houseText,
  };
}
