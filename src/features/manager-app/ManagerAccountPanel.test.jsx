import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { ThemeProvider } from "../../theme/theme.js";
import { ManagerAccountPanel } from "./ManagerAccountPanel.jsx";

vi.mock("../notifications/NotificationControl.jsx", () => ({ NotificationControl: ({ userId }) => <p>Notifications of {userId}</p> }));
vi.mock("../feedback/feedbackService.js", () => ({ submitFeedback: vi.fn() }));

const user = { uid: "manager-uid", email: "manager@example.test" };
const panel = (props) => (
  <ThemeProvider>
    <TranslationProvider>
      <ManagerAccountPanel user={user} screen="dashboard" isSigningOut={false} onSignOut={() => {}} onInstall={() => {}} {...props} />
    </TranslationProvider>
  </ThemeProvider>
);
const mount = (props) => render(panel(props));

describe("ManagerAccountPanel", () => {
  beforeEach(() => window.localStorage.setItem("cleanflow-language", "en"));

  it("holds what belongs to the person and this device, and nothing else", () => {
    mount();
    expect(screen.getByRole("combobox", { name: "Language" })).toBeVisible();
    expect(screen.getByRole("button", { name: /dark mode/i })).toBeVisible();
    expect(screen.getByText("Notifications of manager-uid")).toBeVisible();
    expect(screen.getAllByRole("button").slice(-3).map((button) => button.textContent))
      .toEqual(["Install the app", "Send feedback", "Sign out"]);
  });

  it.each([
    ["en", /What's new|v\d+\.\d+/], ["pt", /Novidades|v\d+\.\d+/], ["es", /Novedades|v\d+\.\d+/],
  ])("has no release notes or version number in %s", (language, words) => {
    window.localStorage.setItem("cleanflow-language", language);
    const { container } = mount();
    expect(container.textContent).not.toMatch(words);
    expect(container.textContent).not.toMatch(/(feedback|shell|auth)\./);
  });

  it("offers the installation only outside the installed app", async () => {
    const onInstall = vi.fn();
    const { rerender } = mount({ onInstall });
    await userEvent.setup().click(screen.getByRole("button", { name: "Install the app" }));
    expect(onInstall).toHaveBeenCalledOnce();
    rerender(panel({ onInstall: undefined }));
    expect(screen.queryByRole("button", { name: "Install the app" })).toBeNull();
  });

  it("signs out once and says so while it happens", async () => {
    const onSignOut = vi.fn();
    const { rerender } = mount({ onSignOut });
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalledOnce();
    rerender(panel({ isSigningOut: true, onSignOut }));
    expect(screen.getByRole("button", { name: "Signing out…" })).toBeDisabled();
  });

  it("opens the feedback form from its row and gives the focus back", async () => {
    const person = userEvent.setup();
    mount();
    const row = screen.getByRole("button", { name: "Send feedback" });
    await person.click(row);
    expect(screen.getByRole("dialog", { name: "Send feedback" })).toBeVisible();
    await person.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => expect(row).toHaveFocus());
  });
});
