// Writes every brand file from the one drawing in drawMark.mjs.
// Run: node scripts/brand/writeMark.mjs  (needs the packages of functions/ too, for sharp)
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { drawMark } from "./drawMark.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const at = (file) => path.join(root, file);
const sharp = createRequire(at("functions/package.json"))("sharp");

// The phone cuts the corners of installed icons, so those files are full squares.
const pictures = [
  ["public/icon-512.png", 512, "home"],
  ["public/icon-192.png", 192, "home"],
  ["public/apple-touch-icon.png", 180, "home"],
  ["public/agenda-icon-512.png", 512, "schedule"],
  ["public/agenda-icon-192.png", 192, "schedule"],
  ["public/agenda-apple-touch-icon.png", 180, "schedule"],
];

await writeFile(at("public/favicon.svg"), drawMark({ detail: "tiny", corner: 230 }));
await writeFile(at("public/cleanflow-icon.svg"), drawMark({ detail: "icon", corner: 230 }));
await writeFile(at("src/components/brandMark.svg"), drawMark({ detail: "mark" }));
// The opening screen shows the icon the person has just touched.
await writeFile(at("src/features/startup/openingMark.svg"), drawMark({ detail: "icon", corner: 230 }));
await writeFile(at("src/features/startup/openingMarkAgenda.svg"), drawMark({ picture: "schedule", detail: "icon", corner: 230 }));

const browser = await chromium.launch();
try {
  for (const [file, size, picture] of pictures) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const drawing = drawMark({ picture }).replace("<svg ", `<svg width="${size}" height="${size}" style="display:block" `);
    await page.setContent(`<body style="margin:0">${drawing}</body>`);
    // Same pixels, about a third of the bytes.
    await sharp(await page.screenshot()).png({ compressionLevel: 9, effort: 10, adaptiveFiltering: true }).toFile(at(file));
    await page.close();
  }
} finally {
  await browser.close();
}
