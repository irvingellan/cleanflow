import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The script runs on its own in the page head, before React and the stylesheet.
async function open({ entry = "manager", systemDark = false } = {}) {
  vi.resetModules();
  const script = document.createElement("script");
  script.dataset.entry = entry;
  vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
  window.matchMedia = vi.fn((query) => ({ matches: systemDark && query.includes("dark") }));
  await import("./startupShell.js");
  return document.documentElement.dataset.startupTheme;
}

describe("the first screen already has the person's theme", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    delete window.matchMedia;
    delete document.documentElement.dataset.startupTheme;
  });

  it("follows the choice saved by the manager", async () => {
    window.localStorage.setItem("cleanflow-manager-theme", "dark");
    expect(await open()).toBe("dark");
    window.localStorage.setItem("cleanflow-manager-theme", "light");
    expect(await open({ systemDark: true })).toBe("light");
  });

  it("follows the system when the manager never chose", async () => {
    expect(await open({ systemDark: true })).toBe("dark");
    expect(await open({ systemDark: false })).toBe("light");
  });

  it("keeps the cleaner's app light unless the cleaner chose dark, or the system with 'auto'", async () => {
    window.localStorage.setItem("cleanflow-manager-theme", "dark");
    expect(await open({ entry: "agenda", systemDark: true })).toBe("light");
    window.localStorage.setItem("cleanflow.cleanerHub.theme", "dark");
    expect(await open({ entry: "agenda" })).toBe("dark");
    window.localStorage.setItem("cleanflow.cleanerHub.theme", "auto");
    expect(await open({ entry: "agenda", systemDark: true })).toBe("dark");
    expect(await open({ entry: "agenda", systemDark: false })).toBe("light");
  });

  it("opens in light when the browser denies storage", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("Synthetic denial", "SecurityError"); });
    expect(await open()).toBe("light");
  });
});

describe("the mark does not move while an installed iPhone app opens", () => {
  const rise = () => document.documentElement.style.getPropertyValue("--cf-opening-rise");
  function device({ userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)", installed = true, height = 874 } = {}) {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
    vi.spyOn(window.screen, "height", "get").mockReturnValue(height);
    Object.defineProperty(navigator, "standalone", { configurable: true, value: installed });
  }

  afterEach(() => {
    vi.restoreAllMocks();
    delete navigator.standalone;
    delete window.matchMedia;
    document.documentElement.removeAttribute("style");
  });

  it("is measured from the top of the page, where the Home Screen picture has it", async () => {
    device();
    await open();
    // 406 points down to its middle, less half the mark (44) and the screen's padding (24).
    expect(rise()).toBe("338px");
  });

  it("stays centred in a browser tab and on an iPad, whose window may be any height", async () => {
    device({ installed: false });
    await open();
    expect(rise()).toBe("");
    device({ userAgent: "Mozilla/5.0 (iPad; CPU OS 26_1 like Mac OS X)", height: 1180 });
    await open();
    expect(rise()).toBe("");
  });
});
