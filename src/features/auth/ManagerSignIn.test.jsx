import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appVersion } from "../../appVersion.js";
import { TranslationProvider } from "../../i18n/translations.js";
import { ThemeProvider } from "../../theme/theme.js";

const auth = vi.hoisted(() => ({ signInWithEmail: vi.fn(), requestPasswordReset: vi.fn() }));
vi.mock("./authService.js", () => auth);
vi.mock("./managerAccessDiagnostics.js", () => ({ recordManagerAccessDiagnostic: vi.fn() }));
const { AuthenticationLoading, ManagerLogin } = await import("./ManagerSignIn.jsx");

const show = (screenElement) => render(
  <ThemeProvider><TranslationProvider>{screenElement}</TranslationProvider></ThemeProvider>,
);
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
  window.localStorage.setItem("cleanflow-language", "en");
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("sign-in screen", () => {
  it("greets by the hour and says what is inside, without a version number", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 19, 0) });
    show(<ManagerLogin />);
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText(/^Good evening\./)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(appVersion);
  });

  it("shows and hides the password without losing it", () => {
    show(<ManagerLogin />);
    type("Password", "synthetic");
    const field = screen.getByLabelText("Password");
    expect(field).toHaveAttribute("type", "password");
    press("Show password");
    expect(field).toHaveAttribute("type", "text");
    expect(field).toHaveValue("synthetic");
    press("Hide password");
    expect(field).toHaveAttribute("type", "password");
    expect(auth.signInWithEmail).not.toHaveBeenCalled();
  });

  it("shows the password without closing the phone's keyboard", async () => {
    show(<ManagerLogin />);
    const person = userEvent.setup();
    await person.click(screen.getByLabelText("Password"));
    await person.click(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("Password")).toHaveFocus();
  });

  it("takes the keyboard from the e-mail straight to the password, and Enter signs in", async () => {
    auth.signInWithEmail.mockReturnValue(new Promise(() => {}));
    show(<ManagerLogin />);
    const keyboard = userEvent.setup();
    await keyboard.click(screen.getByLabelText("Email"));
    await keyboard.keyboard("gerente@example.test{Tab}synthetic{Enter}");
    expect(auth.signInWithEmail).toHaveBeenCalledExactlyOnceWith({ email: "gerente@example.test", password: "synthetic" });
  });

  it("lifts the field above the phone's keyboard before the first letter", () => {
    const viewport = Object.assign(new EventTarget(), { height: 812 });
    vi.stubGlobal("visualViewport", viewport);
    show(<ManagerLogin />);
    for (const label of ["Email", "Password"]) {
      const field = screen.getByLabelText(label);
      field.scrollIntoView = vi.fn();
      viewport.height = 812;
      fireEvent.focus(field);
      viewport.height = 399;
      viewport.dispatchEvent(new Event("resize"));
      expect(field.scrollIntoView).toHaveBeenCalledOnce();
      fireEvent.blur(field);
    }
    vi.unstubAllGlobals();
  });

  it("hides the password again before it is sent", async () => {
    auth.signInWithEmail.mockReturnValue(new Promise(() => {}));
    show(<ManagerLogin />);
    type("Email", " gerente@example.test ");
    type("Password", "synthetic");
    press("Show password");
    press("Sign in");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    expect(auth.signInWithEmail).toHaveBeenCalledExactlyOnceWith({ email: "gerente@example.test", password: "synthetic" });
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
  });

  it("says that the e-mail or the password is wrong, and lets the person try again", async () => {
    auth.signInWithEmail.mockRejectedValueOnce(Object.assign(new Error("synthetic"), { code: "auth/invalid-credential" }));
    show(<ManagerLogin />);
    type("Email", "gerente@example.test");
    type("Password", "wrong");
    press("Sign in");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it("asks for the e-mail before it can send a link for a new password", () => {
    show(<ManagerLogin />);
    press("Forgot password?");
    expect(screen.getByRole("alert")).toHaveTextContent("Type your email above");
    expect(screen.getByLabelText("Email")).toHaveFocus();
    expect(auth.requestPasswordReset).not.toHaveBeenCalled();
  });

  it("sends the link in the language on screen and does not reveal if the account exists", async () => {
    window.localStorage.setItem("cleanflow-language", "pt");
    auth.requestPasswordReset.mockRejectedValueOnce(Object.assign(new Error("synthetic"), { code: "auth/user-not-found" }));
    show(<ManagerLogin />);
    type("E-mail", " gerente@example.test ");
    press("Esqueci a senha");
    expect(await screen.findByRole("status")).toHaveTextContent("Se gerente@example.test tiver uma conta");
    expect(auth.requestPasswordReset).toHaveBeenCalledExactlyOnceWith({ email: "gerente@example.test", language: "pt-BR" }); // Firebase has no plain "pt"
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("takes a problem off the screen as soon as the person corrects a field, and keeps the news of the link", async () => {
    auth.requestPasswordReset.mockResolvedValue();
    show(<ManagerLogin />);
    press("Forgot password?");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    type("Email", "gerente@example.test");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    press("Forgot password?");
    expect(await screen.findByRole("status")).toHaveTextContent("gerente@example.test");
    type("Password", "synthetic");
    expect(screen.getByRole("status")).toHaveTextContent("gerente@example.test");
  });

  it("asks for one link at a time and leaves the keyboard where it was", async () => {
    let finish;
    auth.requestPasswordReset.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    show(<ManagerLogin />);
    type("Email", "gerente@example.test");
    press("Forgot password?");
    press("Sending…");
    // A browser takes the focus away from a button that becomes disabled, so this one only says it is busy.
    expect(screen.getByRole("button", { name: "Sending…" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Sending…" })).toHaveAttribute("aria-disabled", "true");
    expect(auth.requestPasswordReset).toHaveBeenCalledOnce();
    finish();
    await screen.findByRole("status");
    expect(screen.getByRole("button", { name: "Forgot password?" })).toHaveAttribute("aria-disabled", "false");
  });

  it("says when the link could not be asked for", async () => {
    auth.requestPasswordReset.mockRejectedValueOnce(Object.assign(new Error("synthetic"), { code: "auth/network-request-failed" }));
    show(<ManagerLogin />);
    type("Email", "gerente@example.test");
    press("Forgot password?");
    expect(await screen.findByRole("alert")).toHaveTextContent("You appear to be offline");
    await waitFor(() => expect(screen.getByRole("button", { name: "Forgot password?" })).toBeEnabled());
  });

  it("points a cleaner to the schedule app", () => {
    show(<ManagerLogin />);
    expect(screen.getByRole("link", { name: "Open My schedule" })).toHaveAttribute("href", "/agenda");
  });

  it("offers the language and the theme, and the picture follows the theme", () => {
    show(<ManagerLogin />);
    const picture = () => document.querySelector(".cf-signin__scene img").getAttribute("src");
    expect(picture()).toMatch(/day/);
    press("Switch to dark mode");
    expect(picture()).toMatch(/night/);
    // So does the opening screen, and the picture of it an iPhone keeps when the app is installed.
    expect(document.documentElement.dataset.startupTheme).toBe("dark");
    fireEvent.change(screen.getByRole("combobox", { name: "Language" }), { target: { value: "es" } });
    expect(screen.getByRole("heading", { name: "Ingresar" })).toBeInTheDocument();
  });
});

describe("opening", () => {
  it("shows one quiet screen while the session is restored: no form, no picture, no controls", () => {
    show(<AuthenticationLoading status="loading" onRetry={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Checking sign-in…");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(document.querySelector(".cf-signin__scene")).toBeNull();
    expect(document.body).not.toHaveTextContent(appVersion);
  });

  it("explains a session that could not be restored and tries again", () => {
    const onRetry = vi.fn();
    show(<AuthenticationLoading status="error" onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("could not check your session");
    press("Try again");
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
