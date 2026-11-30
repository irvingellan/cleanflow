import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeErrorFingerprint,
  extractComponentName,
  extractSafeLocation,
  formatRuntimeErrorReport,
  installGlobalRuntimeErrorCapture,
  maxRuntimeErrors,
  readRuntimeErrors,
  recordRuntimeError,
  runtimeErrorStorageKey,
  sanitizeErrorMessage,
  sanitizeRuntimeError,
} from "./runtimeErrorCapture.js";

function createFakeEnv({
  userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  standalone = false,
  storageThrows = false,
  initialRaw = null,
} = {}) {
  const store = new Map();
  if (initialRaw !== null) {
    store.set(runtimeErrorStorageKey, initialRaw);
  }
  const listeners = new Map();
  return {
    navigator: {
      userAgent,
      maxTouchPoints: 5,
      standalone,
    },
    innerWidth: 390,
    matchMedia: (query) => ({
      matches: query === "(display-mode: standalone)" ? standalone : false,
    }),
    sessionStorage: {
      getItem: (key) => {
        if (storageThrows) throw new Error("SecurityError");
        return store.has(key) ? store.get(key) : null;
      },
      setItem: (key, value) => {
        if (storageThrows) throw new Error("QuotaExceededError");
        store.set(key, value);
      },
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    dispatch: (type, event) => {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    listenerCount: (type) => listeners.get(type)?.size || 0,
  };
}

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runtimeErrorCapture", () => {
  it("contains zero Firebase imports so main bundle stays lean", () => {
    const source = readFileSync(path.resolve("src/features/telemetry/runtimeErrorCapture.js"), "utf8");
    expect(source).not.toMatch(/firebase/i);
    expect(source).not.toMatch(/managerPageLoadService/);
  });

  it("redacts URLs, query tokens, emails, phones, and long tokens and truncates to 160 chars", () => {
    const raw = [
      "Failed fetch https://example.com/offer/abc123?t=secretTokenValue",
      "or ?token=abc987&code=zzz",
      "for cleaner@example.com",
      "phone +1 (555) 123-4567",
      "hash aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "extra ".repeat(40),
    ].join(" ");

    const sanitized = sanitizeErrorMessage(raw);
    expect(sanitized.length).toBeLessThanOrEqual(160);
    expect(sanitized).not.toContain("https://example.com");
    expect(sanitized).not.toContain("secretTokenValue");
    expect(sanitized).not.toContain("abc987");
    expect(sanitized).not.toContain("cleaner@example.com");
    expect(sanitized).not.toContain("123-4567");
    expect(sanitized).not.toContain("aaaaaaaaaaaa");
    expect(sanitized).toContain("[url]");
    expect(sanitized).toContain("[email]");
    expect(sanitized).toContain("[phone]");
  });

  it("extracts only asset basename and line:col from stack traces", () => {
    const stack = [
      "TypeError: boom",
      "    at JobDetail (https://clean-flow.example.com/assets/JobDetail-Ab12cd.js?t=secret:412:18)",
      "    at App (/Users/dev/project/src/App.jsx:20:5)",
    ].join("\n");

    expect(extractSafeLocation(stack)).toBe("JobDetail-Ab12cd.js:412:18");
    expect(extractSafeLocation("no stack frames here")).toBe("");
  });

  it("extracts the failing React component name from componentStack", () => {
    const componentStack = [
      "    at RuntimeErrorBoundary (https://example.com/assets/main.js:1:1)",
      "    at CleanerAgendaCard (https://example.com/assets/CleanerHub-XyZ.js:12:4)",
      "    at Suspense",
    ].join("\n");

    expect(extractComponentName(componentStack)).toBe("CleanerAgendaCard");
  });

  it("computes deterministic CF-XXXXXXXX fingerprints and allowlists source and entry", () => {
    const idA = computeErrorFingerprint({
      buildId: "build-1",
      entry: "cleanerHub",
      errorName: "TypeError",
      location: "CleanerHub.js:10:2",
      message: "Cannot read property",
    });
    const idB = computeErrorFingerprint({
      buildId: "build-1",
      entry: "cleanerHub",
      errorName: "TypeError",
      location: "CleanerHub.js:10:2",
      message: "Cannot read property",
    });

    expect(idA).toMatch(/^CF-[0-9A-F]{8}$/);
    expect(idA).toBe(idB);

    const normalized = sanitizeRuntimeError({
      source: "injected_source",
      entry: "injected_entry",
      error: new TypeError("Contact user@example.com"),
    }, createFakeEnv({ standalone: true }));

    expect(normalized.source).toBe("window_error");
    expect(normalized.entry).toBe("unknown");
    expect(normalized.errorName).toBe("TypeError");
    expect(normalized.message).toBe("Contact [email]");
    expect(normalized.platform).toBe("ios");
    expect(normalized.browser).toBe("safari");
    expect(normalized.deviceClass).toBe("mobile");
    expect(normalized.standalone).toBe(true);
  });

  it("caps stored errors at 20 and deduplicates identical errors within 2s", () => {
    const env = createFakeEnv();
    const baseTime = 1_700_000_000_000;
    const repeatedError = new Error("Boom one");

    const first = recordRuntimeError({
      source: "react_boundary",
      entry: "manager",
      error: repeatedError,
      timestamp: baseTime,
    }, env);
    const duplicate = recordRuntimeError({
      source: "react_boundary",
      entry: "manager",
      error: repeatedError,
      timestamp: baseTime + 500,
    }, env);

    expect(duplicate).toEqual(first);
    expect(readRuntimeErrors(env.sessionStorage)).toHaveLength(1);

    for (let i = 0; i < 25; i += 1) {
      recordRuntimeError({
        source: "window_error",
        entry: "manager",
        error: new Error(`Error number ${i}`),
        timestamp: baseTime + 5000 + (i * 3000),
      }, env);
    }

    const stored = readRuntimeErrors(env.sessionStorage);
    expect(stored).toHaveLength(maxRuntimeErrors);
    expect(stored[0].message).toBe("Error number 5");
    expect(stored[stored.length - 1].message).toBe("Error number 24");
  });

  it("never throws when sessionStorage throws or contains corrupt JSON", () => {
    const throwingEnv = createFakeEnv({ storageThrows: true });
    expect(() => recordRuntimeError({
      source: "window_error",
      entry: "cleanerHub",
      error: new Error("Safe fallback"),
    }, throwingEnv)).not.toThrow();
    expect(readRuntimeErrors(throwingEnv.sessionStorage)).toEqual([]);

    const corruptEnv = createFakeEnv({ initialRaw: "{not-valid-json" });
    expect(readRuntimeErrors(corruptEnv.sessionStorage)).toEqual([]);
    const recorded = recordRuntimeError({
      source: "window_error",
      entry: "cleanerHub",
      error: new Error("Recovered buffer"),
    }, corruptEnv);
    expect(recorded.id).toMatch(/^CF-[0-9A-F]{8}$/);
    expect(readRuntimeErrors(corruptEnv.sessionStorage)).toHaveLength(1);
  });

  it("formats a compact WhatsApp-safe report with a redacted message", () => {
    const entry = sanitizeRuntimeError({
      source: "react_boundary",
      entry: "cleanerHub",
      error: Object.assign(new TypeError("Cannot read user@example.com"), {
        stack: "TypeError: err\n    at card (https://app.example.com/assets/Hub-123.js:88:4)",
      }),
      componentStack: "    at TodayView (https://app.example.com/assets/Hub-123.js:10:1)",
    }, createFakeEnv({ standalone: true }));

    const report = formatRuntimeErrorReport(entry);
    const lines = report.split("\n");
    expect(lines).toHaveLength(5);
    expect(lines[4]).toBe("Message: Cannot read [email]");
    expect(lines[0]).toMatch(/^CleanFlow Error: CF-[0-9A-F]{8}$/);
    expect(lines[1]).toContain("Entry: cleanerHub");
    expect(lines[2]).toBe("Error: TypeError in TodayView @ Hub-123.js:88:4");
    expect(lines[3]).toBe("Device: ios/safari (mobile, standalone)");
    expect(report).not.toContain("user@example.com");
  });

  it("captures window error and unhandledrejection while ignoring asset errors and ResizeObserver noise", () => {
    const env = createFakeEnv();
    const uninstall = installGlobalRuntimeErrorCapture({
      getEntry: () => "publicOffer",
      target: env,
    });

    // Ignored DOM element resource load failure (target !== window)
    env.dispatch("error", { target: { tagName: "IMG" }, message: "Image failed" });
    // Ignored benign ResizeObserver warning
    env.dispatch("error", { target: env, message: "ResizeObserver loop completed with undelivered notifications." });
    expect(env.__cleanflowRuntimeErrors.list()).toHaveLength(0);

    // Real window error falling back to filename:lineno:colno when error.stack is absent
    env.dispatch("error", {
      target: env,
      error: { name: "ReferenceError", message: "missingFn is not defined" },
      filename: "https://app.example.com/assets/Offer-99.js?t=secret",
      lineno: 14,
      colno: 9,
      message: "missingFn is not defined",
    });

    // Real unhandledrejection
    env.dispatch("unhandledrejection", {
      reason: new Error("Rejected for cleaner@example.com"),
    });

    const list = env.__cleanflowRuntimeErrors.list();
    expect(list).toHaveLength(2);
    expect(list[0].source).toBe("window_error");
    expect(list[0].entry).toBe("publicOffer");
    expect(list[0].location).toBe("Offer-99.js:14:9");
    expect(list[1].source).toBe("unhandled_rejection");
    expect(list[1].message).toBe("Rejected for [email]");
    expect(env.__cleanflowRuntimeErrors.formatLatest()).toContain(list[1].id);

    uninstall();
    expect(env.listenerCount("error")).toBe(0);
    expect(env.listenerCount("unhandledrejection")).toBe(0);
  });
});
