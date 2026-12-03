import { defaultOrganizationId, isOrganizationId } from "../../services/organization/currentOrganization.js";

/**
 * The public demonstration company, configured at build time. Without it, or
 * when it points at the default organization, there is no demo: /demo is the
 * normal sign-in, and no demo control is ever shown.
 */
export function demoAccess(env = import.meta.env) {
  const organizationId = String(env?.VITE_DEMO_ORGANIZATION_ID || "").trim();
  if (!isOrganizationId(organizationId) || organizationId === defaultOrganizationId) return null;
  return { organizationId };
}

/** The demo entry is offered only on its own page, never on the normal sign-in. */
export function isDemoEntryPath(pathname = window.location.pathname) {
  return pathname.replace(/\/+$/, "") === "/demo";
}

/** True when the signed-in company is the demonstration company. */
export function isDemoOrganization(organizationId, access = demoAccess()) {
  return Boolean(access) && organizationId === access.organizationId;
}

/**
 * The cleaner phone drawn beside the demo manager screen is the real Hub in a
 * frame with this name. The name survives the frame's own navigations (to the
 * checklist and back), and nothing else in the app sets it.
 */
export const demoPhoneFrameName = "demo-cleaner-phone";
export const demoPhoneMessages = Object.freeze({
  needSession: "demo-cleaner-phone:need-session",
  session: "demo-cleaner-phone:session",
  sessionFailed: "demo-cleaner-phone:session-failed",
  notice: "demo-cleaner-phone:notice",
});

/** True only inside the demo phone frame of a same-origin demo manager page. */
export function isDemoPhoneFrame(win = globalThis.window, access = demoAccess()) {
  if (!access || !win || win.name !== demoPhoneFrameName || win.parent === win) return false;
  try {
    return win.parent.location.origin === win.location.origin;
  } catch {
    return false;
  }
}
