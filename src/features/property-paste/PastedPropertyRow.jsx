import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { MoneyInput } from "../../components/MoneyInput.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatPrice } from "../../lib/presentation.js";
import { schedulePasteMessage } from "../schedule-paste/schedulePasteMessages.js";
import { propertyPasteMessage } from "./propertyPasteMessages.js";

const states = { registered: ["neutral", "check", "registered"], check: ["attention", "alert", "check"], question: ["warning", "message", "answer"] };
const questions = { name: "askName", client: "askClient", price: "askPrice" };

/** A property found in the list: what will be added, and what still needs a look. */
export function PastedPropertyRow({ row, clients, disabled, onChange }) {
  const { language, translate } = useTranslation();
  const [isEditing, setIsEditing] = useState(false);
  const editorRef = useRef(null);
  const id = useId();
  const t = (key, values) => propertyPasteMessage(language, key, values);
  // On a phone the fields open behind the add bar.
  useEffect(() => { if (isEditing) editorRef.current?.scrollIntoView?.({ block: "nearest" }); }, [isEditing]);

  const name = row.name.trim() || t("unnamed");
  const [tone, icon, label] = states[row.status] ?? [];
  const amount = (value) => (value === "" ? schedulePasteMessage(language, "noPrice") : formatPrice(Number(value), translate));
  const isPriced = row.question !== "price" && (row.clientPrice !== "" || row.cleanerPrice !== "");
  // A client who is already registered keeps the contacts saved before.
  const also = [row.isNewClient && row.phone && "alsoPhone", row.isNewClient && row.email && "alsoEmail", row.code && "alsoCode", row.notes && "alsoNotes"].filter(Boolean);
  const field = (key) => ({ value: row[key], onChange: (event) => onChange({ [key]: event.target.value }) });

  return (
    <li className={`paste-row paste-row--${row.status === "registered" ? "scheduled" : row.status}`} aria-labelledby={`${id}-name`}>
      <span className="paste-row__select">
        <input id={`${id}-select`} type="checkbox" checked={row.isSelected} disabled={disabled || !row.canCreate}
          aria-label={t("select", { name })} onChange={(event) => onChange({ isSelected: event.target.checked })} />
      </span>
      <div className="paste-row__main">
        {label && <span className={`cf-tone--${tone}`}><span className="cf-state"><Icon name={icon} size={14} />{t(label)}</span></span>}
        <h4 id={`${id}-name`}><label htmlFor={`${id}-select`}>{name}</label></h4>
        {row.address.trim() !== name && <p className="paste-row__address">{row.address || t("noAddress")}</p>}
      </div>
      <div className="paste-row__actions">
        {row.status !== "registered" && (
          <button className="button button--small" type="button" disabled={disabled} aria-expanded={isEditing}
            aria-label={isEditing ? undefined : schedulePasteMessage(language, "editHouse", { house: name })} onClick={() => setIsEditing(!isEditing)}>
            {schedulePasteMessage(language, isEditing ? "closeEdit" : "edit")}
          </button>
        )}
      </div>
      <div className="paste-row__more">
        {row.clientName && (
          <p className="paste-row__client">
            <Icon name="briefcase" size={16} /><span>{row.clientName}{row.isNewClient && row.status !== "registered" && <> <span className="paste-row__new">{t("newClient")}</span></>}</span>
          </p>
        )}
        {isPriced && <p className="paste-row__details">{schedulePasteMessage(language, "prices", { client: amount(row.clientPrice), cleaner: amount(row.cleanerPrice) })}</p>}
        {also.length > 0 && row.status !== "registered" && <p className="paste-row__details">{t("also", { list: also.map((key) => t(key)).join(", ") })}</p>}
        {(row.hints.length > 0 || (row.question && !row.isOwnerAsked)) && row.status !== "registered" && (
          <ul className="paste-row__notes">
            {[...(row.question && !row.isOwnerAsked ? [questions[row.question]] : []), ...row.hints].map((hint) => (
              <li key={hint} className="is-check"><Icon name="alert" size={16} /><span>{t(hint, { name: row.existing?.name })}</span></li>
            ))}
          </ul>
        )}
      </div>
      {isEditing && !disabled && (
        <div className="paste-row__editor" ref={editorRef}>
          <label className="paste-row__wide">{t("name")}<input {...field("name")} autoComplete="off" /></label>
          <label className="paste-row__wide">{t("address")}<input {...field("address")} autoComplete="off" /></label>
          <label className="paste-row__wide">
            {t("client")}
            <input list={`${id}-clients`} value={row.clientName} autoComplete="off" onChange={(event) => onChange({ client: event.target.value })} />
          </label>
          <datalist id={`${id}-clients`}>{clients.map((client) => <option key={client.id} value={client.name} />)}</datalist>
          <label>{t("clientPrice")}<MoneyInput {...field("clientPrice")} /></label>
          <label>{t("cleanerPrice")}<MoneyInput {...field("cleanerPrice")} /></label>
        </div>
      )}
    </li>
  );
}
