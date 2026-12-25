import { useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { PhoneFold } from "../../components/PhoneFold.jsx";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { formatDateRange } from "../../lib/presentation.js";
import {
  currentServiceMonth, currentServiceWeek, previousServiceWeek, servicePeriod, shiftServiceWeek,
} from "./weeklyCloseModel.js";
import "./weeklyClose.css";

const isSame = (one, other) => one.start === other.start && one.end === other.end;

/** The dates on screen: one step to the week before or after, any other dates behind one button, and, with `onSelectClient`, one client. */
export function WeeklyClosePeriod({ period, onChange, clients, selectedClient, onSelectClient, language, translate, t }) {
  const [dates, setDates] = useState(period);
  const [invalidDates, setInvalidDates] = useState(false);
  const thisWeek = currentServiceWeek();
  const next = shiftServiceWeek(period.end, 1);
  const name = [["thisWeek", thisWeek], ["lastWeek", previousServiceWeek()], ["thisMonth", currentServiceMonth()]]
    .find(([, dates]) => isSame(dates, period))?.[0];

  const show = (chosen) => {
    setDates(chosen);
    setInvalidDates(false);
    if (!isSame(chosen, period)) onChange(chosen);
  };
  const applyDates = (event) => {
    event.preventDefault();
    try { show(servicePeriod(dates)); }
    catch { setInvalidDates(true); }
  };
  const setDate = (field) => (event) => {
    const { value } = event.target;
    setDates((old) => ({ ...old, [field]: value }));
    setInvalidDates(false);
  };

  return (
    <>
      <form className="period-page__card weekly-close-period" onSubmit={applyDates} noValidate>
        <div className="weekly-close-period__step">
          <button className="cf-icon-button" type="button" aria-label={translate("weeklyClose.previous")}
            onClick={() => show(shiftServiceWeek(period.start, -1))}><Icon name="chevronL" size={22} /></button>
          <p className="weekly-close-period__range" aria-live="polite">
            {name && <span>{translate(`weeklyClose.${name}`)}</span>}
            <strong>{formatDateRange(period.start, period.end, language)}</strong>
          </p>
          <button className="cf-icon-button" type="button" aria-label={translate("weeklyClose.next")}
            disabled={next.start > thisWeek.start} onClick={() => show(next)}><Icon name="chevronR" size={22} /></button>
        </div>
        <button className="button button--secondary weekly-close-period__now" type="button"
          aria-pressed={name === "thisWeek"} onClick={() => show(thisWeek)}>{translate("weeklyClose.thisWeek")}</button>
        <PhoneFold always label={t("chooseDates")} className="weekly-close-period__dates">
          <label>{t("start")}
            <input type="date" value={dates.start} aria-invalid={invalidDates} onChange={setDate("start")} />
          </label>
          <label>{t("end")}
            <input type="date" value={dates.end} aria-invalid={invalidDates} onChange={setDate("end")} />
          </label>
          <button className="button button--secondary" type="submit">{t("apply")}</button>
        </PhoneFold>
        {onSelectClient && <div className="weekly-close-period__client">
          <label htmlFor="weekly-close-client-filter">{t("client")}</label>
          <select id="weekly-close-client-filter" value={selectedClient} disabled={!clients?.length}
            onChange={(event) => onSelectClient(event.target.value)}>
            <option value="">{t("allClients")}</option>
            {clients?.map((client) => (
              <option key={client.key} value={client.key}>{client.clientName || t("unnamedClient")}</option>
            ))}
          </select>
        </div>}
      </form>
      {invalidDates && <StateCard message={t("invalidPeriod")} status="alert" isError />}
    </>
  );
}
