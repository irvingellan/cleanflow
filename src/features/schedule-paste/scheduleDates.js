import { blankAll, scan } from "./scheduleTextScan.js";

const months = [
  "january janeiro enero jan ene", "february fevereiro febrero feb fev", "march marco marzo mar", "april abril apr abr",
  "may maio mayo mai", "june junho junio jun", "july julho julio jul", "august agosto aug ago",
  "september setembro septiembre setiembre sept sep set", "october outubro octubre oct out", "november novembro noviembre nov",
  "december dezembro diciembre dec dez dic",
].flatMap((names, index) => names.split(" ").map((name) => [name, index + 1]));
const monthNumbers = new Map(months);
const longestFirst = (names) => [...names].sort((first, second) => second.length - first.length).join("|");
const monthNames = longestFirst(monthNumbers.keys());
// "out 11" is a departure time and "set 2" a verb. Portuguese writes the day before these months.
const leadingMonthNames = longestFirst([...monthNumbers.keys()].filter((name) => !["out", "set", "ago"].includes(name)));

const weekdayNames = [
  ["sunday domingo", "sun dom"], ["monday segunda lunes", "mon seg lun"], ["tuesday terca martes", "tue tues ter mar"],
  ["wednesday quarta miercoles", "wed weds qua mie"], ["thursday quinta jueves", "thu thur thurs qui jue"],
  ["friday sexta viernes", "fri sex vie"], ["saturday sabado", "sat sab"],
];
const weekdayNumbers = new Map(weekdayNames.flatMap((forms, day) => forms.flatMap((names) => names.split(" ").map((name) => [name, day]))));
const fullWeekdays = longestFirst(weekdayNames.flatMap(([names]) => names.split(" ")));
const shortWeekdays = longestFirst(weekdayNames.flatMap(([, names]) => names.split(" ")));

const ordinal = "(?:st|nd|rd|th|[ºª°])";
const countedThing = "\\s*(?:x\\b|h\\b|hs\\b|hrs\\b|horas?\\b|hours?\\b|am\\b|pm\\b|a\\.m|p\\.m|bed|bath|br\\b|ba\\b|quarto|banheiro|bano|cleaner|faxineira|limp|guest|hosped|huesped|night|noite|noche|people|pessoa|persona|casa|house|service|servic)";
const joins = "(?:,|&|\\+|\\be\\b|\\band\\b|\\by\\b)";
const until = "(?:[-=]*>|--?|\\ba\\b|\\bate\\b|\\bto\\b|\\bal\\b|\\bhasta\\b|\\buntil\\b|\\bthru\\b|\\bthrough\\b)";
const linking = "(?:\\s*[:=-]?\\s*\\b(?:date|day|dia|on|no|na|em|el|en|so|somente|only|is|sera|para|for|the|prevista?)\\b)*\\s*[:=-]?\\s*$";
const arrival = new RegExp(`\\b(?:check\\s*-?\\s*in|chegada|arrival|arrives?|arriving|entrada|entram?|chegam?|llegada|llegan?|in)\\b${linking}`);
const departure = new RegExp(`\\b(?:check\\s*-?\\s*out|saida|sai|saem|departure|departs?|leaving|leaves?|salida|salen?|out)\\b${linking}`);
const maximumStayDays = 90;

const pad = (value) => String(value).padStart(2, "0");
const utc = (iso) => Date.parse(`${iso}T00:00:00Z`);
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / 86_400_000);
export const addDays = (iso, days) => new Date(utc(iso) + days * 86_400_000).toISOString().slice(0, 10);
export const weekdayOf = (iso) => new Date(utc(iso)).getUTCDay();

function isoDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${year}-${pad(month)}-${pad(day)}`;
  return Number.isNaN(utc(iso)) || new Date(utc(iso)).toISOString().slice(0, 10) !== iso ? null : iso;
}

/** Without a written year, the closest date wins; a day just gone by stays in the past so it can be flagged. */
function closestDate(month, day, today) {
  const year = Number(today.slice(0, 4));
  const distance = (iso) => { const days = daysBetween(today, iso); return days < 0 ? days * -3 : days; };
  return [year - 1, year, year + 1].map((candidate) => isoDate(candidate, month, day)).filter(Boolean)
    .sort((first, second) => distance(first) - distance(second))[0] ?? null;
}

const datedOn = (written, month, day, today) => (written
  ? isoDate(written.length === 2 ? 2000 + Number(written) : Number(written), month, day)
  : closestDate(month, day, today));

function nextDayOfMonth(day, from) {
  for (let offset = 0; offset < 62; offset += 1) {
    const iso = addDays(from, offset);
    if (Number(iso.slice(8)) === day) return iso;
  }
  return null;
}

const nextWeekday = (weekday, from) => addDays(from, (weekday - weekdayOf(from) + 7) % 7);

/** "28, 30 e 31": more days sharing the month that was written once. */
function followingDays(text, start, last) {
  const found = [];
  let end = start;
  let previous = last;
  for (;;) {
    const next = text.slice(end).match(new RegExp(`^\\s*${joins}\\s*(?:${joins}\\s*)?(\\d{1,2})${ordinal}?(?!\\d|:\\d|/|${countedThing})`));
    if (!next || Number(next[1]) <= previous || Number(next[1]) > 31) return { found, end };
    previous = Number(next[1]);
    found.push(previous);
    end += next[0].length;
  }
}

function precedingDays(text, index, first) {
  const found = [];
  let start = index;
  let next = first;
  for (;;) {
    const join = found.length ? joins : "(?:&|\\be\\b|\\band\\b|\\by\\b)";
    const previous = text.slice(0, start).match(new RegExp(`(?:^|[^\\d/:.])(\\d{1,2})${ordinal}?\\s*${join}\\s*$`));
    if (!previous || Number(previous[1]) >= next || Number(previous[1]) < 1) return { found, start };
    next = Number(previous[1]);
    found.unshift(next);
    start = previous.index + previous[0].search(/\d/);
  }
}

function writtenDates(text, today, base) {
  const entries = [];
  const add = (index, end, values) => { entries.push({ index, end, notes: [], ...values }); return { index, end }; };
  let rest = blankAll(text, [
    /\b24\s*\/\s*7\b/g, /\b\d\s*\/\s*\d\s*(?:bed|bath|br\b|ba\b|quarto|banheiro|bano)\w*/g,
  ]);

  rest = scan(rest, /\b(20\d\d)-(\d{1,2})-(\d{1,2})(?!\d)/g, (match) => {
    const date = isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
    return date && add(match.index, match.index + match[0].length, { date });
  });

  const numeric = (match, first, second, year) => {
    const mdy = datedOn(year, first, second, today);
    const dmy = datedOn(year, second, first, today);
    const index = match.index + match[1].length;
    return (mdy || dmy) && add(index, match.index + match[0].length, { numbers: { mdy, dmy } });
  };
  rest = scan(rest, /(^|[^\d.-])(\d{1,2})([.-])(\d{1,2})\3(\d{4}|\d{2})(?!\d)/g,
    (match) => numeric(match, Number(match[2]), Number(match[4]), match[5]));
  rest = scan(rest, /(^|[^\d/.])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/g,
    (match) => numeric(match, Number(match[2]), Number(match[3]), match[4]));

  const dayThenMonth = new RegExp(
    `(^|[^\\d/:.])(\\d{1,2})(?:${ordinal}|o(?=\\s+de\\b))?(?:\\s+(?:of|de)\\s+|\\s+|[-./])?(${monthNames})\\b(?:\\.?,?\\s*(?:de\\s+|del\\s+|of\\s+)?(20\\d\\d))?`, "g");
  rest = scan(rest, dayThenMonth, (match, current) => {
    const month = monthNumbers.get(match[3]);
    const day = Number(match[2]);
    const date = datedOn(match[4], month, day, today);
    const index = match.index + match[1].length;
    // "Dec 27 out 11": the day already has its month, and "out" is the departure.
    if (!date || (/^(?:out|set|ago)$/.test(match[3]) && new RegExp(`\\b(?:${monthNames})\\.?\\s*$`).test(current.slice(0, index)))) return null;
    const end = match.index + match[0].length;
    const stay = current.slice(0, index).match(new RegExp(`(?:^|[^\\d/:.])(\\d{1,2})${ordinal}?\\s*${until}\\s*$`));
    const from = stay && Number(stay[1]) < day ? datedOn(match[4], month, Number(stay[1]), today) : null;
    if (from) return add(stay.index + stay[0].search(/\d/), end, { date, stayFrom: from });
    const { found, start } = precedingDays(current, index, day);
    found.forEach((extra, order) => add(start + order, start + order + 1, { date: datedOn(match[4], month, extra, today) }));
    add(index, end, { date });
    return { index: start, end };
  });

  const monthThenDay = new RegExp(
    `\\b(${leadingMonthNames})\\.?\\s+(?:the\\s+)?(\\d{1,2})${ordinal}?(?!\\d|:\\d|/|\\s*(?:am|pm|h|hs|hrs)\\b)(?:,?\\s*(20\\d\\d))?`, "g");
  rest = scan(rest, monthThenDay, (match, current) => {
    // "Casa do Mar 5" is a house by the sea.
    if (match[1] === "mar" && /\b(?:do|da|del|al|el|no|ao)\s+$/.test(current.slice(0, match.index))) return null;
    const month = monthNumbers.get(match[1]);
    const day = Number(match[2]);
    const date = datedOn(match[3], month, day, today);
    if (!date) return null;
    const end = match.index + match[0].length;
    const stay = current.slice(end).match(new RegExp(`^\\s*${until}\\s*(\\d{1,2})${ordinal}?(?!\\d|:\\d|/|${countedThing})(?:,?\\s*(20\\d\\d))?`));
    const to = stay && Number(stay[1]) > day ? datedOn(stay[2] ?? match[3], month, Number(stay[1]), today) : null;
    if (to) return add(match.index, end + stay[0].length, { date: to, stayFrom: date });
    add(match.index, end, { date });
    const more = followingDays(current, end, day);
    more.found.forEach((extra, order) => add(end + order, end + order + 1, { date: datedOn(match[3], month, extra, today) }));
    return { index: match.index, end: more.end };
  });

  const dayOnly = new RegExp(`\\b(?:(dias?|los|el)\\s+(\\d{1,2})${ordinal}?|(?:on\\s+the|the|on)\\s+(\\d{1,2})(?:st|nd|rd|th))(?!\\d|:\\d|/|${countedThing}|\\s+(?:st|street|ave|avenue|blvd)\\b)`, "g");
  rest = scan(rest, dayOnly, (match, current) => {
    if (/\bbom\s+$/.test(current.slice(0, match.index))) return null;
    const first = Number(match[2] ?? match[3]);
    let date = nextDayOfMonth(first, base);
    if (!date) return null;
    let end = match.index + match[0].length;
    add(match.index, end, { date });
    for (;;) {
      const next = current.slice(end).match(new RegExp(`^\\s*${joins}\\s*(\\d{1,2})${ordinal}?(?!\\d|:\\d|/|${countedThing})`));
      const following = next && nextDayOfMonth(Number(next[1]), addDays(date, 1));
      if (!following) break;
      date = following;
      add(end, end + next[0].length, { date });
      end += next[0].length;
    }
    return { index: match.index, end };
  });

  return { entries: entries.sort((first, second) => first.index - second.index), rest };
}

const touching = /^[\s,.(-]*(?:(?:dia|the|day|el)\s+)?$/;

/** A weekday beside a date confirms it; alone, it is a date of its own. */
function weekdayWords(text, rest, entries, base) {
  const words = [];
  const visit = (match, isFull) => {
    const index = match.index + match[1].length;
    const end = match.index + match[0].length;
    const before = rest.slice(0, index);
    const after = rest.slice(end);
    const next = entries.find((entry) => entry.index >= end && touching.test(text.slice(end, entry.index)));
    const previous = entries.findLast((entry) => entry.end <= index && touching.test(text.slice(entry.end, index)));
    const day = weekdayNumbers.get(match[2]);
    // "seg" and "Thu" only mean the weekday; "ter", "sex", "mar" and "sat" are also ordinary words.
    const isPlain = /^(?:seg|qua|qui|sab|mon|tues?|wed|thurs?|thur|fri|lun|mie|jue|vie)$/.test(match[2]);
    const alone = isFull || isPlain || /\b(?:na|no|on|this|para|p\/)\s*$/.test(before)
      ? !/^\s+(?:vez|opcao|casa|etapa|parte|via|quinzena|semana)\b/.test(after)
      : /^\s*(?:as|at|a las|@)?\s*\d{1,2}(?::\d{2}|\s*(?:h|hs|am|pm)\b|h\d)/.test(after)
        || (/(?:^|[,;|(\t>-])\s*$/.test(before) && /^\s*(?:$|[,;:|).\t-])/.test(after));
    words.push({ index, end, day, next, previous, alone, plural: Boolean(match[3]) });
    return { index, end };
  };
  const unread = scan(rest, new RegExp(`(^|[^a-z])(${fullWeekdays})(s)?(?:\\s*-?\\s*feiras?)?(?![a-z])`, "g"), (match) => visit(match, true));
  scan(unread, new RegExp(`(^|[^a-z])(${shortWeekdays})()(?![a-z])\\.?`, "g"), (match) => visit(match, false));

  for (const word of words.sort((first, second) => first.index - second.index)) {
    const fits = (entry) => entry && [entry.date, entry.numbers?.mdy, entry.numbers?.dmy].some((date) => date && weekdayOf(date) === word.day);
    const owner = [word.next, word.previous].find((entry) => entry && entry.weekday == null && fits(entry))
      ?? [word.next, word.previous].find((entry) => entry && entry.weekday == null);
    if (owner) {
      owner.weekday = word.day;
      owner.index = Math.min(owner.index, word.index);
      owner.end = Math.max(owner.end, word.end);
      continue;
    }
    // "Monday 28": the number is the day only when that day really is a Monday.
    const number = rest.slice(word.end).match(new RegExp(`^[\\s,.(-]*(\\d{1,2})${ordinal}?(?!\\d|:\\d|/|${countedThing})`));
    // "Friday 1-4" is a window of hours.
    const isWindow = number && Number(number[1]) <= 12 && /^\s*(?:-|to|a|as|ate|until|till|hasta)\s*\d{1,2}(?![\d/])/.test(rest.slice(word.end + number[0].length));
    const numbered = number && !isWindow && nextDayOfMonth(Number(number[1]), base);
    if (numbered && weekdayOf(numbered) === word.day) {
      entries.push({ index: word.index, end: word.end + number[0].length, date: numbered, weekday: word.day, notes: [] });
      continue;
    }
    if (!word.alone) continue;
    const before = text.slice(0, word.index).match(/\b(every|each|toda|todas\s+as|todo|todos\s+os|todos\s+los|cada)\s+$|\b(next|proxim[ao]|prox)\.?\s+$/);
    const after = text.slice(word.end).match(/^\s+(?:que\s+vem|que\s+viene|proxim[ao])\b/);
    const date = nextWeekday(word.day, base);
    const undecided = before?.[2] || after || date === base;
    entries.push({
      index: before ? before.index : word.index,
      end: after ? word.end + after[0].length : word.end,
      ...(undecided && !before?.[1] ? { date: null, choices: [date, addDays(date, 7)] } : { date }),
      notes: before?.[1] || word.plural ? ["repeats"] : [],
    });
  }
}

function relativeWords(text, entries, base) {
  let rest = scan(text, /\b(?:depois\s+de\s+amanha|(?:the\s+)?day\s+after\s+tomorrow|pasado\s+manana)\b/g, (match) => {
    entries.push({ index: match.index, end: match.index + match[0].length, date: addDays(base, 2), notes: [] });
    return { index: match.index, end: match.index + match[0].length };
  });
  rest = scan(rest, /\b(?:(hoje|hj|today|hoy)|amanha|amnh|amh|tomorrow|tmrw?|manana)\b/g, (match, current) => {
    if (match[0] === "manana" && /\bla\s+$/.test(current.slice(0, match.index))) return null;
    entries.push({ index: match.index, end: match.index + match[0].length, date: addDays(base, match[1] ? 0 : 1), notes: [] });
    return { index: match.index, end: match.index + match[0].length };
  });
  return rest;
}

/** Validity first, then the written weekday, then the order used in the rest of the text. */
function resolveNumbers({ numbers, weekday }, order) {
  const { mdy, dmy } = numbers;
  if (!mdy || !dmy || mdy === dmy) return { date: mdy || dmy, evidence: mdy === dmy ? null : mdy ? "mdy" : "dmy" };
  if (weekday != null && (weekdayOf(mdy) === weekday) !== (weekdayOf(dmy) === weekday)) {
    return weekdayOf(mdy) === weekday ? { date: mdy, evidence: "mdy" } : { date: dmy, evidence: "dmy" };
  }
  return order ? { date: numbers[order] } : { date: null, options: numbers };
}

function readEntries(folded, today, base) {
  const { entries, rest } = writtenDates(folded, today, base);
  const withoutRelative = relativeWords(rest, entries, base);
  weekdayWords(folded, withoutRelative, entries, base);
  return entries.sort((first, second) => first.index - second.index);
}

/** Month-first or day-first, when the unmistakable dates of the text agree. */
export function numericDateOrder(folded, { today, base = today }) {
  const votes = new Set(readEntries(folded, today, base).filter((entry) => entry.numbers)
    .map((entry) => resolveNumbers(entry, null).evidence).filter(Boolean));
  return votes.size === 1 ? [...votes][0] : null;
}

function joinStays(entries, folded) {
  const joined = [];
  for (const entry of entries) {
    const previous = joined.at(-1);
    const between = previous ? folded.slice(previous.end, entry.index) : folded.slice(0, entry.index);
    const isStay = previous?.date && entry.date && !previous.stayFrom && !entry.stayFrom
      && (new RegExp(`^\\s*${until}\\s*$`).test(between) || (previous.role === "arrival" && departure.test(between)))
      && daysBetween(previous.date, entry.date) > 0 && daysBetween(previous.date, entry.date) <= maximumStayDays;
    if (isStay) {
      joined[joined.length - 1] = { ...entry, index: previous.index, stayFrom: previous.date, role: "departure" };
      continue;
    }
    // "hoje 22/12" names the same day twice.
    if (previous?.date && previous.date === entry.date && touching.test(between)) {
      previous.end = entry.end;
      continue;
    }
    const role = departure.test(between) ? "departure" : arrival.test(between) ? "arrival" : null;
    joined.push({ ...entry, role });
  }
  return joined;
}

/**
 * Finds the dates of one line, in reading order.
 * `options` holds both readings of an unsettled 05/01; `choices` holds the possible days of "next Friday".
 */
export function findDates(folded, { today, base = today, order = null }) {
  const entries = readEntries(folded, today, base).map(({ numbers, weekday, ...entry }) => {
    const { date = entry.date ?? null, options } = numbers ? resolveNumbers({ numbers, weekday }, order) : {};
    const mismatch = date && weekday != null && weekdayOf(date) !== weekday;
    return { ...entry, date, ...(options ? { options } : {}), notes: [...entry.notes, ...(mismatch ? ["weekdayMismatch"] : [])] };
  });
  return joinStays(entries, folded).map(({ role, ...entry }) => ({
    ...entry,
    notes: [...entry.notes, ...(entry.stayFrom ? ["stay"] : role === "arrival" ? ["arrival"] : [])],
  }));
}
