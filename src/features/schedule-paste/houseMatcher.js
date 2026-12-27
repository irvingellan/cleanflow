import { blank, foldText } from "./scheduleTextScan.js";

const sameWord = new Map(Object.entries({
  street: "st", avenue: "ave", av: "ave", boulevard: "blvd", drive: "dr", road: "rd", lane: "ln", court: "ct", place: "pl",
  apartment: "apt", apartamento: "apt", apto: "apt", numero: "n",
}));
const genericWords = new Set((
  "casa casas house houses home the a o e de da do das dos of and y el la los las at in on na no em para com for with "
  + "st ave blvd dr rd ln ct pl way hwy apt unit suite n bed beds bedroom bedrooms bath baths bathroom br ba quarto quartos banheiro banheiros "
  + "limpeza limpezas cleaning clean limpieza faxina servico service servicio checkout check out saida"
).split(" "));
const separators = /[,;|\t()]|\s[-/]\s|&|\+|:|\b(?:e|and|y)\b/g;
const maximumOptions = 6;

const isNumber = (word) => /^\d+$/.test(word);
const isSignificant = (word) => (isNumber(word) ? word.length >= 3 : word.length >= 3 && !genericWords.has(word));

export function wordsOf(folded) {
  return [...folded.matchAll(/[a-z]+|\d+/g)].map((match) => ({
    word: sameWord.get(match[0]) ?? match[0], index: match.index, end: match.index + match[0].length,
  }));
}

/** Typing mistakes: a swapped, missing, extra or wrong letter each counts one. */
function mistakes(first, second) {
  const rows = Array.from({ length: first.length + 1 }, (_, row) => [row, ...Array(second.length).fill(0)]);
  for (let column = 1; column <= second.length; column += 1) rows[0][column] = column;
  for (let row = 1; row <= first.length; row += 1) {
    for (let column = 1; column <= second.length; column += 1) {
      const change = first[row - 1] === second[column - 1] ? 0 : 1;
      rows[row][column] = Math.min(rows[row - 1][column] + 1, rows[row][column - 1] + 1, rows[row - 1][column - 1] + change);
      if (row > 1 && column > 1 && first[row - 1] === second[column - 2] && first[row - 2] === second[column - 1]) {
        rows[row][column] = Math.min(rows[row][column], rows[row - 2][column - 2] + 1);
      }
    }
  }
  return rows[first.length][second.length];
}

function isAlmost(written, known) {
  const length = Math.max(written.length, known.length);
  if (isNumber(written) || isNumber(known) || length < 4 || written[0] !== known[0]) return false;
  // Four letters are too few for a guess, except the same ones in another order ("Lfot").
  if (length === 4) return [...written].sort().join("") === [...known].sort().join("") && mistakes(written, known) === 1;
  return Math.abs(written.length - known.length) <= 2 && mistakes(written, known) <= (length >= 8 ? 2 : 1);
}

function describeProperty(property) {
  const name = foldText(property.name);
  const street = foldText(property.address).split(",")[0];
  const phrases = [name, name.replace(/\([^)]*\)/g, " "), street, ...name.split(/[(),/|]|\s-\s/)]
    .map((phrase) => wordsOf(phrase).map(({ word }) => word))
    .filter((words, order) => words.some(isSignificant) || (order === 0 && words.length > 1));
  return { id: property.id, phrases, words: new Set([...wordsOf(name), ...wordsOf(street)].map(({ word }) => word)) };
}

