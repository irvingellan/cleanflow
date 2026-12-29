import { useId } from "react";
import { formatDate } from "../../lib/presentation.js";
import { useTranslation } from "../../i18n/translations.js";
import { maxRepeatServices, repeatFrequencies, repeatMonths, repeatUntil, weekdayOf } from "./repeatDates.js";
import { repeatLabel, repeatMessage, weekdayName } from "./repeatMessages.js";
import { RepeatDays, selectedSummary } from "./RepeatDays.jsx";

const weekFromMonday = [1, 2, 3, 4, 5, 6, 0];

function Weekdays({ draft, start, disabled }) {
  const { language } = useTranslation();
  const titleId = useId();
  const first = weekdayOf(start);
  return (
    <div className="repeat-weekdays" role="group" aria-labelledby={titleId}>
      <p id={titleId}>{repeatMessage(language, "weekdays")}</p>
      <div>
        {weekFromMonday.map((weekday) => {
          const name = weekdayName(weekday, language);
          return (
            <button key={weekday} type="button" className="repeat-chip" aria-pressed={draft.weekdays.includes(weekday)}
              aria-label={weekday === first ? repeatMessage(language, "weekdayLocked", { day: name }) : name}
              disabled={disabled || weekday === first} onClick={() => draft.toggleWeekday(weekday)}>
              {weekdayName(weekday, language, "short")}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** How far ahead, the days it gives, what the house already has on them, and a `note` about what will be created. */
export function RepeatPlan({ draft, note = "", disabled = false }) {
  const { language } = useTranslation();
  const t = (key, values) => repeatMessage(language, key, values);
  const days = draft.days.map((day) => (day.existing ? { ...day, warning: t("dayTaken") } : day));
  const leftOut = days.filter((day) => day.existing && !day.isSelected).length;

  return (
    <>
      <label>
        {t("until")}
        <select value={draft.months} disabled={disabled} onChange={(event) => draft.setMonths(Number(event.target.value))}>
          {repeatMonths.map((months) => (
            <option key={months} value={months}>
              {t("untilOption", { count: months, months, date: formatDate(repeatUntil(draft.from, months), null, language) })}
            </option>
          ))}
        </select>
      </label>
      <RepeatDays days={days} title={t("days")} summary={selectedSummary(days, language)} detail={repeatLabel(draft.rule, language)}
        disabled={disabled} onToggle={draft.toggleDay} />
      <div className="repeat-notes">
        {leftOut > 0 && <p className="repeat-notes__check">{t("existing", { count: leftOut })}</p>}
        {draft.agendaState === "loading" && <p role="status">{t("checkingAgenda")}</p>}
        {draft.agendaState === "error" && <p className="repeat-notes__check" role="status">{t("agendaError")}</p>}
        {draft.agendaState === "partial" && <p className="repeat-notes__check" role="status">{t("agendaPartial")}</p>}
        {draft.isCut && <p className="repeat-notes__check">{t("cut", { count: maxRepeatServices })}</p>}
        <p>{t("daysHint")} {t("laterHint")}</p>
        {note && <p>{note}</p>}
      </div>
    </>
  );
}

/** The rule and its days. `start` is the date of the first service, still empty while she did not choose it. */
export function RepeatFields({ draft, start, note = "", disabled = false }) {
  const { language } = useTranslation();
  const t = (key, values) => repeatMessage(language, key, values);

  return (
    <>
      <label className="form-page__wide">
        {t("repeat")}
        <select value={draft.frequency} disabled={disabled} onChange={(event) => draft.setFrequency(event.target.value)}>
          <option value="">{t("never")}</option>
          {repeatFrequencies.map((frequency) => <option key={frequency} value={frequency}>{t(frequency)}</option>)}
        </select>
      </label>
      {draft.frequency && (
        <div className="repeat-fields">
          {!draft.rule ? <p>{t("needDate")}</p> : (
            <>
              {draft.frequency !== "MONTHLY" && <Weekdays draft={draft} start={start} disabled={disabled} />}
              <RepeatPlan draft={draft} note={note} disabled={disabled} />
            </>
          )}
        </div>
      )}
    </>
  );
}
