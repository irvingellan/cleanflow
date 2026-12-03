// The steps each device and browser needs. A step names the animated scene to draw
// and the copy keys to read; the scenes live in InstallScene.jsx.

const ios = [
  { scene: "ios-more", text: "ios.1", hint: "ios.1.hint" },
  { scene: "ios-share", text: "ios.2", hint: "ios.2.hint" },
  { scene: "ios-confirm", text: "ios.3" },
  { scene: "phone-home", text: "ios.4" },
];

const android = {
  default: [
    { scene: "android-menu", text: "android.1" },
    { scene: "android-sheet", text: "android.2" },
    { scene: "android-confirm", text: "android.3" },
    { scene: "phone-home", text: "android.4" },
  ],
  samsung: [
    { scene: "samsung-menu", text: "android.1.samsung" },
    { scene: "samsung-sheet", text: "android.2.samsung" },
    { scene: "android-confirm", text: "android.3" },
    { scene: "phone-home", text: "android.4" },
  ],
};

const computer = {
  safari: [
    { scene: "mac-menu", text: "safari.1", hint: "safari.1.hint" },
    { scene: "mac-file", text: "safari.2" },
    { scene: "mac-confirm", text: "safari.3" },
    { scene: "mac-dock", text: "safari.4" },
  ],
  chrome: [
    { scene: "desk-icon", text: "chrome.1", hint: "chrome.1.hint" },
    { scene: "desk-confirm", text: "desktop.2" },
    { scene: "desk-window", text: "desktop.3" },
  ],
  edge: [
    { scene: "desk-icon", text: "edge.1", hint: "edge.1.hint" },
    { scene: "desk-confirm", text: "desktop.2" },
    { scene: "desk-window", text: "desktop.3" },
  ],
};

const inApp = [
  { scene: "inapp-menu", text: "inapp.1" },
  { scene: "inapp-open", text: "inapp.2" },
];

/**
 * @param {{ device: "ios"|"android"|"computer", computerBrowser?: string, phoneBrowser?: string, inApp?: boolean }} target
 */
export function stepsFor({ device, computerBrowser = "chrome", phoneBrowser = "default", inApp: embedded = false }) {
  const base = device === "ios" ? ios
    : device === "android" ? (android[phoneBrowser] || android.default)
      : (computer[computerBrowser] || computer.chrome);
  return embedded && device !== "computer" ? [...inApp, ...base] : base;
}
