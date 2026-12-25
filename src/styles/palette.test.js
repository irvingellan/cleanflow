import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/styles/legacy/01-tokens.css", "utf8");
const [light, dark] = css.split(':root[data-theme="dark"]');

function roles(block) {
  return Object.fromEntries([...block.matchAll(/--cf-([a-z-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, value]));
}

function luminance(hex) {
  const [red, green, blue] = [1, 3, 5]
    .map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first, second) {
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

// Text that people have to read on each background, in both themes.
const readable = [
  ...["canvas", "surface", "surface-subtle", "surface-selected", "surface-sunken"]
    .flatMap((background) => ["text", "text-secondary", "text-muted", "brand-text"].map((text) => [text, background])),
  ["on-brand", "brand"],
  ["on-brand", "brand-hover"],
  ["brand-text", "brand-soft"],
  ["shell-text", "shell"],
  ["shell-muted", "shell"],
  ["shell-title", "shell"],
  ["shell-text", "shell-raised"],
  ["shell-active-text", "shell-active"],
  ...["info", "attention", "warning", "risk", "success", "sandbox"].map((state) => [`${state}-text`, `${state}-bg`]),
];

describe.each([["light", light], ["dark", dark]])("the %s palette", (theme, block) => {
  const palette = roles(block);

  it.each(readable)("keeps %s readable on %s", (text, background) => {
    expect(contrast(palette[text], palette[background])).toBeGreaterThanOrEqual(4.5);
  });
});
