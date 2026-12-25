import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { drawMark } from "../../scripts/brand/drawMark.mjs";

const read = (file, encoding) => readFileSync(file, encoding);
const manifests = ["public/manifest.webmanifest", "public/agenda.webmanifest"].map((file) => [file, JSON.parse(read(file, "utf8"))]);

it.each([
  ["public/favicon.svg", { detail: "tiny", corner: 230 }],
  ["public/cleanflow-icon.svg", { detail: "icon", corner: 230 }],
  ["src/components/brandMark.svg", { detail: "mark" }],
  ["src/features/startup/openingMark.svg", { detail: "icon", corner: 230 }],
  ["src/features/startup/openingMarkAgenda.svg", { picture: "schedule", detail: "icon", corner: 230 }],
])("%s is the drawing in drawMark.mjs", (file, options) => {
  expect(read(file, "utf8")).toBe(drawMark(options));
});

it("never writes a name inside the mark, so a new product name does not change it", () => {
  for (const picture of ["home", "schedule"]) {
    for (const detail of ["icon", "mark", "tiny"]) expect(drawMark({ picture, detail })).not.toMatch(/<text|CleanFlow/i);
  }
});

it.each(manifests)("%s names icons that exist, at the size it says", (file, manifest) => {
  for (const icon of manifest.icons) {
    const picture = read(`public${icon.src}`);
    expect(`${picture.readUInt32BE(16)}x${picture.readUInt32BE(20)}`).toBe(icon.sizes);
    expect(picture.length).toBeLessThan(100_000);
  }
});

it("starts the installed app in the colour of its top bar", () => {
  const shell = read("src/styles/legacy/01-tokens.css", "utf8").match(/--cf-shell: (#[0-9a-f]{6});/)[1];
  for (const [, manifest] of manifests) expect(manifest.theme_color).toBe(shell);
  for (const page of ["index.html", "agenda.html"]) expect(read(page, "utf8")).toContain(`<meta name="theme-color" content="${shell}" />`);
});
