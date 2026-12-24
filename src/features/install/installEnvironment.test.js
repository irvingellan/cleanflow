import { describe, expect, it } from "vitest";
import { detachManagerManifest, detectBrowser, detectDisplayMode, detectPlatform, guideFor, holdAppScale, isStandalone } from "./installEnvironment.js";

const ua = {
  iphoneSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0 Mobile/15E148 Safari/604.1",
  iphoneInstagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0",
  ipadDesktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Safari/605.1.15",
  androidChrome: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Mobile Safari/537.36",
  androidSamsung: "Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0 Mobile Safari/537.36",
  androidWebView: "Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/159.0 Mobile Safari/537.36",
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Safari/605.1.15",
  macChrome: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Safari/537.36",
  winEdge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Safari/537.36 Edg/159.0",
  winFirefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0",
};

describe("detectPlatform", () => {
  it.each([
    [ua.iphoneSafari, 0, "ios"],
    [ua.ipadDesktop, 5, "ios"],
    [ua.androidChrome, 5, "android"],
    [ua.macSafari, 0, "mac"],
    [ua.winEdge, 0, "desktop"],
  ])("%s → %s", (agent, touch, expected) => {
    expect(detectPlatform(agent, touch)).toBe(expected);
  });
});

describe("detectBrowser", () => {
  it.each([
    [ua.iphoneSafari, "safari"],
    [ua.iphoneChrome, "chrome"],
    [ua.iphoneInstagram, "inapp"],
    [ua.androidChrome, "chrome"],
    [ua.androidSamsung, "samsung"],
    [ua.androidWebView, "inapp"],
    [ua.macChrome, "chrome"],
    [ua.winEdge, "edge"],
    [ua.winFirefox, "firefox"],
  ])("%s → %s", (agent, expected) => {
    expect(detectBrowser(agent)).toBe(expected);
  });
});

describe("guideFor", () => {
  it("chooses the guide that matches the device and browser", () => {
    expect(guideFor("ios", "safari")).toMatchObject({ device: "ios", inApp: false, phoneBrowser: "default" });
    expect(guideFor("ios", "chrome")).toMatchObject({ device: "ios", phoneBrowser: "other" });
    expect(guideFor("android", "samsung")).toMatchObject({ device: "android", phoneBrowser: "samsung" });
    expect(guideFor("mac", "safari")).toMatchObject({ device: "computer", computerBrowser: "safari" });
    expect(guideFor("mac", "chrome")).toMatchObject({ device: "computer", computerBrowser: "chrome" });
    expect(guideFor("desktop", "edge")).toMatchObject({ device: "computer", computerBrowser: "edge" });
    expect(guideFor("desktop", "firefox")).toMatchObject({ device: "computer", unsupported: true });
    expect(guideFor("android", "inapp")).toMatchObject({ device: "android", inApp: true });
  });
});

describe("isStandalone", () => {
  const fakeWindow = (modes, standalone) => ({
    navigator: { standalone },
    matchMedia: (query) => ({ matches: modes.some((mode) => query === `(display-mode: ${mode})`) }),
  });

  it("recognises the Home Screen app, including iOS reporting fullscreen", () => {
    expect(isStandalone(fakeWindow(["standalone"]))).toBe(true);
    expect(isStandalone(fakeWindow(["fullscreen"]))).toBe(true);
    expect(isStandalone(fakeWindow([], true))).toBe(true);
    expect(isStandalone(fakeWindow(["browser"]))).toBe(false);
    expect(detectDisplayMode(fakeWindow(["browser"]))).toBe("browser");
    expect(detectDisplayMode({})).toBe("unknown");
  });
});

describe("detachManagerManifest", () => {
  it("removes the manager manifest only on link pages", () => {
    const doc = document.implementation.createHTMLDocument("t");
    const link = doc.createElement("link");
    link.rel = "manifest";
    link.href = "/manifest.webmanifest";
    doc.head.append(link);
    expect(detachManagerManifest("manager", doc)).toBe(false);
    expect(doc.querySelector('link[rel="manifest"]')).not.toBeNull();
    expect(detachManagerManifest("clientPortal", doc)).toBe(true);
    expect(doc.querySelector('link[rel="manifest"]')).toBeNull();
  });
});

describe("holdAppScale", () => {
  const declared = "width=device-width, initial-scale=1.0, viewport-fit=cover";
  const open = ({ mode = "standalone", agent = ua.iphoneSafari } = {}) => {
    const doc = document.implementation.createHTMLDocument("t");
    const viewport = doc.createElement("meta");
    viewport.name = "viewport";
    viewport.content = declared;
    doc.head.append(viewport);
    return {
      win: { document: doc, navigator: { userAgent: agent }, matchMedia: (query) => ({ matches: query === `(display-mode: ${mode})` }) },
      scale: () => viewport.content,
      pinch: () => !doc.dispatchEvent(new Event("gesturestart", { cancelable: true })),
    };
  };

  it.each([
    ["the manager app on an iPhone", "manager", { mode: "fullscreen" }],
    ["the cleaner app on Android", "cleanerHub", { agent: ua.androidChrome }],
  ])("stops zoom in %s", (_name, entry, device) => {
    const page = open(device);
    expect(holdAppScale(entry, page.win)).toBe(true);
    expect(page.scale()).toBe(`${declared}, maximum-scale=1, user-scalable=no`);
    // Cancelled, so a pinch that starts on a button does not end as a tap on it.
    expect(page.pinch()).toBe(true);
  });

  it.each([
    ["a browser tab", "manager", { mode: "browser" }],
    ["a link page saved to the Home Screen", "clientReport", {}],
    ["the app on a computer", "manager", { agent: ua.macSafari }],
  ])("leaves zoom alone in %s", (_name, entry, device) => {
    const page = open(device);
    expect(holdAppScale(entry, page.win)).toBe(false);
    expect(page.scale()).toBe(declared);
    expect(page.pinch()).toBe(false);
  });
});