/** Finds registered houses in free text by name, address, nickname in the name, or client. */
export function createHouseMatcher(properties) {
  const known = properties.map(describeProperty);
  const owners = new Map();
  for (const { id, words } of known) for (const word of words) owners.set(word, [...(owners.get(word) ?? []), id]);
  const clients = new Map();
  for (const property of properties) {
    const words = wordsOf(foldText(property.clientName)).map(({ word }) => word).filter((word) => word.length >= 3 && !genericWords.has(word));
    if (!words.length) continue;
    const key = property.clientId || words.join(" ");
    clients.set(key, { words, ids: [...(clients.get(key)?.ids ?? []), property.id] });
  }
  const result = (ids, index, end, isGuess = false) => ({
    index, end, isGuess, propertyId: ids.length === 1 ? ids[0] : null, options: ids.length === 1 ? [] : ids,
  });

  function findExact(folded) {
    const words = wordsOf(folded);
    const found = [];
    for (let start = 0; start < words.length; start += 1) {
      let best = 0;
      let ids = [];
      let isGuess = false;
      // Whole names first; then the same names with a typing mistake, so the 2 of "Loftt 2" is not read as an hour.
      for (const isLoose of [false, true]) for (const { id, phrases } of best ? [] : known) {
        for (const phrase of phrases) {
          if (phrase.length < Math.max(best, isLoose ? 2 : 1)) continue;
          if (phrase.some((word, offset) => { const next = words[start + offset]?.word; return next !== word && !(isLoose && next && isAlmost(next, word)); })) continue;
          if (isLoose && !phrase.some((word, offset) => isSignificant(word) && words[start + offset].word.length >= 4)) continue;
          // "Loft 1/5" is a date after "Loft", not the house "Loft 1".
          const last = words[start + phrase.length - 1];
          if (isNumber(last.word) && /^(?:[/:.-]\d|\s*(?:am|pm|hs?|hrs)\b|h\d)/.test(folded.slice(last.end))) continue;
          if (phrase.length > best) { best = phrase.length; ids = []; isGuess = isLoose; }
          if (!ids.includes(id)) ids.push(id);
        }
      }
      if (!best || ids.length > maximumOptions) continue;
      found.push(result(ids, words[start].index, words[start + best - 1].end, isGuess));
      start += best - 1;
    }
    return found;
  }

  function findBySharedWords(folded, offset) {
    const written = wordsOf(folded);
    const pairs = written.slice(1).map((next, order) => ({ word: written[order].word + next.word, index: written[order].index, end: next.end }))
      .filter(({ word }) => word.length >= 6 && !/\d/.test(word));
    const scores = new Map();
    const reach = { index: Infinity, end: 0 };
    let isGuess = true;
    for (const { word, index, end } of [...written, ...pairs]) {
      if (genericWords.has(word)) continue;
      const exact = owners.has(word);
      const matches = exact ? [word] : [...owners.keys()].filter((candidate) => isSignificant(candidate) && isAlmost(word, candidate));
      for (const match of matches) {
        const strength = (isSignificant(match) ? 1 : 0.3) * (exact ? 1 : 0.8) / owners.get(match).length;
        for (const id of owners.get(match)) {
          const score = scores.get(id) ?? { total: 0, isSignificant: false };
          scores.set(id, { total: score.total + strength, isSignificant: score.isSignificant || isSignificant(match) });
        }
        if (!isSignificant(match)) continue;
        if (exact) isGuess = false;
        reach.index = Math.min(reach.index, index);
        reach.end = Math.max(reach.end, end);
      }
    }
    const candidates = [...scores].filter(([, score]) => score.isSignificant);
    if (!candidates.length) return null;
    const best = Math.max(...candidates.map(([, score]) => score.total));
    const ids = known.map(({ id }) => id).filter((id) => candidates.some(([candidate, score]) => candidate === id && score.total > best - 0.01));
    if (ids.length > maximumOptions) return null;
    // "Cedar Ave" and "Casa Verde" are whole names: take the common word beside the one that decided.
    const belongs = (next) => next && genericWords.has(next.word) && known.some(({ id, words }) => ids.includes(id) && words.has(next.word));
    let first = written.findIndex(({ index }) => index === reach.index);
    let last = written.findIndex(({ end }) => end === reach.end);
    while (belongs(written[first - 1])) first -= 1;
    while (belongs(written[last + 1])) last += 1;
    return result(ids, offset + written[first].index, offset + written[last].end, isGuess);
  }

  function findByClient(folded) {
    const written = new Set(wordsOf(folded).map(({ word }) => word));
    const scored = [...clients.values()].map(({ words, ids }) => ({ ids, score: words.filter((word) => written.has(word)).length }));
    const best = Math.max(0, ...scored.map(({ score }) => score));
    const winners = best ? scored.filter(({ score }) => score === best) : [];
    const ids = winners.flatMap((winner) => winner.ids);
    return ids.length && ids.length <= maximumOptions ? [{ ...result(ids, folded.search(/\S/), folded.trimEnd().length, true), isClient: true, wordCount: best }] : [];
  }

  function find(folded) {
    const exact = findExact(folded);
    let rest = exact.reduce((current, { index, end }) => blank(current, index, end), folded);
    const partial = [];
    let start = 0;
    for (const { index, 0: separator } of [...rest.matchAll(separators), { index: rest.length, 0: "" }]) {
      const match = findBySharedWords(rest.slice(start, index), start);
      if (match) partial.push(match);
      start = index + separator.length;
    }
    // "1820, Maple" is one house written in two parts; two different houses stay apart.
    const houses = [];
    for (const match of [...exact, ...partial].sort((first, second) => first.index - second.index)) {
      const previous = houses.at(-1);
      const idsOf = (house) => (house.propertyId ? [house.propertyId] : house.options);
      const shared = previous ? idsOf(previous).filter((id) => idsOf(match).includes(id)) : [];
      if (shared.length) houses[houses.length - 1] = result(shared, previous.index, match.end, previous.isGuess && match.isGuess);
      else houses.push(match);
    }
    return houses.length ? houses : findByClient(folded);
  }

  return { find, findExact };
}
