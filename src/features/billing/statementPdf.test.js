import { describe, expect, it } from "vitest";
import { statementPdf, textWidth, wrapText } from "./statementPdf.js";

const row = (day, amount = "$150.00") => ({ date: `Nov ${day}`, detail: "", amount });
const paper = (overrides = {}) => ({
  language: "en", title: "Invoice", company: "Example Cleaning", logo: null, clientLabel: "Bill to", client: "José Peña", period: "Nov 9\u2009–\u200915, 2026",
  facts: [
    { key: "issued", label: "Invoice date", value: "Nov 16, 2026" },
    { key: "period", label: "Service dates", value: "Nov 9\u2009–\u200915, 2026" },
    { key: "due", label: "Due date", value: "Tuesday, Nov 17, 2026" },
  ],
  houses: [{ key: "lake", name: "Lake House (North)", address: "100 Example St", total: null, rows: [row(10)] }],
  count: "1 cleaning", subtotalLabel: "Subtotal", totalLabel: "Total", total: "$150.00", payLabel: "How to pay", howToPay: "", note: "", ...overrides,
});
const read = (document) => Array.from(statementPdf(document), (byte) => String.fromCharCode(byte)).join("");
const shown = (pdf) => [...pdf.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(([, text]) => text.replace(/\\(.)/g, "$1"));

describe("statement as a PDF", () => {
  it("is a file every reader opens: each object is where the index says", () => {
    const pdf = read(paper());
    expect(pdf.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdf.endsWith("%%EOF\n")).toBe(true);
    const start = Number(/startxref\n(\d+)\n/.exec(pdf)[1]);
    expect(pdf.slice(start, start + 4)).toBe("xref");
    const offsets = [...pdf.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map(([, offset]) => Number(offset));
    expect(offsets.length).toBeGreaterThan(5);
    offsets.forEach((offset, index) => expect(pdf.slice(offset, offset + 12)).toMatch(new RegExp(`^${index + 1} 0 obj`)));
    for (const [, length, body] of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)) expect(body).toHaveLength(Number(length));
  });

  it("writes accents, dashes and parentheses as the person typed them", () => {
    const texts = shown(read(paper()));
    expect(texts).toEqual(expect.arrayContaining([
      "Example Cleaning", "Invoice", "Bill to", "Due date", "Tuesday, Nov 17, 2026", "Lake House (North)", "100 Example St", "Nov 10", "$150.00",
    ]));
    // The file keeps one byte per character: é, ñ and the dash of the dates.
    expect(texts.join("|")).toContain("Jos\u00e9 Pe\u00f1a");
    expect(texts.join("|")).toContain("Nov 9 \u0096 15, 2026");
  });

  it("changes a letter the file cannot hold for its plain one instead of dropping it", () => {
    expect(shown(read(paper({ client: "Đặng Nguyễn 🧽" }))).join("|")).toContain("Dang Nguyen");
  });

  it("carries the logo in the file instead of the name, byte by byte, and keeps the index right", () => {
    // Every byte there is, as a picture has them.
    const picture = String.fromCharCode(...Array.from({ length: 256 }, (_, index) => index));
    const pdf = read(paper({ logo: { data: `data:image/jpeg;base64,${btoa(picture)}`, width: 640, height: 273 } }));
    const [, width, height, length] = /\/Subtype \/Image \/Width (\d+) \/Height (\d+) \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length (\d+)/.exec(pdf);
    expect([width, height, length]).toEqual(["640", "273", "256"]);
    expect(pdf).toContain(`stream\n${picture}\nendstream`);
    expect(pdf).toMatch(/\/XObject << \/Logo \d+ 0 R >>/);
    expect(shown(pdf)).not.toContain("Example Cleaning");
    const [, drawnWidth, drawnHeight, x, y] = /q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm \/Logo Do Q/.exec(pdf).map(Number);
    expect(drawnWidth / drawnHeight).toBeCloseTo(640 / 273, 1);
    expect(drawnWidth).toBeLessThanOrEqual(200);
    expect(x).toBe(54);
    expect(y + drawnHeight).toBeCloseTo(738, 0);
    const start = Number(/startxref\n(\d+)\n%%EOF/.exec(pdf)[1]);
    [...pdf.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].forEach(([, offset], index) => (
      expect(pdf.slice(Number(offset), Number(offset) + 12)).toMatch(new RegExp(`^${index + 1} 0 obj`))));
  });

  it("does not enlarge a small logo", () => {
    const pdf = read(paper({ logo: { data: `data:image/jpeg;base64,${btoa("x")}`, width: 60, height: 40 } }));
    expect(pdf).toContain("q 60 0 0 40 54 698 cm /Logo Do Q");
  });

  it("tells how to pay after the total, line by line", () => {
    const texts = shown(read(paper({ howToPay: "Zelle: 555 0100\nCheck to Example Cleaning", note: "Thank you!" })));
    expect(texts.slice(texts.indexOf("Total"))).toEqual(["Total", "1 cleaning", "$150.00", "How to pay", "Zelle: 555 0100", "Check to Example Cleaning", "Thank you!"]);
  });

  it("goes on to new pages without losing a cleaning, and gives the total once", () => {
    const rows = Array.from({ length: 90 }, (_, index) => row(index + 1, `$${index + 1}.25`));
    const pdf = read(paper({ houses: [{ key: "lake", name: "Lake House", address: "", total: "$4,117.50", rows }], total: "$4,117.50" }));
    const texts = shown(pdf);
    const pages = Number(/\/Count (\d+)/.exec(pdf)[1]);
    expect(pages).toBeGreaterThan(1);
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(pages);
    for (const { amount } of rows) expect(texts.filter((text) => text === amount)).toHaveLength(1);
    expect(texts.filter((text) => text === "Total")).toHaveLength(1);
    expect(texts).toContain(`1 / ${pages}`);
  });

  it("keeps every text inside the page", () => {
    const long = "A very long name for a house near the beach ".repeat(6).trim();
    const pdf = read(paper({ company: long, client: long, howToPay: long, note: long, houses: [{ key: "a", name: long, address: long, total: null, rows: [{ date: "Nov 10", detail: long, amount: "$150.00" }] }] }));
    for (const [, font, size, x, y, text] of pdf.matchAll(/\/F(\d) ([\d.]+) Tf ([\d.]+) ([\d.]+) Td \(((?:\\.|[^\\)])*)\) Tj/g)) {
      expect(Number(x)).toBeGreaterThanOrEqual(54);
      expect(Number(x) + textWidth(text.replace(/\\(.)/g, "$1"), Number(size), font === "2")).toBeLessThanOrEqual(558.5);
      expect(Number(y)).toBeGreaterThan(30);
    }
  });

  it("wraps by the width of the letters and cuts a word longer than the line", () => {
    expect(wrapText("one two three", textWidth("one two", 10), 10)).toEqual(["one two", "three"]);
    expect(wrapText("a\nb", 100, 10)).toEqual(["a", "b"]);
    expect(wrapText("aaaaaaaaaa", textWidth("aaaa", 10), 10)).toEqual(["aaaa", "aaaa", "aa"]);
  });
});
