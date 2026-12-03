import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureInstallPrompt, installSnapshot, installedRelatedApp, promptInstall, resetInstallPromptForTests, useInstallPrompt } from "./installPrompt.js";

function fireBeforeInstallPrompt(outcome = "accepted") {
  const event = new Event("beforeinstallprompt", { cancelable: true });
  event.prompt = vi.fn(async () => {});
  event.userChoice = Promise.resolve({ outcome });
  window.dispatchEvent(event);
  return event;
}

afterEach(() => {
  resetInstallPromptForTests();
  delete navigator.install;
  delete navigator.getInstalledRelatedApps;
});

describe("install prompt capture", () => {
  it("keeps the browser's install offer quiet until a screen asks for it", async () => {
    captureInstallPrompt();
    expect(installSnapshot().canPrompt).toBe(false);
    const event = fireBeforeInstallPrompt("accepted");
    expect(event.defaultPrevented).toBe(true);
    expect(installSnapshot().canPrompt).toBe(true);
    await expect(promptInstall()).resolves.toBe("accepted");
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(installSnapshot()).toEqual({ canPrompt: false, installedThisSession: true });
  });

  it("reports a dismissal and forgets the used event", async () => {
    captureInstallPrompt();
    fireBeforeInstallPrompt("dismissed");
    await expect(promptInstall()).resolves.toBe("dismissed");
    expect(installSnapshot().canPrompt).toBe(false);
  });

  it("uses navigator.install() where the browser has it", async () => {
    captureInstallPrompt();
    navigator.install = vi.fn(async () => ({}));
    expect(installSnapshot().canPrompt).toBe(true);
    await expect(promptInstall()).resolves.toBe("accepted");
    navigator.install = vi.fn(async () => { throw Object.assign(new Error("no"), { name: "AbortError" }); });
    await expect(promptInstall()).resolves.toBe("dismissed");
    navigator.install = vi.fn(async () => { throw Object.assign(new Error("no"), { name: "DataError" }); });
    await expect(promptInstall()).resolves.toBe("unavailable");
  });

  it("says unavailable when nothing can be prompted", async () => {
    await expect(promptInstall()).resolves.toBe("unavailable");
  });

  it("learns about an install from appinstalled and getInstalledRelatedApps", async () => {
    navigator.getInstalledRelatedApps = vi.fn(async () => [{ platform: "webapp" }]);
    await expect(installedRelatedApp()).resolves.toBe(true);
    navigator.getInstalledRelatedApps = vi.fn(async () => { throw new Error("blocked"); });
    await expect(installedRelatedApp()).resolves.toBe(false);

    delete navigator.getInstalledRelatedApps;
    const { result } = renderHook(() => useInstallPrompt());
    expect(result.current.installed).toBe(false);
    act(() => { fireBeforeInstallPrompt(); });
    expect(result.current.canPrompt).toBe(true);
    act(() => { window.dispatchEvent(new Event("appinstalled")); });
    await waitFor(() => expect(result.current.installed).toBe(true));
    expect(result.current.canPrompt).toBe(false);
  });
});
