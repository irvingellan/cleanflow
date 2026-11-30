import { appBuildId } from "../../buildInfo.js";
import { appVersion } from "../../appVersion.js";

export const runtimeErrorStorageKey = "cleanflow.runtime-errors.diagnostics";
export const maxRuntimeErrors = 20;

const dedupeWindowMs = 2000;
const maxMessageLength = 160;
const maxLocationLength = 80;
const maxErrorNameLength = 48;

const VALID_SOURCES = new Set(["react_boundary", "window_error", "unhandled_rejection"]);
const VALID_ENTRIES = new Set([
  "manager",
  "cleanerHub",
  "publicOffer",
  "publicChecklist",
  "clientPortal",
  "clientReport",
  "checklistPreview",
  "unknown",
]);

function safeBuildId() {
  try {
    return typeof appBuildId === "string" && appBuildId.trim() ? appBuildId.trim() : "unknown";
  } catch {
    return "unknown";
  }
}

function safeAppVersion() {
  try {
    return typeof appVersion === "string" && appVersion.trim() ? appVersion.trim() : "unknown";
  } catch {
    return "unknown";
  }
}

function sanitizeErrorName(error, fallback = "Error") {
  const rawName = typeof error?.name === "string" ? error.name.trim() : "";
  const cleaned = rawName.replace(/[^A-Za-z0-9_.-]/g, "");
  return (cleaned || fallback).slice(0, maxErrorNameLength);
}

/**
 * Redacts URLs, query parameters, emails, phone numbers, and long token-like
 * strings before collapsing whitespace and truncating to 160 chars.
 */
export function sanitizeErrorMessage(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/([?&](?:t|token|code|key|sig|signature|email|phone)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email]")
    .replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, "[phone]")
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, "[token]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, maxMessageLength);
}

/**
 * Extracts only the asset basename and line:col from a JS stack trace or filename.
 */
