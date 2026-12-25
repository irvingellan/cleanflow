import { useEffect, useRef, useState } from "react";
import { content } from "../../app/content.js";
import { BrandMark } from "../../components/BrandMark.jsx";
import { keepAboveKeyboard } from "../../components/bringIntoView.js";
import { Icon } from "../../components/Icon.jsx";
import { LanguageSelector } from "../../components/LanguageSelector.jsx";
import { requestPasswordReset, signInWithEmail } from "./authService.js";
import { recordManagerAccessDiagnostic } from "./managerAccessDiagnostics.js";
import { greetingKey, resetErrorKey, signInErrorKey } from "./signInMessages.js";
import { SignInScene } from "./SignInScene.jsx";
import { OpeningScreen } from "../startup/OpeningScreen.jsx";
import { languageTag, useTranslation } from "../../i18n/translations.js";
import { useTheme } from "../../theme/theme.js";

// The sign-in screens share the language selector with the manager shell and the public offer page.
export { LanguageSelector };

export function AuthenticationLoading({ status, onRetry }) {
  const { translate } = useTranslation();
  if (status === "loading") return <OpeningScreen isWaiting message={translate("auth.loading")} />;

  return (
    <OpeningScreen message={translate(status === "offline" ? "auth.managerAccessOffline" : "auth.restoreError")}>
      <button className="button button--primary" type="button" onClick={onRetry}>
        {translate("auth.managerAccessRetry")}
      </button>
    </OpeningScreen>
  );
}

