import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatDate, formatPrice, formatServiceTime, formatShortWeekday } from "../../lib/presentation.js";
import { localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { PRICING_HOURLY } from "../billing/billingStatementModel.js";
import { JobServiceTypeSelect } from "../jobs/JobServiceTypeSelect.jsx";
import { serviceTypeLabel } from "../jobs/serviceTypeMessages.js";
import { schedulePasteCount, schedulePasteMessage } from "./schedulePasteMessages.js";

const informs = new Set(["stay", "otherTime", "nextDay"]);

const locales = { en: "en-US", pt: "pt-BR", es: "es-ES" };

/** "seg, 28 de dez." The year appears only when it is not this one, so a service in January stands out. */
export function dayWithWeekday(date, language) {
  const isThisYear = date.slice(0, 4) === localDateKey().slice(0, 4);
  const day = isThisYear
    ? new Intl.DateTimeFormat(locales[language] ?? "en-US", { day: "numeric", month: "short" }).format(new Date(`${date}T00:00:00`))
    : formatDate(date, null, language);
  return `${formatShortWeekday(date, language)}, ${day}`;
}

/** Typing a year goes through 0002, 0020 and 0202. Only a real year counts. */
function DateField({ label, value, onChange }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label>
      {label}
      <input type="date" value={draft} onChange={(event) => {
        setDraft(event.target.value);
        if (event.target.value >= "2000") onChange(event.target.value);
      }} />
    </label>
  );
}

