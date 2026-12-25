import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { ThemeProvider } from "../../theme/theme.js";
import { defaultOrganizationId } from "../../services/organization/currentOrganization.js";
import { DemoCompanyBanner } from "./DemoAccess.jsx";
import { demoAccess, demoPhoneFrameName, demoPhoneMessages, isDemoEntryPath, isDemoOrganization, isDemoPhoneFrame } from "./demoAccess.js";
import { newAgendaNotices, noticeKey } from "./demoPhoneBridge.js";

vi.mock("../auth/authService.js", () => ({ signInWithEmail: vi.fn(() => new Promise(() => {})) }));
vi.mock("../auth/managerAccessDiagnostics.js", () => ({ recordManagerAccessDiagnostic: vi.fn() }));
const enterDemo = vi.fn();
vi.mock("./demoVisit.js", () => ({ signInAsDemoVisitor: (...args) => enterDemo(...args) }));
const { ManagerLogin } = await import("../auth/ManagerSignIn.jsx");
const { DemoPhoneDock } = await import("./DemoPhoneDock.jsx");

const env = { VITE_DEMO_ORGANIZATION_ID: "sample-demo-org" };
const access = demoAccess(env);
const withText = (node) => render(<ThemeProvider><TranslationProvider>{node}</TranslationProvider></ThemeProvider>);

describe("demo access", () => {
  it("exists only for a configured company that is not the default one", () => {
    expect(access).toEqual({ organizationId: "sample-demo-org" });
    expect(demoAccess({ VITE_DEMO_ORGANIZATION_ID: "" })).toBeNull();
    expect(demoAccess({ VITE_DEMO_ORGANIZATION_ID: defaultOrganizationId })).toBeNull();
    expect(demoAccess({ VITE_DEMO_ORGANIZATION_ID: "Not An Id!" })).toBeNull();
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

  it("offers an Enter button with no shared login on the demo sign-in", async () => {
    enterDemo.mockReset().mockRejectedValueOnce(new Error("busy")).mockResolvedValueOnce(undefined);
    withText(<ManagerLogin demo={access} />);
    const notice = screen.getByRole("complementary", { name: "Public demo" });
    expect(notice).not.toHaveTextContent("@");
    expect(screen.getByLabelText("Password")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Enter the demo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The demo did not open");
    fireEvent.click(screen.getByRole("button", { name: "Enter the demo" }));
    await waitFor(() => expect(enterDemo).toHaveBeenCalledTimes(2));
  });

  it("keeps the normal sign-in without any demo entry", () => {
    withText(<ManagerLogin demo={null} />);
    expect(screen.queryByText("Public demo")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enter the demo" })).not.toBeInTheDocument();
  });

  it("labels the demo company while it is open", () => {
    const { rerender } = withText(<DemoCompanyBanner visible />);
    expect(screen.getByRole("status")).toHaveTextContent("DEMO · SAMPLE DATA");
    rerender(<ThemeProvider><TranslationProvider><DemoCompanyBanner visible={false} /></TranslationProvider></ThemeProvider>);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("demo phone", () => {
  const frame = (overrides = {}) => {
    const parent = { location: { origin: "https://app.example" } };
    return { name: demoPhoneFrameName, parent, location: { origin: "https://app.example" }, ...overrides };
  };

  it("is the demo phone only as the named frame of a same-origin page in a demo build", () => {
    expect(isDemoPhoneFrame(frame(), access)).toBe(true);
    expect(isDemoPhoneFrame(frame(), null)).toBe(false);
    expect(isDemoPhoneFrame(frame(), demoAccess({}))).toBe(false);
    expect(isDemoPhoneFrame(frame({ name: "other" }), access)).toBe(false);
    const top = frame();
    top.parent = top;
    expect(isDemoPhoneFrame(top, access)).toBe(false);
    expect(isDemoPhoneFrame(frame({ parent: { get location() { throw new Error("cross-origin"); } } }), access)).toBe(false);
    expect(isDemoPhoneFrame(frame({ parent: { location: { origin: "https://elsewhere.example" } } }), access)).toBe(false);
  });

  it("announces only offers and services that appear after the first agenda", () => {
    const first = [
      { kind: "ASSIGNED", jobId: "a", propertyName: "Maple" },
      { kind: "OFFER", jobId: "b", offerStatus: "PENDING", propertyName: "Birch" },
    ];
    const known = new Set(first.map(noticeKey).filter(Boolean));
    expect(newAgendaNotices(known, first)).toEqual([]);
    const next = [...first,
      { kind: "OFFER", jobId: "c", offerStatus: "PENDING", propertyName: "Cedar", scheduledDate: "2026-12-04" },
      { kind: "OFFER", jobId: "d", offerStatus: "ALREADY_TAKEN", propertyName: "Dogwood" },
      { kind: "ASSIGNED", jobId: "e", propertyName: "Elm" }];
    expect(newAgendaNotices(known, next).map((notice) => [notice.kind, notice.propertyName]))
      .toEqual([["OFFER", "Cedar"], ["ASSIGNED", "Elm"]]);
  });

  it("hands its own frame a session, ignores other windows, and shows notifications as simulated", async () => {
    const service = { startCleanerSession: vi.fn(async () => ({ token: "synthetic-token", ownerClientId: "client-1" })), issueOwnerLink: vi.fn() };
    const { container, unmount } = withText(<DemoPhoneDock service={service} />);
    expect(document.body).toHaveClass("has-demo-phone");
    const phone = container.querySelector(`iframe[name="${demoPhoneFrameName}"]`);
    const post = vi.spyOn(phone.contentWindow, "postMessage");

    // A message from another window, or another origin, is ignored.
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: window.location.origin, data: { type: demoPhoneMessages.needSession } }));
      window.dispatchEvent(new MessageEvent("message", { source: phone.contentWindow, origin: "https://elsewhere.example", data: { type: demoPhoneMessages.needSession } }));
    });
    expect(service.startCleanerSession).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { source: phone.contentWindow, origin: window.location.origin, data: { type: demoPhoneMessages.needSession } }));
    });
    await waitFor(() => expect(post).toHaveBeenCalledWith({ type: demoPhoneMessages.session, token: "synthetic-token" }, window.location.origin));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        source: phone.contentWindow, origin: window.location.origin,
        data: { type: demoPhoneMessages.notice, notice: { key: "OFFER:c", kind: "OFFER", propertyName: "Cedar" } },
      }));
    });
    expect(screen.getByText("New job offered: Cedar")).toBeInTheDocument();
    expect(screen.getByText(/Simulated notification/)).toBeInTheDocument();
    unmount();
    expect(document.body).not.toHaveClass("has-demo-phone");
  });

  it("switches to the property owner's portal with a fresh link", async () => {
    const service = { startCleanerSession: vi.fn(async () => ({ token: "t", ownerClientId: "client-1" })), issueOwnerLink: vi.fn(async () => "owner-token") };
    const { container } = withText(<DemoPhoneDock service={service} />);
    fireEvent.click(screen.getByRole("button", { name: "Property owner" }));
    await waitFor(() => expect(container.querySelector('iframe[src="/portal?t=owner-token"]')).not.toBeNull());
    expect(service.issueOwnerLink).toHaveBeenCalledWith("client-1");
    expect(container.querySelector(`iframe[name="${demoPhoneFrameName}"]`)).toHaveAttribute("hidden");
    fireEvent.click(screen.getByRole("button", { name: "Cleaner" }));
    expect(container.querySelector(`iframe[name="${demoPhoneFrameName}"]`)).not.toHaveAttribute("hidden");
  });
});
