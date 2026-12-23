import { blankAll, scan } from "./scheduleTextScan.js";

const half = "am|pm|a\\.\\s?m\\.?|p\\.\\s?m\\.?";
const clock = "(\\d{1,2})(?:[:h](\\d{2}))?";
const hourUnit = "h|hs|hrs|horas?";
const durations = [
  /\b(?:por|for|durante|about|cerca\s+de)\s+\d+(?:[.,]\d+)?\s*(?:h|hs|hrs|hours?|horas?)\b/g,
  /\b\d+(?:[.,]\d+)?\s*(?:h|hs|hrs|hours?|horas?)\s+(?:de|of)\s+(?:limpeza|limpieza|cleaning|faxina|trabalho|trabajo|work|servico|servicio)\b/g,
  /\b\d+(?:[.,]\d+)?\s*hours?\b/g,
];
const streetAddress = /^\s+(?:[a-z.]+\s+){1,3}(?:st|street|ave|avenue|blvd|dr|drive|rd|road|ln|lane|ct|court|way|pl|place)\b/;
const pad = (value) => String(value).padStart(2, "0");

/** Nobody books a cleaning at 3 in the morning: a bare 1 to 6 means the afternoon. */
function clockTime(hourText, minuteText, unit) {
  let hour = Number(hourText);
  const minutes = Number(minuteText || 0);
  const isPm = /^p/.test(unit || "");
  const isAm = /^a/.test(unit || "");
  if (minutes > 59 || hour > 23 || ((isPm || isAm) && (hour < 1 || hour > 12))) return null;
  if (isPm) hour = (hour % 12) + 12;
  else if (isAm) hour %= 12;
  else if (hour >= 1 && hour <= 6 && hourText.length === 1) hour += 12;
  return `${pad(hour)}:${pad(minutes)}`;
}

/** Finds the start times of one line, in reading order. Of a window, only the first hour counts. */
export function findTimes(folded) {
  const entries = [];
  const keep = (index, end, time) => { if (!time) return null; entries.push({ index, end, time }); return { index, end }; };
  const whole = (match) => ({ index: match.index + match[1].length, end: match.index + match[0].length });
  let rest = blankAll(folded, durations);

  // The next guest's arrival is not when the cleaning starts. A wider gap is a date already read: "in Dec 24, out Dec 26 at 10am".
  rest = scan(rest, new RegExp(`(^|[^a-z])(?:check\\s*-?\\s*in|entrada|entran?|chegada|chegam?|arrival|arrives?|llegada|llegan?|in|(?:next|new|proxim[ao]s?|nov[ao]s?|siguientes?)\\s+(?:guests?|hospedes?|huesped(?:es)?)(?:\\s+(?:arrives?|check\\s*-?\\s*in|entram?|chegam?|llegan?|entran?))?)\\s{0,2}(?:as|at|a\\s+las)?\\s{0,2}[:=@-]?\\s{0,2}${clock}\\s*(?:${half}|${hourUnit})?(?![a-z\\d/])`, "g"),
    (match, current) => (/\bmove[\s-]*$/.test(current.slice(0, match.index + 1)) ? null : whole(match)));

  rest = scan(rest, new RegExp(`(^|[^\\d:/.])${clock}\\s*(${half}|a|p|${hourUnit})?\\s*(-|to|a|as|ate|until|till|hasta|and|e|y)\\s*(?:as\\s+|a\\s+las\\s+|las\\s+)?${clock}\\s*(${half}|a|p|${hourUnit})?(?![a-z\\d/:])`, "g"), (match, current) => {
    const [, , hour, minute, unit, connector, endHour, endMinute, endUnit] = match;
    const introduced = /\b(?:between|entre|das|from|de|desde)\s*$/.test(current.slice(0, match.index + match[1].length));
    const isList = /^(?:and|e|y)$/.test(connector);
    if (isList ? !introduced : !(introduced || unit || endUnit || (minute && endMinute))) return null;
    const { index, end } = whole(match);
    const sameHalf = /^p/.test(endUnit || "") && Number(hour) % 12 < Number(endHour) % 12;
    return keep(index, end, clockTime(hour, minute, /^[ap]/.test(unit || "") ? unit : sameHalf ? "pm" : /^[ap]/.test(endUnit || "") ? "am" : ""));
  });

  rest = scan(rest, new RegExp(`(^|[^\\d:/.])${clock}\\s*(?:h\\s*)?(da\\s+manha|de\\s+la\\s+manana|in\\s+the\\s+morning|da\\s+tarde|de\\s+la\\s+tarde|in\\s+the\\s+afternoon|da\\s+noite|de\\s+la\\s+noche)\\b`, "g"),
    (match) => { const { index, end } = whole(match); return keep(index, end, clockTime(match[2], match[3], /manha|manana|morning/.test(match[4]) ? "am" : "pm")); });
  rest = scan(rest, new RegExp(`(^|[^\\d:/.])(\\d{1,2})[:h.](\\d{2})(?::\\d{2})?\\s*(${half})(?![a-z])`, "g"),
    (match) => { const { index, end } = whole(match); return keep(index, end, clockTime(match[2], match[3], match[4])); });
  rest = scan(rest, new RegExp(`(^|[^\\d:/.])(\\d{1,2})\\s*(${half})(?![a-z])`, "g"),
    (match) => { const { index, end } = whole(match); return keep(index, end, clockTime(match[2], "", match[3])); });
  rest = scan(rest, /(^|[^\d:/.])(\d{1,2})[:h](\d{2})(?::\d{2})?(?![\d:])/g,
    (match) => { const { index, end } = whole(match); return keep(index, end, clockTime(match[2], match[3], "")); });
  // "as 11:00 - 3 pessoas": the hour was already read, so the dash after the gap starts something else.
  rest = scan(rest, new RegExp(`(^|[^a-z])(?:a\\s+partir\\s+das|as|at|a\\s+las|a\\s+la|@|from|das|start(?:ing)?(?:\\s+at)?|check\\s*-?\\s*out|out|saida|salida)(?:\\s*|\\s{0,2}[:=-]\\s{0,2})(\\d{1,2})(?:[.](\\d{2}))?(?:\\s*(?:${hourUnit}))?(?![a-z\\d:/]|\\.\\d)`, "g"), (match, current) => {
    const { index, end } = whole(match);
    return streetAddress.test(current.slice(end)) ? null : keep(index, end, clockTime(match[2], match[3], ""));
  });
  // "2h" is the afternoon; "2 horas" and "2hrs" are how long it takes.
  rest = scan(rest, new RegExp(`(^|[^\\d:/.,])(\\d{1,2})\\s*(${hourUnit})(?![a-z\\d])`, "g"), (match) => {
    const { index, end } = whole(match);
    const hour = Number(match[2]);
    return hour <= 20 && (hour >= 7 || (hour >= 1 && match[3] === "h")) ? keep(index, end, clockTime(match[2], "", "")) : null;
  });
  scan(rest, /(^|[^a-z])(?:noon|midday|meio\s*-?\s*dia|mediodia)(?![a-z])/g,
    (match) => { const { index, end } = whole(match); return keep(index, end, "12:00"); });

  return entries.sort((first, second) => first.index - second.index);
}
