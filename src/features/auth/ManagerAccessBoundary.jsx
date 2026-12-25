import { useTranslation } from "../../i18n/translations.js";
import { OpeningScreen } from "../startup/OpeningScreen.jsx";
import { useManagerAccess } from "./useManagerAccess.js";

export function ManagerAccessBoundary({ user, onSignOut, isSigningOut, hasSignOutError, children }) {
  const { translate } = useTranslation();
  const { status: access, retry } = useManagerAccess(user);
  const pending = access === "loading" || access === "reconnecting";
  const copyKey = {
    loading: "Loading", reconnecting: "Reconnecting", offline: "Offline", error: "Error", denied: "Denied",
  }[access];

  if (access === "allowed") return children;

  return (
    <OpeningScreen isWaiting={pending} message={translate(`auth.managerAccess${copyKey}`)}>
      {hasSignOutError && <p role="alert">{translate("auth.signOutError")}</p>}
      {(access === "error" || access === "offline") && (
        <button className="button button--primary" type="button" onClick={retry}>
          {translate("auth.managerAccessRetry")}
        </button>
      )}
      <button
        className={`button${pending && !isSigningOut ? " cf-opening__later" : ""}`}
        type="button"
        onClick={onSignOut}
        disabled={isSigningOut}
      >
        {translate(isSigningOut ? "auth.signingOut" : "auth.signOut")}
      </button>
    </OpeningScreen>
  );
}
