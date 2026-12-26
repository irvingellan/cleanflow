import { describe, expect, it } from "vitest";
import { statementPdf, textWidth, wrapText } from "./statementPdf.js";

const row = (day, amount = "$150.00") => ({ date: `Nov ${day}`, detail: "", amount });
const paper = (overrides = {}) => ({
  language: "en", title: "Cleaning statement", company: "Example Cleaning", client: "José Peña", period: "Nov 9\u2009–\u200915, 2026", note: "",
  houses: [{ key: "lake", name: "Lake House (North)", address: "100 Example St", total: null, rows: [row(10)] }],
  count: "1 cleaning", subtotalLabel: "Subtotal", totalLabel: "Total", total: "$150.00", ...overrides,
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
    expect(texts).toEqual(expect.arrayContaining(["Example Cleaning", "Cleaning statement", "Lake House (North)", "100 Example St", "Nov 10", "$150.00"]));
    // The file keeps one byte per character: é, ñ and the dash of the dates.
    expect(texts.join("|")).toContain("Jos\u00e9 Pe\u00f1a");
    expect(texts.join("|")).toContain("Nov 9 \u0096 15, 2026");
  });

  it("changes a letter the file cannot hold for its plain one instead of dropping it", () => {
    expect(shown(read(paper({ client: "Đặng Nguyễn 🧽" }))).join("|")).toContain("Dang Nguyen");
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
    const pdf = read(paper({ client: long, note: long, houses: [{ key: "a", name: long, address: long, total: null, rows: [{ date: "Nov 10", detail: long, amount: "$150.00" }] }] }));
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
