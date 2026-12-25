import { DeveloperEnvironmentControls } from "../../components/EnvironmentBanner.jsx";
import { Icon } from "../../components/Icon.jsx";
import { LanguageSelector } from "../../components/LanguageSelector.jsx";
import { ThemeToggle } from "../../components/ThemeToggle.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { FeedbackPanel } from "../feedback/FeedbackPanel.jsx";
import { installText } from "../install/installCopy.js";
import { NotificationControl } from "../notifications/NotificationControl.jsx";

/** What belongs to the person and to this device: how the app looks and speaks, its notifications, and leaving. */
export function ManagerAccountPanel({ user, screen, onInstall, onPreviewLifecycle, isSigningOut, onSignOut }) {
  const { language, setLanguage, translate } = useTranslation();
  return (
    <>
      <div className="cf-account-panel__group">
        <label className="cf-field-row">
          <span><Icon name="globe" size={20} /> {translate("common.language")}</span>
          <LanguageSelector language={language} onChange={setLanguage} />
        </label>
        <div className="cf-field-row">
          <span><Icon name="moon" size={20} /> {translate("shell.appearance")}</span>
          <ThemeToggle />
        </div>
        <NotificationControl userId={user.uid} />
      </div>
      <div className="cf-account-panel__group">
        {onInstall && (
          <button className="cf-sheet__item" type="button" data-testid="install-menu" onClick={onInstall}>
            <Icon name="phone" size={20} />
            <span>{installText(language, "menu.manager")}</span>
            <Icon name="chevronR" size={16} />
          </button>
        )}
        <FeedbackPanel screen={screen} />
        {onPreviewLifecycle && (
          <button className="cf-sheet__item" type="button" onClick={onPreviewLifecycle}>
            <Icon name="eye" size={20} />
            <span>{translate("lifecycle.previewEntry")}</span>
            <Icon name="chevronR" size={16} />
          </button>
        )}
      </div>
      <DeveloperEnvironmentControls user={user} />
      <button className="cf-sheet__item cf-account-panel__sign-out" type="button" disabled={isSigningOut} onClick={onSignOut}>
        <Icon name="logout" size={20} />
        <span>{translate(isSigningOut ? "auth.signingOut" : "auth.signOut")}</span>
      </button>
    </>
  );
}
