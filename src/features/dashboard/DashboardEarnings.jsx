import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";

const locales = { pt: "pt-BR", es: "es-US" };

function money(amount, language) {
  return new Intl.NumberFormat(locales[language] || "en-US", { style: "currency", currency: "USD" }).format(amount);
}

function periodLabel({ start, end }, language) {
  const format = new Intl.DateTimeFormat(locales[language] || "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${format.format(new Date(`${start}T00:00:00Z`))} – ${format.format(new Date(`${end}T00:00:00Z`))}`;
}

function Amount({ value, known, language, translate }) {
  if (value !== null && value !== undefined) return <dd data-numeric>{money(value, language)}</dd>;
  return (
    <dd className="dashboard-earnings__incomplete">
      {translate("dashboard.earnings.incomplete")}
      {known !== null && known !== undefined && <small>{translate("dashboard.earnings.known", { amount: money(known, language) })}</small>}
    </dd>
  );
}

function EarningsPeriod({ titleKey, summary, onOpen, language, translate }) {
  const { overall, period } = summary;
  const range = periodLabel(period, language);
  const count = overall.completedServiceCount;
  return (
    <div className="dashboard-earnings__period">
      <div className="dashboard-earnings__head">
        <strong>{translate(titleKey)}</strong>
        <span>{range}</span>
      </div>
      <dl className="dashboard-earnings__figures">
        <div className="dashboard-earnings__margin">
          <dt>{translate("dashboard.earnings.margin")}</dt>
          <Amount value={overall.grossOperationalMargin} known={overall.knownGrossOperationalMargin} language={language} translate={translate} />
        </div>
        <div>
          <dt>{translate("dashboard.earnings.charges")}</dt>
          <Amount value={overall.clientCharges} known={overall.knownClientCharges} language={language} translate={translate} />
        </div>
        <div>
          <dt>{translate("dashboard.earnings.payout")}</dt>
          <Amount value={overall.cleanerPayoutTotal} known={overall.knownCleanerPayoutTotal} language={language} translate={translate} />
        </div>
      </dl>
      <div className="dashboard-earnings__foot">
        <small>{translate(count === 1 ? "dashboard.earnings.servicesOne" : "dashboard.earnings.services", { count })}</small>
        {onOpen && (
          <button className="button button--small" type="button" onClick={() => onOpen(period)}
            aria-label={translate("dashboard.earnings.openFor", { period: `${translate(titleKey)} (${range})` })}>
            {translate("dashboard.earnings.open")} <Icon name="arrowR" size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Week and month earnings on Home: gross margin, client charges and cleaner pay
 * for completed services, taken from the Weekly close model so both screens
 * always agree. Unknown amounts say "Incomplete" with the known subtotal; they
 * are never shown as zero.
 */
export function DashboardEarnings({ earnings, placement, onOpen }) {
  const { language, translate } = useTranslation();
  if (!earnings || earnings.status === "idle") return null;
  const titleId = `dashboard-earnings-title-${placement}`;
  const ready = earnings.week && earnings.month && ["ready", "refreshing"].includes(earnings.status);
  return (
    <section className={`dashboard-earnings dashboard-earnings--${placement}`} aria-labelledby={titleId}
      aria-busy={earnings.status === "loading" || earnings.status === "refreshing"}>
      <div className="dashboard-earnings__header">
        <h3 id={titleId}><Icon name="dollar" size={18} />{translate("dashboard.earnings.title")}</h3>
        <p className="cf-block__subtitle">{translate("dashboard.earnings.subtitle")}</p>
      </div>
      {earnings.status === "loading" && <p className="dashboard-earnings__state" role="status">{translate("dashboard.earnings.loading")}</p>}
      {earnings.status === "error" && (
        <div className="dashboard-earnings__state" role="alert">
          <span>{translate("dashboard.earnings.error")}</span>
          <button className="button button--small" type="button" onClick={earnings.reload}>{translate("dashboard.earnings.retry")}</button>
        </div>
      )}
      {ready && (
        <div className="dashboard-earnings__periods">
          <EarningsPeriod titleKey="dashboard.earnings.week" summary={earnings.week} onOpen={onOpen} language={language} translate={translate} />
          <EarningsPeriod titleKey="dashboard.earnings.month" summary={earnings.month} onOpen={onOpen} language={language} translate={translate} />
        </div>
      )}
    </section>
  );
}
