import { Fragment, useId, useState } from "react";
import { serviceTypes } from "../../../functions/src/serviceTypes.js";
import { MoneyInput } from "../../components/MoneyInput.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { maxCleanersPerJob } from "../jobs/offerSlots.js";
import { serviceTypeLabel, serviceTypeMessage } from "../jobs/serviceTypeMessages.js";
import { HourlyHint } from "../pricing/HourlyHint.jsx";
import { defaultHourlyRates } from "../pricing/hourlyDefaults.js";
import { resolveJobPricing } from "../pricing/pricingModel.js";
import { formatCleanerRate, formatPricingRate, pricingMessage } from "../pricing/pricingMessages.js";
import { parseRateRow, rateRowDraft } from "./propertyRateForm.js";
import "./propertyServiceRates.css";

const teamSizes = Array.from({ length: maxCleanersPerJob }, (_, index) => index + 1);

/** Prices by service type. With `onChange` every type can be edited; to read, only the ones with a price have a row. */
export function PropertyServiceRates({ property, drafts = {}, onChange }) {
  const { language, translate } = useTranslation();
  const [editing, setEditing] = useState(null);
  const region = useId();
  const msg = (key, values) => pricingMessage(language, key, values);
  const rows = serviceTypes.map((type) => ({ type, label: serviceTypeLabel(language, type), ...rowPricing(type, property, drafts[type]) }));
  const shown = onChange ? rows : rows.filter(({ pricing }) => [pricing.client, pricing.cleaner].some(isReady));
  const others = rows.filter((row) => !shown.includes(row)).map(({ label }) => label);

  return (
    <section className="property-rates" aria-labelledby={region}>
      <h3 id={region}>{msg("title")}</h3>
      {onChange && <><p>{msg("defaults")}</p><p>{msg("splitRule")}</p></>}
      {shown.length > 0 && <table aria-labelledby={region}>
        <thead><tr>
          <th scope="col">{serviceTypeMessage(language, "field")}</th>
          <th scope="col">{msg("client")}</th><th scope="col">{msg("cleaner")}</th>
        </tr></thead>
        <tbody>
          {shown.map(({ type, label, pricing, teams }) => {
            const open = editing === type;
            return (
              <Fragment key={type}>
                <tr>
                  <th scope="row">{label}
                    {onChange && <button className="property-rates__edit" type="button"
                      aria-label={`${msg(open ? "close" : "edit")} · ${label}`} aria-expanded={open}
                      onClick={() => setEditing(open ? null : type)}>{msg(open ? "close" : "edit")}</button>}
                  </th>
                  <td className={isReady(pricing.client) ? undefined : "is-unset"}>
                    {formatPricingRate(pricing.client, language, translate)}
                  </td>
                  <td className={isReady(pricing.cleaner) ? undefined : "is-unset"}>
                    {formatCleanerRate(pricing.cleaner, language, translate)}
                    {teams.map(({ count, rate }) => (
                      <small key={count}>{msg("teamSummary", { count, value: formatPricingRate(rate, language, translate) })}</small>
                    ))}
                  </td>
                </tr>
                {onChange && open && <tr><td colSpan="3" className="property-rates__editor">
                  <RateEditor draft={drafts[type] || rateRowDraft(property?.serviceRates?.[type])} msg={msg}
                    onChange={(value) => onChange(type, value)} />
                </td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </table>}
      {!onChange && (shown.length > 0
        ? <>{others.length > 0 && <p>{msg("noPriceFor", { types: others.join(", ") })}</p>}<p>{msg("splitRule")}</p></>
        : <p>{msg("noPrices")}</p>)}
    </section>
  );
}

const isReady = (rate) => rate.state === "ready";

/** What this service type costs with the values being typed, and what each team size pays. */
function rowPricing(type, property, draft) {
  const parsed = draft ? parseRateRow(draft) : { row: property?.serviceRates?.[type] };
  const rates = { ...property?.serviceRates };
  if (parsed.error || (parsed.row && Object.keys(parsed.row).length)) rates[type] = parsed.row || {};
  else delete rates[type];
  const resolve = (cleanerCount) => resolveJobPricing(
    { serviceType: type }, { property: { ...property, serviceRates: rates }, cleanerCount },
  );
  return {
    pricing: resolve(null),
    teams: Object.keys(rates[type]?.cleaner?.byCleanerCount ?? {}).map((count) => ({ count, rate: resolve(Number(count)).cleaner })),
  };
}

function RateEditor({ draft, msg, onChange }) {
  const [size, setSize] = useState(() => Object.keys(draft.cleaner.byCleanerCount)[0] || "2");
  function update(side, fields) {
    onChange({ ...draft, [side]: { ...draft[side], ...fields } });
  }
  return (
    <div className="property-rates__fields">
      {["client", "cleaner"].map((side) => (
        <fieldset key={side}>
          <legend>{msg(side)}</legend>
          <label>{msg("mode")}
            <select value={draft[side].mode} onChange={(event) => update(side, {
              mode: event.target.value,
              ...(event.target.value === "HOURLY" && draft[side].mode !== "HOURLY" ? { amount: defaultHourlyRates[side] } : {}),
            })}>
              <option value="FIXED">{msg("fixed")}</option><option value="HOURLY">{msg("hourly")}</option>
            </select>
          </label>
          <label>{msg(side === "cleaner"
            ? draft.cleaner.mode === "HOURLY" ? "cleanerHourlyRate" : "cleanerHouseAmount"
            : draft.client.mode === "HOURLY" ? "clientHourlyRate" : "amount")}
            <MoneyInput type="text" value={draft[side].amount}
              onChange={(event) => update(side, { amount: event.target.value })} />
          </label>
          <HourlyHint side={side} mode={draft[side].mode} amount={draft[side].amount}
            onUseHourly={() => update(side, { mode: "HOURLY" })} />
          {side === "cleaner" && <details>
            <summary>{msg("teamRates")}</summary>
            <label>{msg("teamSize")}
              <select value={size} onChange={(event) => setSize(event.target.value)}>
                {teamSizes.map((count) => <option key={count} value={count}>{count}</option>)}
              </select>
            </label>
            <label>{msg(draft.cleaner.mode === "HOURLY" ? "teamHourlyRate" : "teamAmount")}
              <MoneyInput type="text" value={draft.cleaner.byCleanerCount[size] ?? ""}
                onChange={(event) => update(side, { byCleanerCount: { ...draft.cleaner.byCleanerCount, [size]: event.target.value } })} />
            </label>
          </details>}
        </fieldset>
      ))}
    </div>
  );
}
