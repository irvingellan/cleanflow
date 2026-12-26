import { useState } from "react";
import { useTranslation } from "../../i18n/translations.js";

/**
 * The public demo entry on /demo. No shared login: each visit gets its own
 * throwaway manager account from the server, so nobody can change or delete
 * an account another visitor uses.
 */
export function DemoEntry({ access, onEnter }) {
  const { translate } = useTranslation();
  const [state, setState] = useState("idle");
  if (!access) return null;
  async function enter() {
    setState("entering");
    try {
      await onEnter();
    } catch {
      setState("error");
    }
  }
  return (
    <aside className="cf-demo-login" aria-labelledby="demo-login-title">
      <h3 id="demo-login-title" className="cf-demo-login__title">{translate("demo.loginTitle")}</h3>
      <p className="cf-demo-login__intro">{translate("demo.loginIntro")}</p>
      <button className="button button--primary" type="button" disabled={state === "entering"} onClick={enter}>
        {translate(state === "entering" ? "demo.entering" : "demo.enter")}
      </button>
      {state === "error" && <p className="form-error" role="alert">{translate("demo.enterError")}</p>}
    </aside>
  );
}

/** A permanent strip while the demonstration company is open. */
export function DemoCompanyBanner({ visible }) {
  const { translate } = useTranslation();
  if (!visible) return null;
  return <aside className="environment-banner environment-banner--demo" role="status">{translate("demo.banner")}</aside>;
}
