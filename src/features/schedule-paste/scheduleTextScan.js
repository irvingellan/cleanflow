const symbols = {
  "–": "-", "—": "-", "−": "-", "‐": "-", "‑": "-", "’": "'", "‘": "'", "“": "\"", "”": "\"", "→": ">", "➜": ">", "➡": ">", "•": "-", "·": "-",
};
const spaces = /[\u00a0\u2000-\u200f\u202a-\u202f\u205f\u2060\u3000\ufe0f\ufeff]/;

/** Lower case without accents, one character for each original one, so positions still point at the source text. */
export function foldText(text) {
  return String(text ?? "").normalize("NFC")
    .replace(/[^\x20-\x7e\t\n]/g, (character) => (
      symbols[character] ?? (spaces.test(character) ? " " : character.normalize("NFD")[0])
    ))
    .replace(/[A-Z]/g, (character) => character.toLowerCase());
}

/** Hides a part that was already understood, keeping every other position. */
export function blank(text, start, end) {
  return `${text.slice(0, start)}${" ".repeat(Math.max(0, end - start))}${text.slice(end)}`;
}

export function blankAll(text, patterns) {
  return patterns.reduce((current, pattern) => current.replace(pattern, (match) => " ".repeat(match.length)), text);
}

/** Calls visit for each match. A truthy answer hides that part from the next patterns. */
export function scan(text, pattern, visit) {
  let rest = text;
  for (const match of text.matchAll(pattern)) {
    const span = visit(match, rest);
    if (span) rest = blank(rest, span.index, span.end);
  }
  return rest;
}
