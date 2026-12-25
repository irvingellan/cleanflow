import { isStandalone } from "./installEnvironment.js";

// The clock's strip, in points, by the height of the screen. The page starts under it.
const clockStrips = { 568: 20, 667: 20, 736: 20, 812: 47, 844: 47, 852: 59, 896: 46, 912: 68, 926: 47, 932: 59 };
const newestClockStrip = 62;
const markSize = 88;

/**
 * What an iPhone shows between the tap on the icon and the page. Without a picture, half a
 * second of empty white (measured on iOS 26.1). The black before it, while the icon grows, is
 * the system starting: with a picture it is gone too, but only when that process already runs.
 *
 * iOS copies the picture when the app goes to the Home Screen and never asks for it again, so
 * it is drawn on the visit before that, for this screen and this theme: no file per iPhone
 * model, and the next model works too.
 */
export function prepareHomeScreenPicture(win = window) {
  if (!/iPhone|iPod/.test(win.navigator.userAgent) || isStandalone(win)) return;
  const { document } = win;
  const opening = document.getElementById("cleanflow-startup");
  const mark = opening?.querySelector("[data-startup-mark]");
  if (!mark) return;
  const link = document.createElement("link");
  link.rel = "apple-touch-startup-image";
  let timer;
  // After the app has opened, or the theme has changed, and long before anyone reaches
  // "Add to Home Screen".
  function drawSoon() {
    win.clearTimeout(timer);
    timer = win.setTimeout(() => {
      try {
        link.href = picture(win, mark, win.getComputedStyle(opening).backgroundColor);
        document.head.append(link);
      } catch { /* the app opens as it did without a picture */ }
    }, 1_500);
  }
  drawSoon();
  new win.MutationObserver(drawSoon)
    .observe(document.documentElement, { attributeFilter: ["data-startup-theme"] });
}

function picture({ document, screen, devicePixelRatio: scale }, mark, color) {
  const canvas = document.createElement("canvas");
  canvas.width = screen.width * scale;
  canvas.height = screen.height * scale;
  const context = canvas.getContext("2d");
  context.fillStyle = color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  // Exactly where the page has it: startupShell.js measures the same way.
  const top = (clockStrips[screen.height] ?? newestClockStrip) + Math.round(screen.height * 0.465) - markSize / 2;
  context.drawImage(mark, ((screen.width - markSize) / 2) * scale, top * scale, markSize * scale, markSize * scale);
  // JPEG because it has no transparency: with a PNG, iOS keeps the background black while the
  // icon grows (measured on iOS 26.1).
  return canvas.toDataURL("image/jpeg", 0.95);
}