function HouseSelect({ label, value = "", houses, onChange }) {
  const { translate } = useTranslation();
  return (
    <label className="paste-row__wide">
      {label}
      <select value={value} onChange={(event) => { if (event.target.value) onChange(event.target.value); }}>
        <option value="">{translate("jobs.chooseProperty")}</option>
        {houses.map((house) => (
          <option key={house.id} value={house.id}>
            {house.name || translate("properties.unnamed")}{house.address ? ` — ${house.address}` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

function Choices({ question, hint, options, onChoose }) {
  const titleId = useId();
  return (
    <div className="paste-row__question" role="group" aria-labelledby={titleId}>
      <p id={titleId}>{question}</p>
      <div className="paste-row__choices">
        {options.map(({ value, label }) => (
          <button key={value} className="button" type="button" onClick={() => onChoose(value)}>{label}</button>
        ))}
      </div>
      {hint && <p className="paste-row__hint">{hint}</p>}
    </div>
  );
}

/** One question at a time, answered in place. */
function Question({ row, houses, onChange, onChooseDateOrder }) {
  const { language } = useTranslation();
  const t = (key, values) => schedulePasteMessage(language, key, values);
  const days = (dates) => dates.map((date) => ({ value: date, label: dayWithWeekday(date, language) }));

  if (row.question === "price") return <p className="paste-row__question">{t("askPrice")}</p>;
  if (row.question === "house") {
    if (row.propertyOptions.length) {
      return <Choices question={t("askHouseOptions")} options={row.propertyOptions.map((house) => ({ value: house.id, label: house.name }))}
        onChoose={(propertyId) => onChange({ propertyId })} />;
    }
    return (
      <div className="paste-row__question">
        <HouseSelect label={row.houseText ? t("askHouse", { name: row.houseText }) : t("askHouseBlank")} houses={houses} onChange={(propertyId) => onChange({ propertyId })} />
      </div>
    );
  }
  if (row.dateOptions) {
    const { dmy, mdy } = row.dateOptions;
    return <Choices question={t("askDateChoice")} hint={t("askDateOrderHint")} options={days([dmy, mdy])}
      onChoose={(date) => onChooseDateOrder(date === dmy ? "dmy" : "mdy")} />;
  }
  if (row.dateChoices?.length) {
    return <Choices question={t("askDateChoice")} options={days(row.dateChoices)} onChoose={(date) => onChange({ date })} />;
  }
  return <div className="paste-row__question"><DateField label={t("askDate")} value="" onChange={(date) => onChange({ date })} /></div>;
}

function Notes({ row }) {
  const { language } = useTranslation();
  if (!row.notes.length) return null;
  const values = {
    stay: { date: row.stayFrom && dayWithWeekday(row.stayFrom, language) },
    otherTime: { time: formatServiceTime(row.existing?.scheduledStart, language) },
    nextDay: { date: row.nearby && dayWithWeekday(row.nearby.scheduledDate, language) },
  };
  return (
    <ul className="paste-row__notes">
      {row.notes.map((note) => (
        <li key={note} className={informs.has(note) ? undefined : "is-check"}>
          <Icon name={informs.has(note) ? "info" : "alert"} size={16} />
          <span>{schedulePasteMessage(language, note, values[note])}</span>
        </li>
      ))}
    </ul>
  );
}

function StateLabel({ row }) {
  const { language } = useTranslation();
  const [tone, icon, label] = {
    scheduled: ["neutral", "check", "scheduled"],
    check: ["attention", "alert", "check"],
    question: ["warning", "message", "answer"],
  }[row.question === "price" ? "check" : row.status] ?? [];
  return label ? <span className={`cf-tone--${tone}`}><span className="cf-state"><Icon name={icon} size={14} />{schedulePasteMessage(language, label)}</span></span> : null;
}

/** A service found in the text: what will be created, where it came from, and what still needs an answer. */
export function PastedServiceRow({ row, houses, disabled, onChange, onChooseDateOrder, onOpenJob }) {
  const { language, translate } = useTranslation();
  const [isEditing, setIsEditing] = useState(false);
  const editorRef = useRef(null);
  const id = useId();
  const t = (key, values) => schedulePasteMessage(language, key, values);
  // On a phone the fields open behind the create bar.
  useEffect(() => { if (isEditing) editorRef.current?.scrollIntoView?.({ block: "nearest" }); }, [isEditing]);

  const house = row.property?.name || row.houseText || t("unknownHouse");
  const day = row.date ? dayWithWeekday(row.date, language)
    : row.dateOptions ? t("or", { first: dayWithWeekday(row.dateOptions.dmy, language), second: dayWithWeekday(row.dateOptions.mdy, language) })
      : t("noDate");
  const time = formatServiceTime(row.time, language);
  const details = [serviceTypeLabel(language, row.serviceType), schedulePasteCount(language, "cleaners", row.cleanerCount)];
  if (row.guestName) details.push(t("guest", { name: row.guestName }));
  let prices = "";
  const amount = (mode, value, isEach) => {
    if (value === "") return t("noPrice");
    const price = formatPrice(Number(value), translate, language);
    return mode === PRICING_HOURLY ? t("perHour", { price }) : isEach ? t("each", { price }) : price;
  };
  if (row.prices && row.question !== "price") {
    const { clientMode, clientPrice, cleanerMode, cleanerPayout, fixedPerCleaner } = row.prices;
    prices = t("prices", {
      client: amount(clientMode, clientPrice),
      cleaner: amount(cleanerMode, cleanerPayout, fixedPerCleaner && row.cleanerCount > 1),
    });
  }

  return (
    <li className={`paste-row paste-row--${row.status}`} aria-labelledby={`${id}-house`}>
      <span className="paste-row__select">
        <input id={`${id}-select`} type="checkbox" checked={row.isSelected} disabled={disabled || !row.canCreate}
          aria-label={t("select", { house, date: day })} onChange={(event) => onChange({ isSelected: event.target.checked })} />
      </span>
      <div className="paste-row__main">
        <StateLabel row={row} />
        <h4 id={`${id}-house`}><label htmlFor={`${id}-select`}>{house}</label></h4>
        <p className="paste-row__when"><strong>{day}</strong> <span>{row.isTimeAssumed ? t("timeAssumed", { time }) : time}</span></p>
      </div>
      <div className="paste-row__actions">
        <button className="button button--small" type="button" disabled={disabled} aria-expanded={isEditing}
          aria-label={isEditing ? undefined : t("editHouse", { house })} onClick={() => setIsEditing(!isEditing)}>
          {t(isEditing ? "closeEdit" : "edit")}
        </button>
      </div>
      <div className="paste-row__more">
        <p className="paste-row__details"><span>{details.join(" · ")}</span> {prices && <span>{prices}</span>}</p>
        <p className="paste-row__source">“{[row.heading, row.source].filter(Boolean).join(" · ")}”</p>
        <Notes row={row} />
        {row.existing && <button className="button button--small" type="button" onClick={() => onOpenJob(row.existing)}>{t("openExisting")}</button>}
      </div>
      {row.question && !isEditing && !disabled && <Question row={row} houses={houses} onChange={onChange} onChooseDateOrder={onChooseDateOrder} />}
      {isEditing && !disabled && (
        <div className="paste-row__editor" ref={editorRef}>
          <HouseSelect label={translate("common.property")} value={row.property?.id} houses={houses} onChange={(propertyId) => onChange({ propertyId })} />
          <DateField label={translate("common.date")} value={row.date ?? ""} onChange={(date) => onChange({ date })} />
          <label>
            {translate("jobs.scheduledTime")}
            <input type="time" value={row.time} onChange={(event) => { if (event.target.value) onChange({ time: event.target.value }); }} />
          </label>
          <JobServiceTypeSelect value={row.serviceType} onChange={(event) => onChange({ serviceType: event.target.value })} />
          <label>
            {translate("jobs.cleanersNeeded")}
            <select value={row.cleanerCount} onChange={(event) => onChange({ cleanerCount: Number(event.target.value) })}>
              {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
            </select>
          </label>
        </div>
      )}
    </li>
  );
}
