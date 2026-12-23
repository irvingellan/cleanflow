const cellText = (cell) => cell.textContent.replace(/\s+/g, " ").trim();

/**
 * What was copied, as text. Some tables reach the clipboard with one cell per line in the plain version;
 * their rows are rebuilt from the formatted version, which is only read, never shown.
 */
export function clipboardText(clipboard) {
  const plain = clipboard.getData("text/plain");
  const html = clipboard.getData("text/html");
  if (plain.includes("\t") || !/<table\b/i.test(html)) return plain;

  const page = new DOMParser().parseFromString(html, "text/html");
  const rows = [...page.querySelectorAll("tr")].map((row) => [...row.querySelectorAll("th, td")].map(cellText));
  page.querySelectorAll("table, style, title").forEach((element) => element.remove());
  const isOnlyTable = !page.body.textContent.trim() && rows.some((cells) => cells.length > 1);
  return isOnlyTable ? rows.map((cells) => cells.join("\t")).join("\n") : plain;
}
