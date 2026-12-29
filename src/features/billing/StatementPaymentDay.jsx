import { useRef, useState } from "react";
import { isPaymentDate } from "./statementDocument.js";
import { saveClientPaymentWeekday } from "./statementRecords.js";

const locales = { en: "en-US", pt: "pt-BR", es: "es-ES" };
const mondayFirst = [1, 2, 3, 4, 5, 6, 0];
const aSunday = Date.UTC(2026, 0, 4);
const dayMilliseconds = 86_400_000;
const inAWeek = (today) => new Date(Date.parse(`${today}T00:00:00Z`) + 7 * dayMilliseconds).toISOString().slice(0, 10);

function weekdayName(weekday, language) {
  const name = new Intl.DateTimeFormat(locales[language] ?? locales.en, { weekday: "long", timeZone: "UTC" })
    .format(aSunday + weekday * dayMilliseconds);
  return name[0].toUpperCase() + name.slice(1);
}

/**
 * When this client pays: a day of the week, kept with the client for the next invoices, or one date
 * for this invoice only. `due` is `{ weekday }` or `{ date }`, the date as it was typed, and `dueOn`
 * the date the sheet shows. `kept` is the day the client's record has, and `onKept` tells a new one.
 */
export function StatementPaymentDay({ clientId, due, dueOn, kept, onKept, today, onDue, language, translate }) {
  const [isKeeping, setIsKeeping] = useState(false);
  const saving = useRef(Promise.resolve());
  const latest = useRef(0);
  const isOnce = due.date !== undefined;

  function choose(value) {
    if (value === "once") return onDue({ date: dueOn || inAWeek(today) });
    const weekday = value === "" ? null : Number(value);
    const choice = latest.current + 1;
    latest.current = choice;
    setIsKeeping(true);
    onDue({ weekday });
    // One after the other, so the last day chosen is the one that stays.
    saving.current = saving.current.then(() => saveClientPaymentWeekday(clientId, weekday))
      .then(() => onKept(weekday), () => {})
      .then(() => { if (choice === latest.current) setIsKeeping(false); });
    return undefined;
  }

  return (
    <>
      <label>{translate("clientStatement.paymentDay")}
        <select value={isOnce ? "once" : due.weekday ?? ""} onChange={(event) => choose(event.target.value)}>
          <option value="">{translate("clientStatement.paymentDay.none")}</option>
          {mondayFirst.map((weekday) => <option key={weekday} value={weekday}>{weekdayName(weekday, language)}</option>)}
          <option value="once">{translate("clientStatement.paymentDay.once")}</option>
        </select>
      </label>
      {isOnce && (
        <label>{translate("clientStatement.paymentDay.date")}
          <input type="date" min={today} value={due.date} onChange={(event) => onDue({ date: event.target.value })} />
        </label>
      )}
      {isOnce && !isPaymentDate(due.date, today) && <p className="form-error" role="alert">{translate("clientStatement.paymentDay.invalid")}</p>}
      {!isOnce && isKeeping && <small>{translate("clientStatement.paymentDay.keeping")}</small>}
      {!isOnce && !isKeeping && due.weekday !== kept && <p className="form-error" role="alert">{translate("clientStatement.paymentDay.notKept")}</p>}
      {!isOnce && !isKeeping && due.weekday === kept && kept !== null && <small>{translate("clientStatement.paymentDay.kept")}</small>}
    </>
  );
}
