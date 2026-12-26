// The client statement as a PDF, written here because it is one page of plain text: a
// library would weigh more than this whole screen on a phone. It uses Helvetica, which
// every PDF reader has, so the file carries no font and stays under a few KB.

const page = { width: 612, height: 792, margin: 54 }; // US Letter, in points.
const right = page.width - page.margin;
const lineWidth = right - page.margin;
const footerTop = 72;
const colors = { text: "0.09 0.13 0.12", quiet: "0.35 0.41 0.39", brand: "0.055 0.451 0.384", rule: "0.82 0.88 0.86" };

// Width of the letters 32 to 126, in thousandths of the size, from the font's own metrics.
const regular = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const bold = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];
// Marks above 126 in regular, and those that bold draws wider.
const boldWidths = { "\u0091": 278, "\u0092": 278, "\u0093": 500, "\u0094": 500 };
const otherWidths = { "\u0096": 556, "\u0097": 1000, "\u0091": 222, "\u0092": 222, "\u0093": 333, "\u0094": 333, "\u0095": 350, "\u0085": 1000, "\u00b7": 278, "\u00d7": 584, "\u00a1": 333, "\u00ba": 365, "\u00aa": 370, "\u00b0": 400 };
// Characters the font's one-byte table keeps in another place, and letters it does not have.
const places = { "–": "\u0096", "—": "\u0097", "‘": "\u0091", "’": "\u0092", "“": "\u0093", "”": "\u0094", "•": "\u0095", "…": "\u0085", "€": "\u0080" };
const plain = { "đ": "d", "Đ": "D", "ł": "l", "Ł": "L", "ı": "i", "œ": "oe", "Œ": "OE" };

/** One byte per character, as the font reads it. What it cannot write becomes its plain letter, or nothing. */
function encode(value) {
  return Array.from(value.normalize("NFC").replace(/[^\S\n]/gu, " "), (character) => {
    if (places[character]) return places[character];
    if (plain[character]) return plain[character];
    const code = character.codePointAt(0);
    if ((code >= 32 && code < 127) || (code >= 160 && code < 256) || character === "\n") return character;
    return Array.from(character.normalize("NFD"), (part) => (part.charCodeAt(0) >= 32 && part.charCodeAt(0) < 127 ? part : "")).join("");
  }).join("");
}

function letterWidth(letter, isBold) {
  if (isBold && boldWidths[letter]) return boldWidths[letter];
  if (otherWidths[letter]) return otherWidths[letter];
  const base = letter.normalize("NFD").charCodeAt(0);
  if (letter.charCodeAt(0) > 126 && (base === 105 || base === 73)) return 278; // í is wider than i
  return (isBold ? bold : regular)[base - 32] ?? 556;
}

export function textWidth(value, size, isBold = false) {
  let width = 0;
  for (const letter of value) width += letterWidth(letter, isBold);
  return (width * size) / 1000;
}

export function wrapText(value, width, size, isBold = false) {
  const fits = (line) => textWidth(line, size, isBold) <= width + 0.01;
  return value.split("\n").flatMap((paragraph) => {
    const lines = [""];
    for (const word of paragraph.split(" ").filter(Boolean)) {
      const joined = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
      if (fits(joined)) { lines[lines.length - 1] = joined; continue; }
      if (lines.at(-1)) lines.push("");
      for (const letter of word) {
        if (!fits(lines.at(-1) + letter)) lines.push("");
        lines[lines.length - 1] += letter;
      }
    }
    return lines;
  });
}

const escape = (value) => value.replace(/[\\()]/g, "\\$&");
const number = (value) => String(Math.round(value * 100) / 100);

