import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messages, translateInLanguage, TranslationProvider, useTranslation } from "../../i18n/translations.js";
import { NotificationControl } from "./NotificationControl.jsx";

const notificationService = vi.hoisted(() => ({
  enablePushNotifications: vi.fn(),
  refreshPushNotifications: vi.fn(),
  getPushChannelDiagnostics: vi.fn(),
  testCurrentDeviceNotifications: vi.fn(),
  getCachedFcmRegistrationState: vi.fn(),
}));

vi.mock("./notificationService.js", () => notificationService);
const healthReporter = vi.hoisted(() => ({ reportCurrentManagerNotificationHealth: vi.fn() }));
vi.mock("./notificationHealthReporter.js", () => healthReporter);

const mount = (userId = "manager-uid") => render(<TranslationProvider><NotificationControl userId={userId} /></TranslationProvider>);
function LanguageSwitch() {
  const { setLanguage } = useTranslation();
  return <button type="button" onClick={() => setLanguage("pt")}>Português</button>;
}

describe("NotificationControl", () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  beforeEach(() => {
    vi.clearAllMocks();
    notificationService.refreshPushNotifications.mockResolvedValue({ state: "registered" });
    window.localStorage.setItem("cleanflow-language", "en");
    notificationService.getPushChannelDiagnostics.mockResolvedValue({ state: "ready" });
    notificationService.enablePushNotifications.mockResolvedValue({ state: "enabled" });
    notificationService.testCurrentDeviceNotifications.mockResolvedValue({ state: "fcm-accepted" });
    notificationService.getCachedFcmRegistrationState.mockReturnValue("registered");
  });

  it("shows one state and one action, and turns notifications on only from a tap", async () => {
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText("Off on this device")).toBeVisible();
    expect(notificationService.enablePushNotifications).not.toHaveBeenCalled();
    expect(notificationService.testCurrentDeviceNotifications).not.toHaveBeenCalled();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Turn on" }));

    expect(notificationService.enablePushNotifications).toHaveBeenCalledWith({ userId: "manager-uid" });
    expect(await screen.findByText("On for this device")).toBeVisible();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Send a test"]);
    expect(notificationService.testCurrentDeviceNotifications).not.toHaveBeenCalled();
  });

  it("keeps the button in place, unavailable, while the browser asks for permission", async () => {
    let answer;
    notificationService.enablePushNotifications.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const user = userEvent.setup();
    mount();
    await user.dblClick(await screen.findByRole("button", { name: "Turn on" }));
    expect(screen.getByText("Turning on…")).toBeVisible();
    expect(screen.getByRole("button", { name: "Turn on" })).toBeDisabled();
    expect(notificationService.enablePushNotifications).toHaveBeenCalledOnce();
    await act(async () => { answer({ state: "enabled" }); });
    expect(screen.getByText("On for this device")).toBeVisible();
  });

  it("asks for the permission right from the next tap when the first try ended without it", async () => {
    notificationService.enablePushNotifications.mockResolvedValue({ state: "ready" });
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(await screen.findByText(translateInLanguage("en", "notifications.currentDevicePermissionDefault"))).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    // Nothing is awaited first: an iPhone only shows the question straight from a tap.
    expect(notificationService.testCurrentDeviceNotifications).toHaveBeenCalledExactlyOnceWith();
    expect(notificationService.enablePushNotifications).toHaveBeenCalledOnce();
    expect(await screen.findByText("On for this device")).toBeVisible();
  });

  it("takes the recovery path, which ends with a test, when they could not be turned on", async () => {
    notificationService.enablePushNotifications.mockResolvedValue({ state: "error" });
    let answer;
    notificationService.testCurrentDeviceNotifications.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Turn on" }));

    expect(await screen.findByText("Could not be turned on")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByText("Turning on…")).toBeVisible();
    await act(async () => { answer({ state: "fcm-accepted", recovered: true }); });
    expect(screen.getByText("On for this device")).toBeVisible();
    expect(screen.getByText(translateInLanguage("en", "notifications.currentDeviceAccepted"))).toBeVisible();
    expect(notificationService.enablePushNotifications).toHaveBeenCalledOnce();
  });

  it("does not present a subscription without a registered device as on", async () => {
    notificationService.getPushChannelDiagnostics.mockResolvedValue({ state: "incomplete" });
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText("One step left to turn them on")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Finish" }));
    expect(notificationService.testCurrentDeviceNotifications).toHaveBeenCalledOnce();
    expect(await screen.findByText("On for this device")).toBeVisible();
  });

  it.each(["unknown", "cooldown"])("calls the device on after an %s test only if it is registered", async (state) => {
    notificationService.getPushChannelDiagnostics.mockResolvedValue({ state: "error" });
    notificationService.testCurrentDeviceNotifications.mockResolvedValue({ state });
    notificationService.getCachedFcmRegistrationState.mockReturnValueOnce("unknown").mockReturnValueOnce("registered");
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Could not be turned on")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("On for this device")).toBeVisible();
  });

  it("says where notifications work when this browser cannot receive them", async () => {
    notificationService.getPushChannelDiagnostics.mockResolvedValueOnce({ state: "unavailable" });
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText("Not available in this browser")).toBeVisible();
    expect(screen.getByText(/open CleanFlow from the Home Screen/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Off on this device")).toBeVisible();
    expect(notificationService.testCurrentDeviceNotifications).not.toHaveBeenCalled();
  });

  it("explains a denied permission and checks again without requesting it", async () => {
    const user = userEvent.setup();
    notificationService.getPushChannelDiagnostics
      .mockResolvedValueOnce({ state: "denied" })
      .mockResolvedValueOnce({ state: "enabled" });
    mount();

    expect(await screen.findByText("Blocked on this device")).toBeVisible();
    expect(screen.getByText(/settings of this device or browser/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Check again" }));

    expect(notificationService.getPushChannelDiagnostics).toHaveBeenCalledTimes(2);
    expect(notificationService.enablePushNotifications).not.toHaveBeenCalled();
    expect(healthReporter.reportCurrentManagerNotificationHealth).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("On for this device")).toBeVisible();
    expect(screen.queryByText(/settings of this device or browser/)).toBeNull();
  });

  it("keeps a denied state recoverable when recheck fails", async () => {
    vi.stubGlobal("Notification", { permission: "denied" });
    const user = userEvent.setup();
    notificationService.getPushChannelDiagnostics
      .mockResolvedValueOnce({ state: "denied" })
      .mockRejectedValueOnce(new Error("offline"));
    mount();
    await user.click(await screen.findByRole("button", { name: "Check again" }));

    expect(await screen.findByText("Blocked on this device")).toBeVisible();
    expect(screen.getByRole("button", { name: "Check again" })).toBeEnabled();
    expect(notificationService.enablePushNotifications).not.toHaveBeenCalled();
  });

  it("does not falsely keep a blocked label if permission was granted before a failed recheck", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("Notification", { permission: "denied" });
    notificationService.getPushChannelDiagnostics
      .mockResolvedValueOnce({ state: "denied" })
      .mockRejectedValueOnce(new Error("provider unavailable"));
    mount();
    const checkAgain = await screen.findByRole("button", { name: "Check again" });
    vi.stubGlobal("Notification", { permission: "granted" });
    await user.click(checkAgain);

    expect(await screen.findByText("Could not be turned on")).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  });

  it("sends a test only from an explicit tap and never claims it was delivered", async () => {
    notificationService.getPushChannelDiagnostics.mockResolvedValue({ state: "enabled" });
    mount();
    const testButton = await screen.findByRole("button", { name: "Send a test" });
    expect(notificationService.testCurrentDeviceNotifications).not.toHaveBeenCalled();
    fireEvent.click(testButton);
    // No awaited diagnostics or other UI work consumes the permission user gesture.
    expect(notificationService.testCurrentDeviceNotifications).toHaveBeenCalledExactlyOnceWith();

    expect(await screen.findByText("Test sent. Check whether the notification appeared on this device.")).toBeVisible();
    expect(notificationService.enablePushNotifications).not.toHaveBeenCalled();
    expect(screen.queryByText(/delivered/i)).not.toBeInTheDocument();
  });

  it("sends one test at a time", async () => {
    notificationService.getPushChannelDiagnostics.mockResolvedValue({ state: "enabled" });
    let resolveTest;
    notificationService.testCurrentDeviceNotifications.mockReturnValue(new Promise((resolve) => { resolveTest = resolve; }));
    const user = userEvent.setup();
    mount();
    await user.dblClick(await screen.findByRole("button", { name: "Send a test" }));

    const pending = screen.getByRole("button", { name: "Sending a test…" });
    expect(pending).toBeDisabled();
    expect(pending).toHaveAttribute("aria-busy", "true");
    expect(notificationService.testCurrentDeviceNotifications).toHaveBeenCalledTimes(1);
    await act(async () => { resolveTest({ state: "fcm-accepted", recovered: true }); });
    expect(screen.getByRole("button", { name: "Send a test" })).toBeEnabled();
  });

  it("explains a permission blocked after a test, without prompting or testing from Check again", async () => {
    const user = userEvent.setup();
    notificationService.getPushChannelDiagnostics.mockResolvedValue({ state: "enabled" });
    notificationService.testCurrentDeviceNotifications.mockResolvedValue({ state: "permission-blocked" });
    mount();
    await user.click(await screen.findByRole("button", { name: "Send a test" }));
    expect(await screen.findByText("Blocked on this device")).toBeVisible();
    expect(screen.getAllByText(/settings of this device or browser/)).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Check again" }));

    expect(notificationService.getPushChannelDiagnostics).toHaveBeenCalledTimes(2);
    expect(notificationService.testCurrentDeviceNotifications).toHaveBeenCalledTimes(1);
    expect(notificationService.enablePushNotifications).not.toHaveBeenCalled();
  });

  it.each([
    ["permission-default", "notifications.currentDevicePermissionDefault", "Turn on"],
    ["unsupported", "notifications.currentDeviceUnsupported", "Check again"],
    ["registration-failed", "notifications.currentDeviceRegistrationFailed", "Retry"],
    ["fcm-rejected", "notifications.currentDeviceRejected", "Retry"],
    ["unknown", "notifications.currentDeviceUnknown", "Send a test"],
    ["cooldown", "notifications.currentDeviceCooldown", "Send a test"],
    ["unauthorized", "notifications.currentDeviceUnauthorized", "Retry"],
  ])("shows the distinct %s result and what can be done next", async (state, key, next) => {
    const user = userEvent.setup();
    notificationService.getPushChannelDiagnostics.mockResolvedValue({ state: "enabled" });
    notificationService.testCurrentDeviceNotifications.mockResolvedValue({ state });
    mount();
    await user.click(await screen.findByRole("button", { name: "Send a test" }));
    expect(await screen.findByText(translateInLanguage("en", key))).toBeVisible();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([next]);
    expect(notificationService.testCurrentDeviceNotifications).toHaveBeenCalledTimes(1);
  });

  it("settles unexpected test failure as unknown rather than fabricating success", async () => {
    const user = userEvent.setup();
    notificationService.getPushChannelDiagnostics.mockResolvedValue({ state: "enabled" });
    notificationService.testCurrentDeviceNotifications.mockRejectedValue(new Error("network"));
    mount();
    await user.click(await screen.findByRole("button", { name: "Send a test" }));
    expect(await screen.findByText(translateInLanguage("en", "notifications.currentDeviceUnknown"))).toBeVisible();
    expect(screen.getByRole("button", { name: "Send a test" })).toBeEnabled();
    expect(notificationService.testCurrentDeviceNotifications).toHaveBeenCalledTimes(1);
  });

  it("ignores delayed passive diagnostics after an explicit test confirmed acceptance", async () => {
    let resolveDiagnostics;
    notificationService.getPushChannelDiagnostics
      .mockResolvedValueOnce({ state: "enabled" })
      .mockReturnValueOnce(new Promise((resolve) => { resolveDiagnostics = resolve; }));
    const user = userEvent.setup();
    render(<TranslationProvider><LanguageSwitch /><NotificationControl userId="manager-uid" /></TranslationProvider>);
    await screen.findByText("On for this device");
    await user.click(screen.getByRole("button", { name: "Português" })); // Another language checks again.
    await user.click(screen.getByRole("button", { name: "Enviar teste" }));
    await screen.findByText(translateInLanguage("pt", "notifications.currentDeviceAccepted"));
    await act(async () => { resolveDiagnostics({ state: "incomplete" }); });
    expect(screen.getByText("Ativas neste aparelho")).toBeVisible();
  });

  it("does not apply a previous manager's pending test result after an account switch", async () => {
    let resolveTest;
    notificationService.getPushChannelDiagnostics.mockResolvedValueOnce({ state: "enabled" });
    notificationService.testCurrentDeviceNotifications.mockReturnValue(new Promise((resolve) => { resolveTest = resolve; }));
    const user = userEvent.setup();
    const { rerender } = mount("manager-a");
    await user.click(await screen.findByRole("button", { name: "Send a test" }));
    rerender(<TranslationProvider><NotificationControl userId="manager-b" /></TranslationProvider>);
    await act(async () => { resolveTest({ state: "fcm-accepted" }); });

    expect(screen.queryByText(translateInLanguage("en", "notifications.currentDeviceAccepted"))).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Turn on" })).toBeEnabled();
  });

  it.each([
    ["en", "Notifications", "Off on this device", "Turn on"],
    ["pt", "Notificações", "Desativadas neste aparelho", "Ativar"],
    ["es", "Notificaciones", "Desactivadas en este dispositivo", "Activar"],
  ])("names the row, the state and the action in %s", async (language, title, status, action) => {
    window.localStorage.setItem("cleanflow-language", language);
    mount();
    expect(await screen.findByText(status)).toBeVisible();
    expect(screen.getByText(title)).toBeVisible();
    // Read out of context, "Turn on" says nothing: the button is described by its row.
    expect(screen.getByRole("button", { name: action })).toHaveAccessibleDescription(`${title} ${status}`);
  });

  it("speaks the manager's language: no provider or technical words", () => {
    for (const language of ["en", "pt", "es"]) {
      const texts = Object.entries(messages[language]).filter(([key]) => key.startsWith("notifications."));
      expect(texts.length).toBeGreaterThan(15);
      for (const [key, text] of texts) expect(text, `${language} ${key}`).not.toMatch(/FCM|OneSignal|token|regist|administra/i);
    }
  });

  it("coalesces visible online lifecycle storms behind a 60-second cooldown", async () => {
    vi.useFakeTimers(); vi.stubGlobal("Notification", { permission: "granted" });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    let finish; notificationService.refreshPushNotifications.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { unmount } = render(<TranslationProvider><NotificationControl userId="manager-a" /></TranslationProvider>);
    await act(async () => {});
    fireEvent(window, new Event("focus")); expect(notificationService.refreshPushNotifications).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    fireEvent(window, new Event("focus")); fireEvent(window, new Event("online")); fireEvent(document, new Event("visibilitychange"));
    expect(notificationService.refreshPushNotifications).toHaveBeenCalledExactlyOnceWith({ userId: "manager-a" });
    await act(async () => { finish({ state: "registered" }); });
    fireEvent(window, new Event("focus")); expect(notificationService.refreshPushNotifications).toHaveBeenCalledOnce();
    expect(notificationService.enablePushNotifications).not.toHaveBeenCalled(); expect(notificationService.testCurrentDeviceNotifications).not.toHaveBeenCalled();
    unmount(); await act(async () => { await vi.advanceTimersByTimeAsync(60_000); }); fireEvent(window, new Event("online"));
    expect(notificationService.refreshPushNotifications).toHaveBeenCalledOnce();
  });

  it.each(["hidden", "offline", "default", "denied"])("skips lifecycle refresh when %s", async condition => {
    vi.useFakeTimers(); vi.stubGlobal("Notification", { permission: ["default", "denied"].includes(condition) ? condition : "granted" });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(condition === "hidden" ? "hidden" : "visible");
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(condition !== "offline");
    render(<TranslationProvider><NotificationControl userId="manager-a" /></TranslationProvider>); await act(async () => {});
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); }); fireEvent(window, new Event("online")); fireEvent(window, new Event("focus")); fireEvent(document, new Event("visibilitychange"));
    expect(notificationService.refreshPushNotifications).not.toHaveBeenCalled();
  });

  it("ignores old lifecycle completion after an account switch", async () => {
    vi.useFakeTimers(); vi.stubGlobal("Notification", { permission: "granted" });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible"); vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    let finish; notificationService.refreshPushNotifications.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { rerender } = render(<TranslationProvider><NotificationControl userId="manager-a" /></TranslationProvider>); await act(async () => {});
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); }); fireEvent(window, new Event("focus"));
    rerender(<TranslationProvider><NotificationControl userId="manager-b" /></TranslationProvider>); await act(async () => {});
    const reports = healthReporter.reportCurrentManagerNotificationHealth.mock.calls.length;
    await act(async () => { finish({ state: "registered" }); });
    expect(healthReporter.reportCurrentManagerNotificationHealth).toHaveBeenCalledTimes(reports);
  });

});
