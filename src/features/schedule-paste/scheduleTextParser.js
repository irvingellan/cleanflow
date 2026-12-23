import { numericDateOrder } from "./scheduleDates.js";
import { createHouseMatcher } from "./houseMatcher.js";
import { foldLine, readLine, strongWordsOf, withoutChatHeading, withoutPrivateDetails } from "./scheduleLine.js";
import { readTableRow, tableColumns } from "./scheduleTable.js";
import { blank } from "./scheduleTextScan.js";

const maximumServices = 60;
const maximumTextLength = 20_000;
const longestName = 5;

const noDate = { date: null, notes: [] };
const unknownHouse = (text) => ({ propertyId: null, options: [], isGuess: false, text });
const isShortName = (words) => words.length > 0 && words.length <= longestName;

/** "28/12: Beach House, Bella Vista, Loft 2": a name nobody registered, between or beside known houses. */
function unknownNames({ houses, dates, rest, unknownIn }) {
  const from = dates[0].end;
  const last = Math.max(...houses.map(({ end }) => end));
  const names = [];
  let start = from;
  for (const { index, 0: separator } of [...rest.slice(from).matchAll(/[,;|&+]|\s(?:e|and|y)\s/g)].map((match) => ({ 0: match[0], index: match.index + from })).concat({ index: rest.length, 0: "" })) {
    const { words, text, isNamed, isBrief } = unknownIn(start, index);
    const holdsHouse = houses.some((house) => house.index >= start - 1 && house.end <= index + 1);
    if (!holdsHouse && isShortName(words) && (index < last ? isBrief : isNamed)) names.push({ ...unknownHouse(text), index: start, end: index });
    start = index + separator.length;
  }
  return names;
}

/** "Loft 1 28/12, 31/12, Casa Verde 29/12": whichever comes first in the line leads the ones after it. */
function pairHousesAndDates(line) {
  const housesLead = line.houses[0].index < line.dates[0].index;
  const houses = housesLead || line.isRowOfCells ? line.houses : [...line.houses, ...unknownNames(line)];
  const known = [...houses.map((value) => ({ kind: "house", value })), ...line.dates.map((value) => ({ kind: "date", value }))]
    .sort((first, second) => first.value.index - second.value.index);
  const parts = [];
  for (const part of known) {
    const previous = parts.at(-1);
    if (housesLead && previous?.kind === "date" && part.kind === "date" && !part.value.notes.includes("arrival")) {
      const { words, text } = line.unknownIn(previous.value.end, part.value.index);
      if (isShortName(words)) parts.push({ kind: "house", value: { ...unknownHouse(text), index: previous.value.end, end: part.value.index } });
    }
    parts.push(part);
  }
  const groups = [];
  for (const part of parts) {
    const current = groups.at(-1);
    if (part.kind !== parts[0].kind) current.others.push(part.value);
    else if (!current || current.others.length) groups.push({ leads: [part.value], others: [] });
    else current.leads.push(part.value);
  }
  return groups.flatMap(({ leads, others }, order) => {
    const partners = others.length ? others : groups[order - 1]?.others ?? [];
    return leads.flatMap((lead) => partners.map((partner) => ({
      house: housesLead ? lead : partner,
      date: housesLead ? partner : lead,
      // A time written right after this point belongs to this service.
      anchor: (leads.length > 1 && partners.length === 1 ? lead : partner).index,
    })));
  });
}

/** One value counts for the whole line unless it is written between two services. */
function shareOut(values, anchors) {
  if (!values.length) return anchors.map(() => null);
  if (values.length === anchors.length) return values.map(({ value }) => value);
  const [first, last] = [Math.min(...anchors), Math.max(...anchors)];
  if (values.length === 1 && (values[0].index < first || values[0].index > last)) return anchors.map(() => values[0].value);
  return anchors.map((anchor) => {
    const next = Math.min(...anchors.filter((other) => other > anchor), Infinity);
    return values.find(({ index }) => index > anchor && index < next)?.value ?? null;
  });
}

const requests = new Set(["cancels", "moves", "corrects", "unsure"]);

