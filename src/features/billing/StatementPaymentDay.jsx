import { useRef, useState } from "react";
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
 * for this invoice only. `due` is `{ weekday }` or `{ date }`, and `dueOn` the date the sheet shows.
 * A date still being typed stays here: the sheet always has the last good one.
 */
export function StatementPaymentDay({ clientId, due, dueOn, today, onDue, language, translate }) {
  const [keeping, setKeeping] = useState("kept");
  const [typed, setTyped] = useState(due.date ?? "");
  const saving = useRef(Promise.resolve());
  const latest = useRef(0);
  const isOnce = due.date !== undefined;
  const isDueDate = (date) => date.length === today.length && date >= today;

  function type(date) {
    setTyped(date);
    if (isDueDate(date)) onDue({ date });
  }

  function choose(value) {
    if (value === "once") return type(dueOn || inAWeek(today));
    const weekday = value === "" ? null : Number(value);
    const choice = latest.current + 1;
    latest.current = choice;
    const answer = (outcome) => () => { if (choice === latest.current) setKeeping(outcome); };
    setKeeping("keeping");
    onDue({ weekday });
    // One after the other, so the last day chosen is the one that stays.
    saving.current = saving.current.then(() => saveClientPaymentWeekday(clientId, weekday))
      .then(answer("kept"), answer("notKept"));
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
          <input type="date" min={today} value={typed} onChange={(event) => type(event.target.value)} />
        </label>
      )}
      {isOnce && !isDueDate(typed) && <p className="form-error" role="alert">{translate("clientStatement.paymentDay.invalid")}</p>}
      {!isOnce && keeping === "notKept" && <p className="form-error" role="alert">{translate("clientStatement.paymentDay.notKept")}</p>}
      {!isOnce && keeping === "keeping" && <small>{translate("clientStatement.paymentDay.keeping")}</small>}
      {!isOnce && keeping === "kept" && due.weekday != null && <small>{translate("clientStatement.paymentDay.kept")}</small>}
    </>
  );
}
