import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prepareHomeScreenPicture } from "./homeScreenPicture.js";

const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.1 Mobile/15E148 Safari/604.1";
const drawn = [];
const watching = [];
let toDataURL;

function phone({ userAgent = iphone, width = 402, height = 874, scale = 3, installed = false } = {}) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  vi.spyOn(window.screen, "width", "get").mockReturnValue(width);
  vi.spyOn(window.screen, "height", "get").mockReturnValue(height);
  vi.stubGlobal("devicePixelRatio", scale);
  Object.defineProperty(navigator, "standalone", { configurable: true, value: installed });
}

const links = () => [...document.head.querySelectorAll('link[rel="apple-touch-startup-image"]')];
async function open() {
  prepareHomeScreenPicture();
  await vi.runAllTimersAsync();
}

beforeEach(() => {
  vi.useFakeTimers();
  // A page watches the theme for as long as it is open; here every test is its own page.
  vi.stubGlobal("MutationObserver", class extends MutationObserver {
    constructor(...options) { super(...options); watching.push(this); }
  });
  document.body.innerHTML = `<main id="cleanflow-startup" style="background-color: rgb(242, 248, 246)">
    <img data-startup-mark src="data:image/svg+xml,mark" /></main>`;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function context() {
    const canvas = this;
    return {
      set fillStyle(color) { this.color = color; },
      fillRect: (...area) => drawn.push({ fill: area, canvas: [canvas.width, canvas.height] }),
      drawImage: (image, ...area) => drawn.push({ mark: area, src: image.src }),
      get color() { return drawn.color; },
      set color(value) { drawn.color = value; },
    };
  });
  toDataURL = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation((type) => `data:${type};base64,picture`);
});

afterEach(() => {
  watching.splice(0).forEach((observer) => observer.disconnect());
  links().forEach((link) => link.remove());
  drawn.length = 0;
  delete navigator.standalone;
  delete document.documentElement.dataset.startupTheme;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the picture an iPhone keeps when the app goes to the Home Screen", () => {
  it("fills this exact screen with the opening's colour and its mark", async () => {
    phone();
    await open();
    expect(drawn[0]).toEqual({ fill: [0, 0, 1206, 2622], canvas: [1206, 2622] });
    expect(drawn.color).toBe("rgb(242, 248, 246)");
    // 88 points wide, centred, 46.5% of the screen below the 62 points of the clock's strip.
    expect(drawn[1]).toEqual({ src: "data:image/svg+xml,mark", mark: [157 * 3, (62 + 406 - 44) * 3, 264, 264] });
    expect(links()).toHaveLength(1);
  });

  it("has no transparency, or iOS keeps its background black while the icon grows", async () => {
    phone();
    await open();
    expect(toDataURL).toHaveBeenCalledWith("image/jpeg", expect.any(Number));
    expect(links()[0].href).toBe("data:image/jpeg;base64,picture");
  });

  it("knows the shorter strip of an iPhone with a home button", async () => {
    phone({ width: 375, height: 667, scale: 2 });
    await open();
    expect(drawn[0].canvas).toEqual([750, 1334]);
    expect(drawn[1].mark[1]).toBe((20 + 310 - 44) * 2);
  });

  it("is drawn again, once, when the person changes the theme before installing", async () => {
    phone();
    await open();
    document.getElementById("cleanflow-startup").style.backgroundColor = "rgb(0, 0, 0)";
    toDataURL.mockReturnValue("data:image/jpeg;base64,night");
    document.documentElement.dataset.startupTheme = "light";
    document.documentElement.dataset.startupTheme = "dark";
    await vi.runAllTimersAsync();
    expect(drawn.color).toBe("rgb(0, 0, 0)");
    expect(toDataURL).toHaveBeenCalledTimes(2);
    expect(links().map((link) => link.href)).toEqual(["data:image/jpeg;base64,night"]);
  });

  it("does nothing in the installed app, on Android or on a computer", async () => {
    phone({ installed: true });
    await open();
    phone({ userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/143.0.0.0 Mobile Safari/537.36" });
    await open();
    phone({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/26.1 Safari/605.1.15" });
    await open();
    expect(links()).toHaveLength(0);
    expect(drawn).toHaveLength(0);
  });

  it("never gets in the way of the app when the browser refuses to draw", async () => {
    phone();
    toDataURL.mockImplementation(() => { throw new DOMException("Synthetic denial", "SecurityError"); });
    await open();
    expect(links()).toHaveLength(0);
  });
});
