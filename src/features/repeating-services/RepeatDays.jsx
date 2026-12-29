import { useId } from "react";
import { formatDate } from "../../lib/presentation.js";
import { useTranslation } from "../../i18n/translations.js";
import { localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { weekdayOf } from "./repeatDates.js";
import { monthTitle, repeatMessage, weekdayName } from "./repeatMessages.js";
import "./repeatingServices.css";

const locales = { en: "en-US", pt: "pt-BR", es: "es-ES" };

function fullDay(date, language) {
  return new Intl.DateTimeFormat(locales[language] ?? "en-US", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

function byMonth(days) {
  const months = new Map();
  for (const day of days) {
    const month = day.date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), day]);
  }
  return [...months];
}

/**
 * Days as buttons, by month: one tap leaves a day out or brings it back.
 * `warning` on a day is what to know about it; `summary` says what is marked, in words.
 */
export function RepeatDays({ days, title, summary, detail = "", disabled = false, onToggle }) {
  const { language } = useTranslation();
  const titleId = useId();
  const today = localDateKey();

  return (
    <div className="repeat-days" role="group" aria-labelledby={titleId}>
      <h4 id={titleId} className="visually-hidden">{title}</h4>
      <div>
        <p className="repeat-days__summary" aria-live="polite">{summary}</p>
        {detail && <p>{detail}</p>}
      </div>
      {byMonth(days).map(([month, list]) => (
        <div key={month} className="repeat-days__month">
          <h5>{monthTitle(list[0].date, today, language)}</h5>
          <ul>
            {list.map(({ key, date, isSelected, warning }) => (
              <li key={key ?? date}>
                <button type="button" className={`repeat-chip${warning ? " repeat-chip--warning" : ""}`} aria-pressed={isSelected}
                  aria-label={[fullDay(date, language), warning].filter(Boolean).join(", ")}
                  disabled={disabled} onClick={() => onToggle(key ?? date, !isSelected)}>
                  <span>{weekdayName(weekdayOf(date), language, "short")}</span> <strong>{Number(date.slice(8))}</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** "9 serviços, até 2 de mar. de 2027" */
export function selectedSummary(days, language) {
  const selected = days.filter((day) => day.isSelected);
  if (!selected.length) return repeatMessage(language, "summaryNone");
  return repeatMessage(language, "summary", { count: selected.length, date: formatDate(selected.at(-1).date, null, language) });
}