export function ManagerLogin() {
  const { language, setLanguage, translate } = useTranslation();
  const emailField = useRef(null);
  const passwordField = useRef(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isPasswordShown, setIsPasswordShown] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isRequestingLink, setIsRequestingLink] = useState(false);
  const [signInSlow, setSignInSlow] = useState(false);
  const [notice, setNotice] = useState(null); // { key, email? }: `email` when a link was asked for

  useEffect(() => {
    if (!isSigningIn) return undefined;
    const startedAt = Date.now();
    let reported = false;
    const expire = (force) => {
      if (reported || (force !== true && Date.now() - startedAt < 20_000)) return;
      reported = true;
      setSignInSlow(true);
      recordManagerAccessDiagnostic("auth_signin_timeout", { durationMs: Date.now() - startedAt, reason: "timeout" });
    };
    const timer = setTimeout(() => expire(true), 20_000);
    window.addEventListener("pageshow", expire);
    document.addEventListener("visibilitychange", expire);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", expire);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [isSigningIn]);

  /** Correcting a field answers the problem; the news that a link was sent stays. */
  function edit(setValue, value) {
    setValue(value);
    setSignInSlow(false);
    if (!notice?.email) setNotice(null);
  }

  function showProblem(key, field) {
    setNotice({ key });
    field?.current?.focus();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSigningIn) return;

    if (!email.trim() || !password) {
      showProblem("auth.credentialsRequired", email.trim() ? passwordField : emailField);
      return;
    }

    setIsSigningIn(true);
    setIsPasswordShown(false);
    setSignInSlow(false);
    setNotice(null);

    try {
      await signInWithEmail({ email: email.trim(), password });
    } catch (error) {
      const key = signInErrorKey(error, navigator.onLine !== false);
      setIsSigningIn(false);
      showProblem(key, key === "auth.invalidEmail" ? emailField : passwordField);
    }
  }

  async function handleForgotPassword() {
    if (isRequestingLink) return;
    const address = email.trim();
    if (!address) {
      showProblem("auth.resetNeedsEmail", emailField);
      return;
    }

    setIsRequestingLink(true);
    setNotice(null);
    let problem = null;
    try {
      await requestPasswordReset({ email: address, language: languageTag(language) });
    } catch (error) {
      problem = resetErrorKey(error, navigator.onLine !== false);
    }
    setIsRequestingLink(false);
    if (problem) showProblem(problem);
    else setNotice({ key: "auth.resetSent", email: address });
  }

  const isLinkSent = Boolean(notice?.email);
  const problem = isLinkSent ? null : notice?.key || (signInSlow ? "auth.signInSlow" : null);

  return (
    <main className={`cf-signin${isSigningIn ? " is-signing-in" : ""}`}>
      <SignInScene />
      <header className="cf-signin__bar">
        <div className="cf-brand cf-brand--on-surface">
          <BrandMark />
          <h1 className="cf-brand__name">{content.productName}</h1>
        </div>
        <LanguageSelector language={language} onChange={setLanguage} />
        <ThemeToggle />
      </header>

      <div className="cf-signin__side">
        <p className="cf-signin__promise">{translate("auth.promise")}</p>
        <section className="cf-signin__card" aria-labelledby="login-title">
          <h2 id="login-title">{translate("auth.signIn")}</h2>
          <p className="cf-signin__inside">{translate(greetingKey())} {translate("auth.inside")}</p>

          <form className="cf-signin__form" noValidate onSubmit={handleSubmit}>
            <div className="cf-signin__field">
              <label htmlFor="sign-in-email">{translate("auth.email")}</label>
              <input
                ref={emailField}
                id="sign-in-email"
                autoCapitalize="none"
                autoComplete="email"
                name="email"
                spellCheck="false"
                type="email"
                value={email}
                aria-describedby={problem ? "sign-in-problem" : undefined}
                onFocus={keepAboveKeyboard}
                onChange={(event) => edit(setEmail, event.target.value)}
                required
              />
            </div>

            <div className="cf-signin__field">
              <label htmlFor="sign-in-password">{translate("auth.password")}</label>
              <input
                ref={passwordField}
                id="sign-in-password"
                autoCapitalize="none"
                autoComplete="current-password"
                name="password"
                spellCheck="false"
                type={isPasswordShown ? "text" : "password"}
                value={password}
                aria-describedby={problem ? "sign-in-problem" : undefined}
                onFocus={keepAboveKeyboard}
                onChange={(event) => edit(setPassword, event.target.value)}
                required
              />
              {/* After the field, so that Tab goes from the e-mail to the password; drawn beside the label.
                * The field keeps the focus, so a phone's keyboard stays open. */}
              <button
                className="cf-signin__quiet"
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setIsPasswordShown(!isPasswordShown)}
              >
                {translate(isPasswordShown ? "auth.hidePassword" : "auth.showPassword")}
              </button>
            </div>

            {problem && <p id="sign-in-problem" className="form-error" role="alert">{translate(problem)}</p>}
            {isLinkSent && (
              <p className="cf-signin__sent" role="status">{translate(notice.key, { email: notice.email })}</p>
            )}

            <button className="button button--primary cf-signin__submit" type="submit" disabled={isSigningIn}>
              {isSigningIn && !signInSlow ? translate("auth.signingIn") : translate("auth.signIn")}
            </button>
            <button className="cf-signin__quiet" type="button" aria-disabled={isRequestingLink} onClick={handleForgotPassword}>
              {translate(isRequestingLink ? "auth.resetSending" : "auth.forgotPassword")}
            </button>
          </form>

          <footer className="cf-signin__doors">
            <p>{translate("auth.cleanerDoor")} <a href="/agenda">{translate("auth.cleanerDoorLink")}</a></p>
            <p>{translate("auth.clientDoor")}</p>
          </footer>
        </section>
      </div>
    </main>
  );
}

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const { translate } = useTranslation();
  const isDark = theme === "dark";
  const label = isDark ? translate("theme.switchToLight") : translate("theme.switchToDark");

  return (
    <button
      className="theme-toggle"
      type="button"
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      <span className="theme-toggle__track" aria-hidden="true"><span className="theme-toggle__thumb"><Icon name={isDark ? "moon" : "sun"} size={13} /></span></span>
      <span className="theme-toggle__text" aria-hidden="true">{translate(isDark ? "shell.themeDark" : "shell.themeLight")}</span>
    </button>
  );
}
