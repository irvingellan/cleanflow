import { Icon } from "../../components/Icon.jsx";
import { languageOptions } from "../../i18n/translations.js";

/** Compact language menu for the pages opened by link; the label stays for screen readers. */
export function LanguagePicker({ language, setLanguage, translate }) {
  return (
    <label className="public-checklist__language">
      <span className="visually-hidden">{translate("common.language")}</span>
      <Icon name="globe" size={16} />
      <select value={language} onChange={(event) => setLanguage(event.target.value)}>
        {languageOptions.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
      </select>
    </label>
  );
}
