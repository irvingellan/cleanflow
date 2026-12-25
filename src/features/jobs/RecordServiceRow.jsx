import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatOperationalStatus, formatPrice } from "../../lib/presentation.js";
import { serviceToday } from "../weekly-close/weeklyCloseModel.js";
import { serviceWhen } from "./recordServices.js";

/**
 * One service in a property, client or cleaner page: the whole card opens it.
 * Each page says `who` it does not name yet and which amount matters there.
 * `usualStatus` goes without saying in its list, so only the exceptions show one.
 */
export function RecordServiceRow({
  job, who = [], amount = null, amountLabel, isAmountObvious = false, usualStatus = null, today = serviceToday(), onOpen,
}) {
  const { language, translate } = useTranslation();
  const names = who.filter(Boolean).join(" · ");

  return (
    <button className="record-service" type="button" onClick={() => onOpen(job)}>
      <strong className="record-service__when">{serviceWhen(job, today, language)}</strong>{" "}
      {job.operationalStatus !== usualStatus && (
        <span className="status-badge" data-stage={job.operationalStatus}>
          {formatOperationalStatus(job.operationalStatus, translate)}
        </span>
      )}{" "}
      <span className="record-service__detail">
        <span>{names}</span>{" "}
        {amount !== null && (
          <span className="record-service__amount">
            <span className={isAmountObvious ? "visually-hidden" : undefined}>{amountLabel}:</span>{" "}
            <b>{formatPrice(amount, translate)}</b>
          </span>
        )}
      </span>
      <Icon name="chevronR" size={18} className="record-service__open" />
    </button>
  );
}
