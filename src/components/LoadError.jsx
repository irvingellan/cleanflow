import { useTranslation } from "../i18n/translations.js";
import { Icon } from "./Icon.jsx";
import { StateCard } from "./UiPrimitives.jsx";

/**
 * A list that could not load, with a way to ask again. When something is
 * already on screen (`hasLoaded`), a notice above it says it may be old:
 * a weak signal never takes the list away.
 */
export function LoadError({ message, hasLoaded = false, onRetry }) {
  const { translate } = useTranslation();
  const retry = onRetry && (
    <button className="button button--small" type="button" onClick={onRetry}>{translate("common.retry")}</button>
  );

  if (hasLoaded) {
    return (
      <div className="cf-banner cf-banner--risk" role="alert">
        <Icon name="alert" size={18} />
        <p>{translate("common.refreshError")}</p>
        {retry}
      </div>
    );
  }
  return (
    <div className="cf-load-error">
      <StateCard message={message} status="alert" isError />
      {retry}
    </div>
  );
}
