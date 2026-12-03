import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { defaultOrganizationId } from "../../services/organization/currentOrganization.js";
import { DemoCompanyBanner } from "./DemoAccess.jsx";
import { demoAccess, isDemoEntryPath, isDemoOrganization } from "./demoAccess.js";

vi.mock("../auth/authService.js", () => ({ signInWithEmail: vi.fn(() => new Promise(() => {})) }));
vi.mock("../auth/managerAccessDiagnostics.js", () => ({ recordManagerAccessDiagnostic: vi.fn() }));
const { ManagerLogin } = await import("../auth/ManagerSignIn.jsx");

const env = {
  VITE_DEMO_LOGIN_EMAIL: "manager@sample.example.com",
  VITE_DEMO_LOGIN_PASSWORD: "synthetic-demo-password",
  VITE_DEMO_ORGANIZATION_ID: "sample-demo-org",
};
const access = demoAccess(env);

describe("demo access", () => {
  it("exists only with all three values and never for the default company", () => {
    expect(access).toEqual({ email: env.VITE_DEMO_LOGIN_EMAIL, password: env.VITE_DEMO_LOGIN_PASSWORD, organizationId: "sample-demo-org" });
    for (const name of Object.keys(env)) expect(demoAccess({ ...env, [name]: "" })).toBeNull();
    expect(demoAccess({ ...env, VITE_DEMO_ORGANIZATION_ID: defaultOrganizationId })).toBeNull();
    expect(demoAccess({ ...env, VITE_DEMO_ORGANIZATION_ID: "Not An Id!" })).toBeNull();
    expect(demoAccess({})).toBeNull();
  });

  it("is offered only on /demo", () => {
    expect(isDemoEntryPath("/demo")).toBe(true);
    expect(isDemoEntryPath("/demo/")).toBe(true);
    expect(isDemoEntryPath("/")).toBe(false);
    expect(isDemoEntryPath("/demo/other")).toBe(false);
  });

  it("marks only the demo company", () => {
    expect(isDemoOrganization("sample-demo-org", access)).toBe(true);
    expect(isDemoOrganization(defaultOrganizationId, access)).toBe(false);
    expect(isDemoOrganization("sample-demo-org", null)).toBe(false);
  });

  it("shows the test login on the demo sign-in and fills the form", () => {
    render(<TranslationProvider><ManagerLogin demo={access} /></TranslationProvider>);
    expect(screen.getByRole("complementary", { name: "Public demo" })).toHaveTextContent(env.VITE_DEMO_LOGIN_EMAIL);
    fireEvent.click(screen.getByRole("button", { name: "Use demo login" }));
    expect(screen.getByLabelText("Email")).toHaveValue(env.VITE_DEMO_LOGIN_EMAIL);
    expect(screen.getByLabelText("Password")).toHaveValue(env.VITE_DEMO_LOGIN_PASSWORD);
  });

  it("keeps the normal sign-in without any demo notice", () => {
    render(<TranslationProvider><ManagerLogin demo={null} /></TranslationProvider>);
    expect(screen.queryByText("Public demo")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("");
  });

  it("labels the demo company while it is open", () => {
    const { rerender } = render(<TranslationProvider><DemoCompanyBanner visible /></TranslationProvider>);
    expect(screen.getByRole("status")).toHaveTextContent("DEMO · SAMPLE DATA");
    rerender(<TranslationProvider><DemoCompanyBanner visible={false} /></TranslationProvider>);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
