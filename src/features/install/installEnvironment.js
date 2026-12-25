// What the current device and browser allow for "add to Home Screen / install".
// Everything here is a best guess from the user agent; the page can never be sure
// which browser shell it runs in, so every guide also lets the person switch.

/** "ios" covers iPhone, iPod and iPad (iPadOS reports a Mac with touch). */
export function detectPlatform(userAgent = navigator.userAgent, touchPoints = navigator.maxTouchPoints || 0) {
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return "ios";
  if (/Android/.test(userAgent)) return "android";
  if (/Macintosh|Mac OS X/.test(userAgent)) return "mac";
  if (/Windows|CrOS|Linux|X11/.test(userAgent)) return "desktop";
  return "other";
}

// Apps that open links in their own embedded browser, where no install option exists.
const inAppBrowsers = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|BytedanceWebview|musical_ly|Twitter|LinkedInApp|GSA\/|; wv\)/;

/** @returns {"inapp"|"edge"|"samsung"|"firefox"|"chrome"|"safari"|"other"} */
export function detectBrowser(userAgent = navigator.userAgent) {
  if (inAppBrowsers.test(userAgent)) return "inapp";
  if (/Edg(e|A|iOS)?\//.test(userAgent)) return "edge";
  if (/SamsungBrowser\//.test(userAgent)) return "samsung";
  if (/Firefox\/|FxiOS\//.test(userAgent)) return "firefox";
  if (/Chrome\/|CriOS\//.test(userAgent)) return "chrome";
  if (/Safari\//.test(userAgent) && /Version\//.test(userAgent)) return "safari";
  return "other";
}

/** True when this window was opened from the installed app (Home Screen, Dock, app list). */
export function isStandalone(win = typeof window === "undefined" ? undefined : window) {
  try {
    if (!win) return false;
    if (win.navigator?.standalone === true) return true;
    // iOS reports a manifest "standalone" app as fullscreen (WebKit bug 264218).
    return ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"]
      .some((mode) => win.matchMedia?.(`(display-mode: ${mode})`).matches);
  } catch {
    return false;
  }
}

/** "browser" | "standalone" | "unknown", as the Cleaner Hub has always reported it. */
export function detectDisplayMode(win = typeof window === "undefined" ? undefined : window) {
  try {
    if (isStandalone(win)) return "standalone";
    return win?.matchMedia ? "browser" : "unknown";
  } catch {
    return "unknown";
  }
}

/** Device families the guide can show; the person may switch between them. */
export const guideDevices = ["ios", "android", "computer"];
export const computerBrowsers = ["safari", "chrome", "edge"];

/** Pick the guide that matches this device and browser. */
export function guideFor(platform = detectPlatform(), browser = detectBrowser()) {
  if (browser === "inapp") return { device: platform === "ios" ? "ios" : platform === "android" ? "android" : "computer", inApp: true, computerBrowser: "chrome", phoneBrowser: "default" };
  if (platform === "ios") return { device: "ios", inApp: false, computerBrowser: "safari", phoneBrowser: browser === "safari" ? "default" : "other" };
  if (platform === "android") return { device: "android", inApp: false, computerBrowser: "chrome", phoneBrowser: ["samsung", "firefox"].includes(browser) ? browser : "default" };
  const computerBrowser = platform === "mac" && browser === "safari" ? "safari" : browser === "edge" ? "edge" : "chrome";
  return { device: "computer", inApp: false, computerBrowser, phoneBrowser: "default", unsupported: browser === "firefox" };
}

/** Link pages (owner portal, report, checklist, offer) that must not install as the manager app. */
export const linkEntries = Object.freeze(["clientPortal", "clientReport", "publicChecklist", "publicOffer"]);

/**
 * Without a manifest, "Add to Home Screen" keeps the exact link, token included,
 * instead of the manager app's start URL.
 */
export function detachManagerManifest(entryName, doc = typeof document === "undefined" ? undefined : document) {
  if (!linkEntries.includes(entryName)) return false;
  const link = doc?.querySelector('link[rel="manifest"]');
  link?.remove();
  return Boolean(link);
}

/**
 * The installed app keeps its scale, like any app on a phone. A browser tab and the link
 * pages, which people may need to enlarge, are left alone.
 *
 * An iPhone needs both halves (measured on iOS 26.1). With the limit alone, a pinch that
 * starts on a button ends as a tap on it. Cancelling the gesture alone misses a pinch
 * right after a fast scroll, because the page is not told about it.
 */
export function holdAppScale(entryName, win = typeof window === "undefined" ? undefined : window) {
  if (!isStandalone(win) || linkEntries.includes(entryName)) return false;
  const { userAgent, maxTouchPoints } = win.navigator;
  const viewport = win.document.querySelector('meta[name="viewport"]');
  if (!viewport || !["ios", "android"].includes(detectPlatform(userAgent, maxTouchPoints || 0))) return false;
  viewport.content += ", maximum-scale=1, user-scalable=no";
  win.document.addEventListener("gesturestart", (event) => event.preventDefault(), { passive: false });
  return true;
}
