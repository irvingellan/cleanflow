import { formatDate } from "../../lib/presentation.js";
import { reasonMessage } from "./weeklyClosePeriodMessages.js";
import { KnownSubtotal } from "./WeeklyCloseSummary.jsx";

const columns = [
  ["clientCharges", "knownClientCharges"],
  ["cleanerPayoutTotal", "knownCleanerPayoutTotal"],
  ["grossOperationalMargin", "knownGrossOperationalMargin"],
];

function ServiceRow({ job, money, language, translate }) {
  const cleaners = job.cleanerNames?.length ? job.cleanerNames : [translate("weeklyClose.cleanerNotResolved")];
  return (
    <li className="weekly-close-job">
      <dl>
        <div className="weekly-close-job__where">
          <dt>{translate("common.property")}</dt>
          <dd>
            <strong>{job.propertyName || translate("weeklyClose.unnamedProperty")}</strong>
            <small>{[formatDate(job.serviceDate, translate, language), ...cleaners].join(" · ")}</small>
          </dd>
        </div>
        <div className="weekly-close-job__charge">
          <dt>{translate("weeklyClose.clientCharge")}</dt>
          <dd>{money(job.clientCharge)}</dd>
        </div>
        <div className="weekly-close-job__pay">
          <dt>{translate("weeklyClose.cleanerPayout")}</dt>
          <dd>
            {money(job.cleanerPayout)}
            {job.cleanerShares?.length > 1 && job.cleanerShares.map((share, index) => (
              <small key={index}>
                {share.name || translate("weeklyClose.cleanerNotResolved")} · {money(share.amount)}
                {share.paidAmount !== null && <> · {translate("weeklyClose.status.PAID")} {money(share.paidAmount)}</>}
              </small>
            ))}
          </dd>
        </div>
        <div className="weekly-close-job__status">
          <dt>{translate("weeklyClose.payoutStatus")}</dt>
          <dd>
            <span className={`weekly-close-status weekly-close-status--${job.payoutStatus.toLowerCase()}`}>
              {translate(`weeklyClose.status.${job.payoutStatus}`)}
            </span>
          </dd>
        </div>
      </dl>
      {job.attentionReasons.length > 0 && (
        <ul className="weekly-close-reasons">
          {job.attentionReasons.map((reason) => <li key={reason}>{reasonMessage(reason, translate)}</li>)}
        </ul>
      )}
    </li>
  );
}

/** One card per client: the amount to charge first, then the services behind it. */
export function WeeklyCloseClients({ clients, money, language, translate, onOpenStatement }) {
  return (
    <section className="weekly-close-clients" aria-labelledby="weekly-close-clients-title">
      <div className="weekly-close-clients__head">
        <h3 id="weekly-close-clients-title">{translate("weeklyClose.byClient")}</h3>
        {columns.map(([field]) => <span key={field} aria-hidden="true">{translate(`weeklyClose.${field}`)}</span>)}
      </div>
      {clients.map((client) => (
        <details className="weekly-close-client" key={client.key}>
          <summary>
            <span>
              <strong>{client.clientName || translate("weeklyClose.unnamedClient")}</strong>
              <small>
                {translate(client.serviceCount === 1 ? "weeklyClose.serviceOne" : "weeklyClose.services", { count: client.serviceCount })}
                {client.attentionCount > 0 && ` · ${translate(client.attentionCount === 1 ? "weeklyClose.needsAttentionOne" : "weeklyClose.needsAttention", { count: client.attentionCount })}`}
              </small>
            </span>
            {columns.map(([field, known]) => (
              <span key={field} className={`weekly-close-client__${field}`}>
                <small className="weekly-close-client__label">{translate(`weeklyClose.${field}`)}</small>
                <strong data-incomplete={client[field] === null ? "" : undefined}>
                  {client[field] === null ? translate("weeklyClose.incomplete") : money(client[field])}
                </strong>
                <KnownSubtotal group={client} field={field} known={known} money={money} translate={translate} />
              </span>
            ))}
          </summary>
          {client.clientId && (
            <button className="button button--secondary weekly-close-client__statement" type="button" onClick={() => onOpenStatement(client)}>
              {translate("clientStatement.open")}
            </button>
          )}
          <ul className="weekly-close-services">
            {client.jobs.map((job) => <ServiceRow key={job.id} job={job} money={money} language={language} translate={translate} />)}
          </ul>
        </details>
      ))}
    </section>
  );
}
