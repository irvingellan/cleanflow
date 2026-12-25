import { useTranslation } from "../i18n/translations.js";
import { useTheme } from "../theme/theme.js";
import { Icon } from "./Icon.jsx";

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
