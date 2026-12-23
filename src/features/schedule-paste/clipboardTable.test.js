import { describe, expect, it } from "vitest";
import { clipboardText } from "./clipboardTable.js";

const clipboard = (plain, html = "") => ({ getData: (type) => (type === "text/html" ? html : plain) });

describe("what the clipboard holds", () => {
  it("uses the plain text of a message or a spreadsheet", () => {
    expect(clipboardText(clipboard("Beach House 28/12"))).toBe("Beach House 28/12");
    expect(clipboardText(clipboard("Beach House\t28/12", "<table><tr><td>Beach House</td><td>28/12</td></tr></table>"))).toBe("Beach House\t28/12");
  });

  it("rebuilds the rows of a table that lost its columns", () => {
    const html = "<meta charset='utf-8'><style>td{color:red}</style><table><tr><th>Casa</th><th>Data</th></tr><tr><td>Beach\n House</td><td>28/12</td></tr></table>";
    expect(clipboardText(clipboard("Casa\nData\nBeach House\n28/12", html))).toBe("Casa\tData\nBeach House\t28/12");
  });

  it("keeps the plain text when there is more than a table, or one column only", () => {
    expect(clipboardText(clipboard("Oi\nBeach House 28/12", "<p>Oi</p><table><tr><td>Beach House</td><td>28/12</td></tr></table>"))).toBe("Oi\nBeach House 28/12");
    expect(clipboardText(clipboard("Beach House", "<table><tr><td>Beach House</td></tr></table>"))).toBe("Beach House");
  });
});
