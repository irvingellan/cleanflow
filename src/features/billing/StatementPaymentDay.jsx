import { useRef, useState } from "react";
import { saveClientPaymentWeekday } from "./statementRecords.js";

const locales = { en: "en-US", pt: "pt-BR", es: "es-ES" };
const mondayFirst = [1, 2, 3, 4, 5, 6, 0];
const aSunday = Date.UTC(2026, 0, 4);
const dayMilliseconds = 86_400_000;

function weekdayName(weekday, language) {
  const name = new Intl.DateTimeFormat(locales[language] ?? locales.en, { weekday: "long", timeZone: "UTC" })
    .format(aSunday + weekday * dayMilliseconds);
  return name[0].toUpperCase() + name.slice(1);
}

/**
 * When this client pays: a day of the week, kept with the client for the next invoices, or one date
 * for this invoice only. `due` is `{ weekday }` or `{ date }`, and `dueOn` the date the sheet shows.
 */
export function StatementPaymentDay({ clientId, due, dueOn, onDue, language, translate }) {
  const [isKept, setIsKept] = useState(true);
  const saving = useRef(Promise.resolve());
  const isOnce = due.date !== undefined;

  function choose(value) {
    setIsKept(true);
    if (value === "once") return onDue({ date: dueOn });
    const weekday = value === "" ? null : Number(value);
    onDue({ weekday });
    // One after the other, so the last day chosen is the one that stays.
    saving.current = saving.current.then(() => saveClientPaymentWeekday(clientId, weekday))
      .then(() => setIsKept(true), () => setIsKept(false));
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
          <input type="date" value={due.date} onChange={(event) => onDue({ date: event.target.value })} />
        </label>
      )}
      {!isKept && <p className="form-error" role="alert">{translate("clientStatement.paymentDay.notKept")}</p>}
      {isKept && !isOnce && due.weekday != null && <small>{translate("clientStatement.paymentDay.kept")}</small>}
    </>
  );
}
