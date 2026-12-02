// One place that remembers whether the browser offers its own install dialog.
// `beforeinstallprompt` can fire before the lazy entry chunk mounts, so
// `captureInstallPrompt()` runs from main.jsx and keeps the event until a screen asks.
import { useEffect, useState } from "react";

let deferredPrompt = null;
let installedThisSession = false;
let started = false;
const listeners = new Set();

function notify() {
  listeners.forEach((listener) => listener());
}

/** Start listening as early as possible. Safe to call more than once. */
export function captureInstallPrompt(win = typeof window === "undefined" ? undefined : window) {
  if (started || !win?.addEventListener) return;
  started = true;
  win.addEventListener("beforeinstallprompt", (event) => {
    // Keep the browser's mini-infobar quiet; CleanFlow decides when to ask.
    event.preventDefault();
    deferredPrompt = event;
    notify();
  });
  win.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installedThisSession = true;
    notify();
  });
}

/** Test hook: forget everything captured so far. */
export function resetInstallPromptForTests() {
  deferredPrompt = null;
  installedThisSession = false;
  started = false;
  listeners.clear();
}

/** The site-initiated install API (Chrome and Edge 158+ on computers). */
function webInstallApi(nav = typeof navigator === "undefined" ? undefined : navigator) {
  return typeof nav?.install === "function" ? nav.install.bind(nav) : null;
}

export function installSnapshot() {
  return {
    canPrompt: Boolean(deferredPrompt) || Boolean(webInstallApi()),
    installedThisSession,
  };
}

/**
 * Open the browser's own install dialog. The person always confirms there.
 * @returns {Promise<"accepted"|"dismissed"|"unavailable">}
 */
export async function promptInstall() {
  const event = deferredPrompt;
  if (event) {
    try {
      await event.prompt();
      const choice = await event.userChoice;
      // A prompt event can be used once; the browser fires a new one if it may ask again.
      deferredPrompt = null;
      if (choice?.outcome === "accepted") installedThisSession = true;
      notify();
      return choice?.outcome === "accepted" ? "accepted" : "dismissed";
    } catch {
      deferredPrompt = null;
      notify();
      return "unavailable";
    }
  }
  const install = webInstallApi();
  if (install) {
    try {
      await install();
      installedThisSession = true;
      notify();
      return "accepted";
    } catch (error) {
      return error?.name === "AbortError" ? "dismissed" : "unavailable";
    }
  }
  return "unavailable";
}

/** True when Chrome reports this same-scope app as already installed (Android 84+, computers 140+). */
export async function installedRelatedApp(nav = typeof navigator === "undefined" ? undefined : navigator) {
  try {
    if (typeof nav?.getInstalledRelatedApps !== "function") return false;
    const apps = await nav.getInstalledRelatedApps();
    return Array.isArray(apps) && apps.length > 0;
  } catch {
    return false;
  }
}

/** React view of the capture above, plus the related-apps check. */
export function useInstallPrompt() {
  const [snapshot, setSnapshot] = useState(installSnapshot);
  const [installedElsewhere, setInstalledElsewhere] = useState(false);
  useEffect(() => {
    captureInstallPrompt();
    const update = () => setSnapshot(installSnapshot());
    listeners.add(update);
    update();
    let live = true;
    installedRelatedApp().then((installed) => { if (live && installed) setInstalledElsewhere(true); });
    return () => { live = false; listeners.delete(update); };
  }, []);
  return {
    canPrompt: snapshot.canPrompt,
    installed: snapshot.installedThisSession || installedElsewhere,
    prompt: promptInstall,
  };
}
