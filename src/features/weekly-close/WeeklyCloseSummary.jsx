import { Icon } from "../../components/Icon.jsx";
import { splitClientTotal } from "./weeklyCloseSplit.js";

// Field of the total, its known subtotal, and the part of the bar it names.
const rows = [
  ["clientCharges", "knownClientCharges", "total"],
  ["cleanerPayoutTotal", "knownCleanerPayoutTotal", "cleaners"],
  ["cleanerPaidTotal", "knownCleanerPaidTotal", "paid"],
  ["cleanerOutstandingTotal", "knownCleanerOutstandingTotal", "due"],
  ["grossOperationalMargin", "knownGrossOperationalMargin", "company"],
];

const isPayment = (field) => field === "cleanerPaidTotal" || field === "cleanerOutstandingTotal";

/** The part of an incomplete total that is already known. */
export function KnownSubtotal({ group, field, known, money, translate }) {
  // Charge, pay and margin subtotals are comparable only when the loaded services have both amounts.
  const isComparable = isPayment(field) || group.missingGrossMarginCount === 0;
  if (group[field] !== null || group[known] === null || !isComparable || group.completedServiceCount === 0) return null;
  return <small>{translate("weeklyClose.knownSubtotal", { amount: money(group[known]) })}</small>;
}

/** How many services an incomplete total waits for. */
function MissingCount({ group, field, translate }) {
  const { missingClientPriceCount, missingCleanerPayoutCount, missingGrossMarginCount, unknownPayoutCount } = group;
  const count = field === "clientCharges" ? missingClientPriceCount
    : field === "cleanerPayoutTotal" ? missingCleanerPayoutCount
      : field === "grossOperationalMargin" ? missingGrossMarginCount : unknownPayoutCount;
  // The cleaners' part, one line above, already says it.
  const isRepeated = isPayment(field) && unknownPayoutCount === missingCleanerPayoutCount;
  if (group[field] !== null || count === 0 || isRepeated) return null;
  return <small>{translate(count === 1 ? "weeklyClose.pendingService" : "weeklyClose.pendingServices", { count })}</small>;
}

function Exclusions({ excluded, translate }) {
  const reasons = Object.entries(excluded).filter(([, count]) => count > 0);
  if (!reasons.length) return null;
  const count = reasons.reduce((total, [, value]) => total + value, 0);
  return (
    <details className="weekly-close-exclusions">
      <summary>{translate(count === 1 ? "weeklyClose.excludedSummaryOne" : "weeklyClose.excludedSummary", { count })}</summary>
      <ul>{reasons.map(([reason, value]) => <li key={reason}>{translate(`weeklyClose.excluded.${reason}`, { count: value })}</li>)}</ul>
    </details>
  );
}

function Status({ totals, isPartial, translate, t }) {
  const { attentionCount, unknownPayoutCount } = totals;
  if (attentionCount > 0) {
    return (
      <p className="weekly-close-attention" role="status">
        {t(attentionCount === 1 ? "attentionOne" : "attention", { count: attentionCount })}
        {unknownPayoutCount === 1 && ` ${t("oneUnknownPayout")}`}
        {unknownPayoutCount > 1 && ` ${translate("weeklyClose.unknownPayoutSummary", { count: unknownPayoutCount })}`}
      </p>
    );
  }
  const isComplete = totals.completedServiceCount > 0 && totals.grossOperationalMargin !== null && !isPartial;
  if (!isComplete) return null;
  return <p className="weekly-close-complete" role="status"><Icon name="checkCircle" size={18} />{translate("weeklyClose.completeData")}</p>;
}

/** The account of the period, read like a receipt: what clients are charged, what goes to cleaners, what stays. */
export function WeeklyCloseSummary({ totals, excluded, isPartial, money, translate, t }) {
  const parts = splitClientTotal(totals);
  // Without these records the totals are withheld, so the reason stays in sight.
  const isWithheld = Boolean(excluded) && excluded.conflictingDuplicate + excluded.missingId > 0;
  return (
    <div className="period-page__card weekly-close-summary">
      <dl className="weekly-close-metrics" data-split={parts ? "" : undefined}>
        <div className="weekly-close-metrics__count">
          <dt>{isPartial ? t("loadedCount") : translate("weeklyClose.completedServiceCount")}</dt>
          <dd>{totals.completedServiceCount}</dd>
        </div>
        {rows.map(([field, known, part]) => (
          <div key={field} className={`weekly-close-metrics__${part}`}>
            <dt>{translate(`weeklyClose.${field}`)}</dt>
            <dd data-incomplete={totals[field] === null ? "" : undefined}>
              {totals[field] === null ? translate("weeklyClose.incomplete") : money(totals[field])}
              {part === "total" && parts && (
                <span className="weekly-close-split" aria-hidden="true">
                  {parts.map(([name, amount]) => <span key={name} data-part={name} style={{ flexGrow: amount }} />)}
                </span>
              )}
            </dd>
            <KnownSubtotal group={totals} field={field} known={known} money={money} translate={translate} />
            <MissingCount group={totals} field={field} translate={translate} />
          </div>
        ))}
      </dl>
      <Status totals={totals} isPartial={isPartial} translate={translate} t={t} />
      {isWithheld && <Exclusions excluded={excluded} translate={translate} />}
      <details className="weekly-close-how">
        <summary>{translate("weeklyClose.how")}</summary>
        <p>{t("dateRule")}</p>
        <p>{t("marginDefinition")}</p>
        <p>{translate("weeklyClose.externalPayments")}</p>
        {excluded && !isWithheld && <Exclusions excluded={excluded} translate={translate} />}
      </details>
    </div>
  );
}
