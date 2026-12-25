/* Inlined before the module graph, so it can report even a missing entry asset. */
(() => {
  const startedAt = performance.timeOrigin || Date.now();
  const budget = 15_000;
  const storageKey = "cleanflow.startup.diagnostics";
  const reloadKey = "cleanflow.startup.reloaded";
  const known = new Set([
    "html_ready", "script_error", "stylesheet_error", "entry_exception",
    "entry_timeout", "stylesheet_timeout", "stylesheet_ready", "react_mounted", "entry_ready",
    "render_error", "worker_registration_error",
    "online_recovery", "version_recovery", "asset_recovery", "manual_reload",
  ]);
  const script = document.currentScript;
  const buildPattern = /^(?:[a-f0-9]{40}|\d+\.\d+\.\d+-[\dT:.Z-]+)(?:-cleaner-push|-inbox-off)?$/;
  const buildId = buildPattern.test(script?.dataset.build) ? script.dataset.build : "";
  const route = script?.dataset.entry === "agenda" ? "agenda" : "manager_entry";
  const copy = {
    en: ["Opening CleanFlow…", "CleanFlow did not finish opening. Check your connection and try again.", "Try again"],
    pt: ["Abrindo o CleanFlow…", "O CleanFlow não terminou de abrir. Verifique sua conexão e tente novamente.", "Tentar novamente"],
    es: ["Abriendo CleanFlow…", "CleanFlow no terminó de abrir. Comprueba tu conexión y vuelve a intentarlo.", "Intentar de nuevo"],
  };
  let mounted = false;
  let reactMounted = false;
  let stylesReady = script?.dataset.requiresStyles !== "true";
  let failed = false;
  let sawOffline = navigator.onLine === false;
  let reconnected = false;
  let watchdog;
  let checkedAvailability = false;

  // The first paint already uses the person's theme (theme.js for links and the manager, the
  // cleaner's own choice in Minha agenda), so nobody in the dark sees a white page first.
  function startupTheme() {
    let saved;
    try {
      saved = localStorage.getItem(route === "agenda" ? "cleanflow.cleanerHub.theme" : "cleanflow-manager-theme");
    } catch { /* storage is optional */ }
    if (saved === "light" || saved === "dark") return saved;
    if (route === "agenda" && saved !== "auto") return "light";
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  document.documentElement.dataset.startupTheme = startupTheme();

  // An installed iPhone app first gets a page as tall as the screen, and only then loses the
  // clock's strip. Measured from the top, the mark does not move with that, and it meets the
  // picture iOS shows before the page (install/homeScreenPicture.js): its middle at 46.5% of
  // the screen, less half the mark and the padding.
  if (navigator.standalone && /iPhone|iPod/.test(navigator.userAgent)) {
    document.documentElement.style.setProperty("--cf-opening-rise", `${Math.round(screen.height * 0.465) - 68}px`);
  }

  function record(stage) {
    try {
      let stored;
      try { stored = JSON.parse(sessionStorage.getItem(storageKey) || "[]"); } catch { /* start a fresh ring */ }
      const clean = (Array.isArray(stored) ? stored : []).slice(-19)
        .filter((entry) => known.has(entry?.stage) && ["manager_entry", "agenda"].includes(entry.entry)
          && Number.isInteger(entry.durationMs) && entry.durationMs >= 0 && entry.durationMs <= 600_000
          && Number.isInteger(entry.navigationSecond))
        .map((entry) => ({
          stage: entry.stage, durationMs: entry.durationMs, navigationSecond: entry.navigationSecond,
          entry: entry.entry, buildId: buildPattern.test(entry.buildId) ? entry.buildId : "",
        }));
      clean.push({
        stage, entry: route, buildId, navigationSecond: Math.round(startedAt / 1000),
        durationMs: Math.min(600_000, Math.max(0, Math.round(Date.now() - startedAt))),
      });
      sessionStorage.setItem(storageKey, JSON.stringify(clean));
    } catch {
      // Diagnostics must not interfere with opening the app (including private browsing).
    }
  }

  function shell() {
    return document.getElementById("cleanflow-startup");
  }

  function apply() {
    const panel = shell();
    const pending = panel?.querySelector("[data-startup-pending]");
    const alert = panel?.querySelector("[data-startup-alert]");
    const retry = panel?.querySelector("[data-startup-retry]");
    if (!pending || !alert || !retry) return false;
    const root = document.getElementById("root");
    if (root) root.hidden = !mounted;
    let language;
    try { language = localStorage.getItem("cleanflow-language"); } catch { /* storage is optional */ }
    if (!Object.hasOwn(copy, language)) language = navigator.language?.split("-")[0];
    const messages = Object.hasOwn(copy, language) ? copy[language] : copy[route === "agenda" ? "pt" : "en"];
    panel.hidden = mounted && !failed;
    pending.textContent = messages[0];
    alert.textContent = messages[1];
    retry.textContent = messages[2];
    pending.hidden = failed;
    alert.hidden = !failed;
    retry.hidden = !failed;
    return true;
  }

  function mayReload() {
    // Only known entry routes, before React has handled any user action.
    return !mounted && failed && navigator.onLine !== false
      && !location.search && ["/", "/agenda", "/agenda/", "/agenda.html"].includes(location.pathname);
  }

  function reloadOnce(stage) {
    if (!mayReload()) return;
    try {
      if (sessionStorage.getItem(reloadKey)) return;
      sessionStorage.setItem(reloadKey, "1");
    } catch { return; }
    record(stage);
    location.reload();
  }

  function retryOnline() {
    if (reconnected) reloadOnce("online_recovery");
  }

  async function checkAvailability(source) {
    if (checkedAvailability || !buildId || !mayReload()) return;
    checkedAvailability = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2_500);
    const options = {
      cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
      redirect: "error", signal: controller.signal,
    };
    try {
      const response = await fetch("/version.json", options);
      if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
        const version = await response.json();
        const deployed = version?.deploymentId || version?.buildId;
        if (!controller.signal.aborted && buildPattern.test(deployed) && deployed !== buildId) {
          reloadOnce("version_recovery");
          return;
        }
      }

      const asset = new URL(source, location.href);
      if (asset.origin !== location.origin || asset.search || asset.hash
        || !/^\/assets\/[\w-]+\.(?:js|css)$/.test(asset.pathname)) return;
      const available = await fetch(asset.pathname, { ...options, method: "HEAD" });
      const mime = available.headers.get("content-type") || "";
      const correctMime = asset.pathname.endsWith(".css")
        ? /^text\/css\b/i.test(mime) : /^(?:text|application)\/(?:javascript|ecmascript)\b/i.test(mime);
      if (!controller.signal.aborted && available.ok && correctMime) {
        reloadOnce("asset_recovery");
      }
    } catch {
      // A failed probe does not prevent the visible recovery state.
    } finally {
      clearTimeout(timer);
    }
  }

  function fail(stage, source) {
    record(stage);
    failed = true;
    apply();
    retryOnline();
    if (source) void checkAvailability(source);
  }

  function expire(force) {
    if (!mounted && !failed && (force === true || Date.now() - startedAt >= budget)) {
      fail(reactMounted && !stylesReady ? "stylesheet_timeout" : "entry_timeout");
    }
  }

  function onError(event) {
    if (!mounted && event.target?.hasAttribute?.("data-startup-stylesheet")) {
      fail("stylesheet_error", event.target.href);
    } else if (!mounted && event.target?.tagName === "SCRIPT" && event.target.type === "module") {
      fail("script_error", event.target.src);
    } else if (!mounted && event.target === window && event instanceof ErrorEvent) {
      fail("entry_exception");
    }
  }

  function openWhenReady() {
    if (mounted || !reactMounted || !stylesReady) return;
    mounted = true;
    failed = false;
    clearTimeout(watchdog);
    try { sessionStorage.removeItem(reloadKey); } catch { /* storage is optional */ }
    record("entry_ready");
    apply();
  }

  function onStyleLoad(event) {
    if (stylesReady || !event.target?.hasAttribute?.("data-startup-stylesheet")) return;
    event.target.media = "all";
    stylesReady = true;
    record("stylesheet_ready");
    openWhenReady();
  }

  function acknowledgeLegacyWorker() {
    // The retained rollback worker can still reload pages that miss its
    // acknowledgement. Answer before Auth, React and CSS can block startup.
    try {
      const workers = navigator.serviceWorker;
      if (!workers) return;
      const acknowledge = (target) => {
        try { target?.postMessage({ type: "CLEANFLOW_UPDATE_CLIENT_READY" }); } catch { /* advisory */ }
      };
      workers.addEventListener("message", (event) => {
        if (event.data?.type === "CLEANFLOW_UPDATE_AVAILABLE") acknowledge(event.source);
      });
      workers.addEventListener("controllerchange", () => acknowledge(workers.controller));
      acknowledge(workers.controller);
    } catch {
      // Private or restricted contexts can deny access to the worker API.
    }
  }

  window.__cleanflowStartup = {
    mounted() {
      if (reactMounted) return;
      reactMounted = true;
      record("react_mounted");
      openWhenReady();
    },
    renderFailed: () => fail("render_error"),
    workerFailed: () => record("worker_registration_error"),
  };
  record("html_ready");
  acknowledgeLegacyWorker();
  watchdog = setTimeout(() => expire(true), budget);
  window.addEventListener("error", onError, true);
  document.addEventListener("load", onStyleLoad, true);
  window.addEventListener("pageshow", expire);
  window.addEventListener("offline", () => { if (!mounted) sawOffline = true; });
  window.addEventListener("online", () => {
    if (!sawOffline) return;
    reconnected = true;
    retryOnline();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") expire();
  });
  document.addEventListener("click", (event) => {
    if (event.target === shell()?.querySelector("[data-startup-retry]")) {
      record("manual_reload");
      location.reload();
    }
  });
  // A head asset can fail before the fallback arrives, and DOMContentLoaded
  // can wait on the module. Apply the current state as soon as controls exist.
  if (!apply()) {
    const observer = new MutationObserver(() => {
      if (apply()) observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
  }
})();
