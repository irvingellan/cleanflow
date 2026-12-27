import { describe, expect, it } from "vitest";
import { hubLanguages, hubMoney } from "./cleanerHubMessages.js";

describe("the pay a cleaner reads in the Hub", () => {
  it.each(hubLanguages)("is written as everywhere else in the app in %s, always with the cents", (language) => {
    expect(hubMoney(85, language)).toBe("$85.00");
    expect(hubMoney(85.5, language)).toBe("$85.50");
    expect(hubMoney(1200, language)).toBe("$1,200.00");
    expect(hubMoney({ mode: "HOURLY", rateCents: 2500 }, language)).toMatch(/^\$25\.00\b/);
  });

  it("is nothing when there is no amount", () => {
    expect(hubMoney(null, "pt")).toBeNull();
    expect(hubMoney("85", "pt")).toBeNull();
  });
});