function drawing() {
  const pages = [[]];
  let y = page.height - page.margin;
  const put = (command) => pages.at(-1).push(command);
  const write = (value, { x = page.margin, at = y, size = 10, isBold = false, color = colors.text } = {}) =>
    put(`BT ${color} rg /F${isBold ? 2 : 1} ${size} Tf ${number(x)} ${number(at)} Td (${escape(value)}) Tj ET`);
  return {
    pages,
    write,
    writeRight: (value, options) => write(value, { ...options, x: right - textWidth(value, options.size, options.isBold) }),
    rule: (color = colors.rule, width = 0.75) => put(`${color} RG ${width} w ${page.margin} ${number(y)} m ${right} ${number(y)} l S`),
    down: (distance) => { y -= distance; },
    /** Starts a new page when what comes next would not fit whole. */
    room: (height) => {
      if (y - height >= footerTop) return;
      pages.push([]);
      y = page.height - page.margin;
    },
    paragraph(lines, { leading, ...options }) {
      for (const line of lines) {
        this.room(leading);
        this.down(leading);
        write(line, { ...options, at: y });
      }
    },
  };
}

function draw(document) {
  const sheet = drawing();
  const paragraph = (value, options) => value && sheet.paragraph(wrapText(encode(value), lineWidth, options.size, options.isBold), options);
  paragraph(document.company, { size: 12, leading: 16, isBold: true, color: colors.brand });
  paragraph(document.title, { size: 22, leading: 30, isBold: true });
  sheet.down(4);
  paragraph(document.client, { size: 12, leading: 16 });
  paragraph(document.period, { size: 11, leading: 16, color: colors.quiet });
  sheet.down(14);

  for (const house of document.houses) {
    const name = { size: 12, leading: 17, isBold: true };
    const address = { size: 10, leading: 14, color: colors.quiet };
    sheet.room(80); // A house is never left at the foot of a page without its first cleaning.
    sheet.rule();
    sheet.down(6);
    paragraph(house.name, name);
    paragraph(house.address, address);
    sheet.down(4);
    for (const row of house.rows) {
      const amount = encode(row.amount);
      const details = wrapText(encode(row.detail), right - 130 - textWidth(amount, 11) - 16, 10);
      sheet.room(18 + 13 * (details.length - 1));
      sheet.down(18);
      if (row.date) sheet.write(encode(row.date), { size: 11 });
      sheet.writeRight(amount, { size: 11 });
      details.forEach((line, index) => {
        if (index) sheet.down(13);
        if (line) sheet.write(line, { x: 130, size: 10, color: colors.quiet });
      });
    }
    if (house.total) {
      sheet.room(20);
      sheet.down(20);
      sheet.write(encode(document.subtotalLabel), { size: 10, color: colors.quiet });
      sheet.writeRight(encode(house.total), { size: 11, isBold: true });
    }
    sheet.down(16);
  }

  sheet.room(48);
  sheet.rule(colors.brand, 1.5);
  sheet.down(28);
  sheet.write(encode(document.totalLabel), { size: 14, isBold: true });
  sheet.write(encode(document.count), { x: page.margin + textWidth(encode(document.totalLabel), 14, true) + 10, size: 10, color: colors.quiet });
  sheet.writeRight(encode(document.total), { size: 20, isBold: true });
  sheet.down(18);
  paragraph(document.note, { size: 10.5, leading: 15 });
  return sheet;
}

const bytes = (value) => Uint8Array.from(value, (character) => character.charCodeAt(0));
const unicode = (value) => `<FEFF${Array.from({ length: value.length }, (_, index) => value.charCodeAt(index).toString(16).padStart(4, "0")).join("")}>`;

/** A `statementDocument` as the bytes of a PDF file. */
export function statementPdf(document) {
  const { pages, writeRight } = draw(document);
  if (pages.length > 1) {
    const last = pages.length;
    const contents = pages.splice(0);
    contents.forEach((content, index) => {
      pages.push(content);
      writeRight(`${index + 1} / ${last}`, { at: 40, size: 9, color: colors.quiet });
    });
  }
  const firstPage = 6;
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R /Lang (${document.language}) >>`,
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${firstPage + index * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Title ${unicode([document.title, document.client, document.period].filter(Boolean).join(" · "))} >>`,
    ...pages.flatMap((content, index) => {
      const stream = content.join("\n");
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${firstPage + 1 + index * 2} 0 R >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ];
    }),
  ];
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const index = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${index}\n%%EOF\n`;
  return bytes(file);
}
