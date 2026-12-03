import { useTranslation } from "../../i18n/translations.js";

/** The test login shown on /demo, with a button that fills the sign-in form. */
export function DemoLoginNotice({ access, onUse }) {
  const { translate } = useTranslation();
  if (!access) return null;
  return (
    <aside className="cf-demo-login" aria-labelledby="demo-login-title">
      <h3 id="demo-login-title" className="cf-demo-login__title">{translate("demo.loginTitle")}</h3>
      <p className="cf-demo-login__intro">{translate("demo.loginIntro")}</p>
      <dl className="cf-demo-login__credentials">
        <dt>{translate("auth.email")}</dt>
        <dd><code>{access.email}</code></dd>
        <dt>{translate("auth.password")}</dt>
        <dd><code>{access.password}</code></dd>
      </dl>
      <button className="button button--small" type="button" onClick={() => onUse(access)}>
        {translate("demo.useLogin")}
      </button>
    </aside>
  );
}

/** A permanent strip while the demonstration company is open. */
export function DemoCompanyBanner({ visible }) {
  const { translate } = useTranslation();
  if (!visible) return null;
  return <aside className="environment-banner environment-banner--demo" role="status">{translate("demo.banner")}</aside>;
}