export function extractSafeLocation(stack) {
  if (typeof stack !== "string" || !stack) return "";
  const lines = stack.split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/([^/\\?#:\s()<>"]+\.(?:m?[jt]sx?))(?:\?[^:\s)]*)?:(\d+)(?::(\d+))?/i);
    if (match) {
      const [, basename, lineNumber, columnNumber] = match;
      const formatted = columnNumber ? `${basename}:${lineNumber}:${columnNumber}` : `${basename}:${lineNumber}`;
      return formatted.slice(0, maxLocationLength);
    }
  }
  return "";
}

/**
 * Extracts the first valid React component name from a React componentStack.
 */
export function extractComponentName(componentStack) {
  if (typeof componentStack !== "string" || !componentStack) return "";
  const lines = componentStack.split(/\r?\n/);
  let fallback = "";
  for (const line of lines) {
    const match = line.match(/^\s*at\s+([A-Za-z_][A-Za-z0-9_]{0,47})\b/);
    if (!match) continue;
    const name = match[1];
    if (!fallback) fallback = name;
    if (name !== "RuntimeErrorBoundary") return name;
  }
  return fallback;
}

/**
 * Computes a deterministic 32-bit FNV-1a diagnostic fingerprint (`CF-XXXXXXXX`).
 */
export function computeErrorFingerprint({
  buildId = "unknown",
  entry = "unknown",
  errorName = "Error",
  location = "",
  message = "",
} = {}) {
  const payload = [buildId, entry, errorName, location, message].join("|");
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `CF-${(hash >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

export function classifyEnvironment(env = globalThis) {
  const ua = typeof env?.navigator?.userAgent === "string" ? env.navigator.userAgent : "";
  const maxTouchPoints = Number(env?.navigator?.maxTouchPoints) || 0;

  let platform = "other";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1)) {
    platform = "ios";
  } else if (/Android/i.test(ua)) {
    platform = "android";
  } else if (/Windows/i.test(ua)) {
    platform = "windows";
  } else if (/Mac/i.test(ua)) {
    platform = "macos";
  } else if (/Linux/i.test(ua)) {
    platform = "linux";
  }

  let browser = "other";
  if (/Edg\//i.test(ua)) {
    browser = "edge";
  } else if (/Firefox\/|FxiOS\//i.test(ua)) {
    browser = "firefox";
  } else if (/Chrome\/|CriOS\/|Chromium\//i.test(ua)) {
    browser = "chrome";
  } else if (/Safari\//i.test(ua)) {
    browser = "safari";
  }

  let screenWidth = 0;
  try {
    screenWidth = Number(env?.innerWidth || env?.screen?.width) || 0;
  } catch {
    screenWidth = 0;
  }

  const deviceClass = (
    platform === "ios"
    || platform === "android"
    || /Mobi|Mobile/i.test(ua)
    || (maxTouchPoints > 0 && screenWidth > 0 && screenWidth < 900)
  ) ? "mobile" : "desktop";

  let standalone = false;
  try {
    standalone = Boolean(
      env?.matchMedia?.("(display-mode: standalone)")?.matches
      || env?.navigator?.standalone === true,
    );
  } catch {
    standalone = false;
  }

  return { browser, platform, deviceClass, standalone };
}

function normalizeEntry(entry) {
  return typeof entry === "string" && VALID_ENTRIES.has(entry) ? entry : "unknown";
}

function normalizeSource(source) {
  return typeof source === "string" && VALID_SOURCES.has(source) ? source : "window_error";
}

function extractRawMessage(error, fallbackMessage) {
  if (typeof fallbackMessage === "string" && fallbackMessage.trim()) return fallbackMessage;
  if (typeof error === "string") return error;
  if (error && typeof error.message === "string") return error.message;
  if (error && typeof error.reason === "string") return error.reason;
  return "";
}

/**
 * Produces a strictly allowlisted, PII-free runtime error object.
 */
export function sanitizeRuntimeError(input = {}, env = globalThis) {
  const source = normalizeSource(input?.source);
  const entry = normalizeEntry(input?.entry);
  const error = input?.error;
  const fallbackName = source === "unhandled_rejection" ? "UnhandledRejection" : "Error";
  const errorName = sanitizeErrorName(error, fallbackName);
  const message = sanitizeErrorMessage(extractRawMessage(error, input?.message));

  const fallbackLocationInput = input?.filename && input?.lineno
    ? `${input.filename}:${input.lineno}${input.colno ? `:${input.colno}` : ""}`
    : "";
  const location = extractSafeLocation(
    (typeof error?.stack === "string" && error.stack)
      || (typeof input?.stack === "string" && input.stack)
      || fallbackLocationInput,
  );
  const component = extractComponentName(input?.componentStack);
  const buildId = safeBuildId();
  const version = safeAppVersion();
  const timestamp = Number.isFinite(input?.timestamp) ? input.timestamp : Date.now();
  const { browser, platform, deviceClass, standalone } = classifyEnvironment(env);
  const id = computeErrorFingerprint({ buildId, entry, errorName, location, message });

  return {
    id,
    source,
    entry,
    errorName,
    message,
    ...(location ? { location } : {}),
    ...(component ? { component } : {}),
    buildId,
    appVersion: version,
    timestamp,
    browser,
    platform,
    deviceClass,
    standalone,
  };
}

export function readRuntimeErrors(storage = globalThis?.sessionStorage) {
  try {
    const raw = storage?.getItem?.(runtimeErrorStorageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item === "object" && typeof item.id === "string");
  } catch {
    return [];
  }
}

export function recordRuntimeError(input = {}, env = globalThis) {
  const sanitized = sanitizeRuntimeError(input, env);
  try {
    const storage = env?.sessionStorage;
    const existing = readRuntimeErrors(storage);
    const previous = existing[existing.length - 1];
    if (
      previous
      && previous.id === sanitized.id
      && Number.isFinite(previous.timestamp)
      && (sanitized.timestamp - previous.timestamp) < dedupeWindowMs
    ) {
      return previous;
    }
    const next = [...existing, sanitized].slice(-maxRuntimeErrors);
    storage?.setItem?.(runtimeErrorStorageKey, JSON.stringify(next));
  } catch {
    // Ignore storage failures (private mode / quota exceeded) so capture never throws.
  }
  return sanitized;
}

/**
 * Formats a compact, WhatsApp-safe plain-text diagnostic block. The message line is redacted.
 */
export function formatRuntimeErrorReport(entry) {
  const safe = entry && typeof entry === "object" ? entry : sanitizeRuntimeError({});
  const buildId = safe.buildId || "unknown";
  const version = safe.appVersion || "unknown";
  const versionSuffix = version.startsWith("v") ? version : `v${version}`;
  const locationPart = safe.location ? ` @ ${safe.location}` : "";
  const componentPart = safe.component ? ` in ${safe.component}` : "";
  const standalonePart = safe.standalone ? ", standalone" : "";

  return [
    `CleanFlow Error: ${safe.id || "CF-00000000"}`,
    `Build: ${buildId} (${versionSuffix}) | Entry: ${safe.entry || "unknown"}`,
    `Error: ${safe.errorName || "Error"}${componentPart}${locationPart}`,
    `Device: ${safe.platform || "other"}/${safe.browser || "other"} (${safe.deviceClass || "desktop"}${standalonePart})`,
    // Production names are minified, so the redacted message is what tells errors apart.
    ...(safe.message ? [`Message: ${sanitizeErrorMessage(safe.message)}`] : []),
  ].join("\n");
}

/**
 * Installs window `error` and `unhandledrejection` listeners plus a read-only
 * `window.__cleanflowRuntimeErrors` helper. Returns an uninstall cleanup function.
 */
export function installGlobalRuntimeErrorCapture({
  getEntry = () => "unknown",
  target = globalThis,
} = {}) {
  if (typeof target?.addEventListener !== "function") {
    return () => {};
  }

  const safeGetEntry = () => {
    try {
      return normalizeEntry(getEntry());
    } catch {
      return "unknown";
    }
  };

  const handleWindowError = (event) => {
    if (!event) return;
    // Ignore asset/resource loading errors from DOM elements like <img> or <script>.
    if (event.target && event.target !== target) return;
    const msg = typeof event.message === "string" ? event.message : "";
    if (msg.startsWith("ResizeObserver loop")) return;
    recordRuntimeError({
      source: "window_error",
      error: event.error,
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      entry: safeGetEntry(),
    }, target);
  };

  const handleUnhandledRejection = (event) => {
    recordRuntimeError({
      source: "unhandled_rejection",
      error: event?.reason,
      entry: safeGetEntry(),
    }, target);
  };

  target.addEventListener("error", handleWindowError);
  target.addEventListener("unhandledrejection", handleUnhandledRejection);

  try {
    target.__cleanflowRuntimeErrors = {
      list: () => readRuntimeErrors(target?.sessionStorage),
      formatLatest: () => {
        const items = readRuntimeErrors(target?.sessionStorage);
        return items.length ? formatRuntimeErrorReport(items[items.length - 1]) : "";
      },
    };
  } catch {
    // Ignore if target does not allow property assignment.
  }

  return () => {
    try {
      target.removeEventListener?.("error", handleWindowError);
      target.removeEventListener?.("unhandledrejection", handleUnhandledRejection);
    } catch {
      // Ignore cleanup errors.
    }
  };
}