/** A subject, an address line and the details can all name the same cleaning: the line that says more stays. */
function withoutEchoes(services) {
  return services.filter((service) => {
    if (service.time) return true;
    const names = (other) => (service.propertyId ? service.propertyId === other.propertyId : service.propertyOptions.includes(other.propertyId));
    const main = services.find((other) => other !== service && names(other) && (service.date ? other.time && other.date === service.date : other.date));
    if (!main) return true;
    main.serviceType ??= service.serviceType;
    main.cleanerCount ??= service.cleanerCount;
    main.guestName ||= service.guestName;
    main.notes = [...new Set([...main.notes, ...service.notes.filter((note) => requests.has(note))])];
    return false;
  });
}

/**
 * Reads a pasted message, list or table and returns the services it describes. Pure and local:
 * nothing is stored or sent. Whatever is uncertain stays open for the manager to answer.
 */
export function parseScheduleText(text, { today, properties, dateOrder = null }) {
  const matcher = createHouseMatcher(properties);
  const rawLines = String(text ?? "").slice(0, maximumTextLength).split(/\r?\n/);
  const foldedLines = rawLines.map((line) => {
    const { folded, base } = withoutChatHeading(foldLine(line), matcher, today);
    const clean = withoutPrivateDetails(folded);
    return { base, clean: matcher.findExact(clean).reduce((current, { index, end }) => blank(current, index, end), clean) };
  });
  const order = dateOrder ?? numericDateOrder(foldedLines.map(({ clean }) => clean).join("\n"), { today });
  let base = today;
  let columns = null;
  const lines = rawLines.map((raw, position) => {
    if (!raw.trim()) return { isBlank: true };
    base = foldedLines[position].base ?? base;
    const header = tableColumns(raw);
    if (header) { columns = header; return { isHeader: true }; }
    if (columns && !raw.includes(columns.delimiter)) columns = null;
    if (/^[\s|:-]+$/.test(raw)) return { isHeader: true };
    const context = { matcher, today, order, base };
    if (!columns) {
      const line = readLine(raw, context);
      base = line.weekBase ?? base;
      return { position, ...line };
    }
    return { position, source: raw.trim().replace(/\s*(?:\t|\|)\s*/g, " · ").replace(/^ · | · $/g, ""), ...readTableRow(raw, columns, context) };
  });

  const services = [];
  const used = new Set();
  const openHeadings = [];
  let mode = null;
  let houseHeading = null;
  let dateHeading = null;
  const dateHeadings = [];
  let headingIntents = [];
  let recent = [];

  function add(line, pairs, heading = null) {
    const anchors = pairs.map((pair) => pair.anchor);
    const [times, types, counts] = [line.times, line.types, line.counts].map((values) => shareOut(values, anchors));
    const notesOf = ({ house, date }) => {
      const notes = [...new Set([...date.notes, ...line.intents ?? [], ...headingIntents])];
      const isExplained = notes.some((note) => note === "dateGuess" || requests.has(note));
      // A named departure or cleaning day is enough; otherwise both the house and the day have to be clear.
      const isClear = date.isAsked || (house.isClear !== false && date.isClear !== false);
      return isClear || isExplained ? notes : [...notes, "unsure"];
    };
    recent = pairs.map(({ house, date }, place) => ({
      line: line.position, place, source: line.source, heading: heading?.source ?? "",
      propertyId: house.propertyId, propertyOptions: house.options, isHouseGuess: Boolean(house.isGuess), houseText: house.text ?? "",
      date: date.date ?? null, dateOptions: date.options ?? null, dateChoices: date.choices ?? [], stayFrom: date.stayFrom ?? null,
      notes: notesOf({ house, date }),
      time: times[place] ?? heading?.times[0]?.value ?? null,
      serviceType: types[place] ?? heading?.types[0]?.value ?? null,
      cleanerCount: counts[place] ?? heading?.counts[0]?.value ?? null,
      guestName: pairs.length === 1 ? line.guestName : "",
    }));
    services.push(...recent);
    used.add(line.position);
  }

  function openHouse(line, houses = line.houses, isUnknown = false) {
    mode = "house";
    houseHeading = { ...line, houses, wasUsed: false, isUnknown };
    openHeadings.push(houseHeading);
    used.add(line.position);
  }

  lines.forEach((line, position) => {
    if (line.isHeader) return;
    if (line.isBlank) { recent = []; headingIntents = []; return; }
    if (line.weekBase || line.isEnd) { recent = []; used.add(position); return; }
    const { houses, dates, strongWords } = line;
    if (line.isRow) {
      if (houses.length || dates.length) add(line, [{ house: houses[0] ?? unknownHouse(line.houseText), date: dates.at(-1) ?? noDate, anchor: 0 }]);
      return;
    }
    const hasDetails = Boolean(line.times.length || line.types.length || line.counts.length || line.guestName);
    const after = lines.slice(position + 1).filter((next) => !next.isBlank && !next.isHeader);
    const isHouseOnly = (next) => Boolean(next?.houses?.length && !next.dates.length);
    const isDateOnly = (next) => Boolean(next?.dates?.length && !next.houses.length);
    const startsWithDay = (next) => isDateOnly(next) && !strongWordsOf(next.rest.slice(0, next.dates[0].index)).length;

    if (houses.length && dates.length) {
      const pairs = pairHousesAndDates(line);
      add(line, pairs);
      houseHeading = { ...line, houses: [pairs.at(-1).house], times: [], types: [], counts: [], source: "", wasUsed: true, isFromLine: true };
      if (mode === "house") mode = null;
      return;
    }
    if (dates.length) {
      const startsList = mode !== "house" && isHouseOnly(after[0]);
      const before = line.unknownIn(0, dates[0].index);
      // "Bella Vista 29/12" names another house; "29/12 John" after a heading does not.
      const looksLikeName = isShortName(strongWords) && (line.isBrief || line.isNamed) && !(houseHeading && !houseHeading.isFromLine && line.isStay);
      const isAnotherHouse = looksLikeName && (houseHeading?.isFromLine || isShortName(before.words) || !houseHeading);
      const isMention = strongWords.length > 0 && !looksLikeName && !hasDetails && !line.isAboutCleaning && !line.isStay && houseHeading?.isFromLine;
      if (houseHeading && mode !== "date" && !startsList && !isAnotherHouse && !isMention) {
        houseHeading.wasUsed = true;
        const heading = houseHeading;
        const isGuess = strongWords.length > 0 && !line.isStay && (heading.isFromLine || /\p{Lu}[\p{L}']+\s+\p{Lu}/u.test(line.houseText));
        add(line, heading.houses.flatMap((house) => dates.map((date) => ({ house: { ...house, isGuess: house.isGuess || isGuess }, date, anchor: date.index }))), heading);
      } else if (!isHouseOnly(after[0]) && (isShortName(strongWords) ? line.isBrief || line.isNamed || line.isAboutCleaning : hasDetails && (line.isNamed || line.isAboutCleaning))) {
        const house = unknownHouse(line.houseText);
        add(line, dates.map((date) => ({ house, date, anchor: date.index })));
        houseHeading = { ...line, houses: [house], times: [], types: [], counts: [], source: "", wasUsed: true, isFromLine: true };
      } else {
        mode = "date";
        // "I am back on 30/12" is a sentence, not the heading of a list.
        dateHeading = strongWords.length > 2 && !line.endsWithColon ? { ...line, dates: dates.map((date) => ({ ...date, notes: [...date.notes, "dateGuess"] })) } : line;
        dateHeadings.push(dateHeading);
        recent = [];
        used.add(line.position);
      }
      return;
    }
    if (houses.length) {
      if (mode === "date" && dateHeading) {
        add(line, houses.flatMap((house) => dateHeading.dates.map((date) => ({ house, date, anchor: house.index }))), dateHeading);
      } else openHouse(line);
      return;
    }

    if (line.intents.length) {
      // "Payment received" below a booking says nothing about its cleaning; above a list it does.
      const aboutRecent = line.intents.filter((intent) => intent !== "unsure");
      for (const service of recent) service.notes = [...new Set([...service.notes.filter((note) => note !== "unsure" || !aboutRecent.length), ...aboutRecent])];
      if (line.endsWithColon || (!aboutRecent.length && (position === 0 || lines[position - 1].isBlank))) headingIntents = line.intents;
      if (line.intents.includes("corrects")) {
        headingIntents = ["corrects"];
        if (recent.length === 1 && line.times.length) recent[0].time = line.times[0].value;
      }
      if (recent.length) used.add(line.position);
      return;
    }
    const isPlain = !strongWords.length || (line.hasDeparture && recent.length > 0);
    if (hasDetails && (isPlain || line.isDetail)) {
      for (const service of recent) {
        if (isPlain) service.time ??= line.times[0]?.value ?? null;
        service.serviceType ??= line.types[0]?.value ?? null;
        service.cleanerCount ??= line.counts[0]?.value ?? null;
        if (recent.length === 1) service.guestName ||= line.guestName;
      }
      const waiting = !recent.length && houseHeading && !houseHeading.wasUsed;
      if (waiting) for (const detail of isPlain ? ["times", "types", "counts"] : ["types", "counts"]) if (!houseHeading[detail].length) houseHeading[detail] = line[detail];
      if (recent.length || waiting) used.add(line.position);
      return;
    }
    if (line.isGreeting || line.isDetail || !isShortName(strongWords) || !(line.isBrief || line.isNamed)) return;
    const isInDayList = mode === "date" && dateHeading && (hasDetails || recent.length > 0 || isHouseOnly(after[0]));
    if (isInDayList) {
      const house = unknownHouse(line.houseText);
      add(line, dateHeading.dates.map((date) => ({ house, date, anchor: date.index })), dateHeading);
    } else if (startsWithDay(lines[position + 1]) && (line.isNamed || line.endsWithColon || !strongWordsOf(lines[position + 1].rest).length) && !isHouseOnly(lines[position + 2])) {
      openHouse(line, [unknownHouse(line.houseText)], true);
    }
  });

  // A house nobody dated is a service without its day, unless the text only mentions it.
  for (const heading of openHeadings.filter(({ wasUsed }) => !wasUsed)) {
    if (heading.isUnknown || (heading.strongWords.length > 2 && !heading.times.length) || heading.houses.every(({ isGuess }) => isGuess)) { used.delete(heading.position); continue; }
    add(heading, heading.houses.map((house) => ({ house, date: noDate, anchor: house.index })));
  }

  // Days with no house under them: a client who writes only the dates. The house is asked once for all.
  const isCovered = ({ position, dates }) => services.some(({ line, date }) => line > position && date && dates.some((day) => day.date === date));
  const lonely = dateHeadings.filter((line) => !services.some(({ heading }) => heading === line.source) && !line.strongWords.length && !isCovered(line));
  for (const line of lonely) add(line, line.dates.map((date) => ({ house: unknownHouse(""), date, anchor: date.index })));
  for (const heading of dateHeadings) if (!isCovered(heading) && !services.some(({ heading: title, line }) => title === heading.source || line === heading.position)) used.delete(heading.position);

  // When a house's arrivals and departures are both listed, the cleaning is on the departure.
  const houseOf = ({ propertyId, propertyOptions, houseText }) => propertyId ?? (propertyOptions.join("|") || houseText);
  const departures = new Set(services.filter(({ notes }) => !notes.includes("arrival")).map(houseOf));
  const cleanings = withoutEchoes(services.filter((service) => !service.notes.includes("arrival") || !departures.has(houseOf(service))))
    .sort((first, second) => first.line - second.line || first.place - second.place);
  // The key follows the words, so an answer survives when lines are added above.
  const seen = new Map();
  for (const service of cleanings) {
    const words = `${service.heading}|${service.source}|${service.place}`;
    seen.set(words, (seen.get(words) ?? 0) + 1);
    service.key = `${words}|${seen.get(words)}`;
  }

  const open = lines.flatMap((line) => (line.dates ?? []).map((date) => ({ line, date }))).find(({ date }) => date.options);
  return {
    services: cleanings.slice(0, maximumServices),
    isCut: cleanings.length > maximumServices || String(text ?? "").length > maximumTextLength,
    ignoredLines: lines.filter((line) => line.source && !used.has(line.position)).map(({ source }) => source),
    dateQuestion: open ? {
      text: open.date.text ?? open.line.source.slice(open.date.index, open.date.end).match(/\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?/)?.[0] ?? "",
      ...open.date.options,
    } : null,
  };
}

/**
 * Reads a text she wrote on one or more `days`. A message added on another day has its own "tomorrow",
 * so a service whose day depends on when it was written has more than one, and the manager says which.
 */
export function readScheduleText(text, { days, ...options }) {
  const [first, ...others] = days.map((today) => parseScheduleText(text, { ...options, today }));
  if (!others.length) return first ?? parseScheduleText("", options);
  return {
    ...first,
    services: first.services.map((service) => {
      const readings = [service, ...others.flatMap(({ services }) => services.filter(({ key }) => key === service.key))];
      const dateChoices = [...new Set(readings.flatMap((reading) => [reading.date, ...reading.dateChoices]).filter(Boolean))].sort();
      if (readings.every(({ date }) => date === service.date)) return service.date ? service : { ...service, dateChoices };
      return { ...service, date: null, dateOptions: null, stayFrom: null, dateChoices };
    }),
  };
}
