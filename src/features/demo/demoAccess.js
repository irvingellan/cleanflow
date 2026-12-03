import { defaultOrganizationId, isOrganizationId } from "../../services/organization/currentOrganization.js";

/**
 * The public demonstration login, configured at build time. Without all three
 * values, or when they point at the default organization, there is no demo:
 * nothing is shown and nothing is filled in.
 */
export function demoAccess(env = import.meta.env) {
  const email = String(env?.VITE_DEMO_LOGIN_EMAIL || "").trim();
  const password = String(env?.VITE_DEMO_LOGIN_PASSWORD || "");
  const organizationId = String(env?.VITE_DEMO_ORGANIZATION_ID || "").trim();
  if (!email || !password || !isOrganizationId(organizationId) || organizationId === defaultOrganizationId) return null;
  return { email, password, organizationId };
}

/** The demo login is offered only on its own entry page, never on the normal sign-in. */
export function isDemoEntryPath(pathname = window.location.pathname) {
  return pathname.replace(/\/+$/, "") === "/demo";
}

/** True when the signed-in company is the demonstration company. */
export function isDemoOrganization(organizationId, access = demoAccess()) {
  return Boolean(access) && organizationId === access.organizationId;
}
