import { useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatDate } from "../../lib/presentation.js";
import { localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { normalizeRepeat } from "./repeatDates.js";
import { repeatLabel, repeatMessage } from "./repeatMessages.js";
import { repeatEnding } from "./repeatSeries.js";

const nearest = 3;

/** On Home: the houses whose dates run out, before a client is forgotten. Each row opens the last service. */
export function EndingRepeats({ services, onOpen }) {
  const { language, translate } = useTranslation();
  const t = (key, values) => repeatMessage(language, key, values);
  const [showsAll, setShowsAll] = useState(false);
  const today = localDateKey();
  const rows = services.map((service) => ({ service, rule: normalizeRepeat(service.repeat) }))
    .filter(({ rule }) => rule?.endsOn).sort((first, second) => first.rule.endsOn.localeCompare(second.rule.endsOn));
  if (!rows.length) return null;

  return (
    <section className="cf-block" aria-labelledby="home-repeats-title">
      <div className="cf-block__header">
        <div>
          <h3 id="home-repeats-title">{t("homeTitle")}</h3>
          <p className="cf-block__subtitle">{t("homeHint")}</p>
        </div>
      </div>
      <div className="cf-queue">
        {(showsAll ? rows : rows.slice(0, nearest)).map(({ service, rule }) => (
          <button key={service.id} className="cf-queue-row cf-tone--attention" type="button" onClick={() => onOpen(service, "repeat")}>
            <span className="cf-state">
              <Icon name="calendar" size={16} />
              {t(repeatEnding(rule.endsOn, today) === "past" ? "homeEnded" : "homeEnds", { date: formatDate(rule.endsOn, null, language) })}
            </span>
            <strong className="cf-queue-row__title">{service.propertyName || translate("properties.unnamed")}</strong>
            <span className="cf-queue-row__detail">{repeatLabel(rule, language)}</span>
            <span className="cf-queue-row__action">{t("more")} <Icon name="arrowR" size={16} /></span>
          </button>
        ))}
      </div>
      {!showsAll && rows.length > nearest && (
        <button className="button button--text" type="button" onClick={() => setShowsAll(true)}>{t("seeAll", { count: rows.length })}</button>
      )}
    </section>
  );
}
