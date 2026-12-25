import { useId, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import "./servicesToSortOut.css";

const firstRows = 3;

/**
 * Services that still need something filled in. The whole row opens the service, where it gets filled in.
 * Each row: `{ id, place, detail, missing: [], known: [] }`, already in the reader's words.
 */
export function ServicesToSortOut({
  title, hint, rows, onOpen, openLabel, openingId, openingLabel, failedId, failedLabel,
}) {
  const { translate } = useTranslation();
  const [showsAll, setShowsAll] = useState(false);
  const titleId = useId();
  if (rows.length === 0) return null;
  return (
    <section className="sort-out" aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      {hint && <p>{hint}</p>}
      <ul>
        {(showsAll ? rows : rows.slice(0, firstRows)).map(({ id, place, detail, missing, known = [] }) => (
          <li key={id}>
            <button type="button" disabled={openingId === id} onClick={() => onOpen(id)}
              aria-label={openLabel ? [openLabel, place, detail, ...missing].filter(Boolean).join(" · ") : undefined}>
              <strong>{place}</strong>
              {detail && <span>{detail}</span>}
              {missing.map((text) => <b key={text}>{text}</b>)}
              {known.map((text) => <span key={text}>{text}</span>)}
              {openingId === id ? <em>{openingLabel}</em> : <Icon name="chevronR" size={16} />}
            </button>
            {failedId === id && <p role="alert">{failedLabel}</p>}
          </li>
        ))}
      </ul>
      {!showsAll && rows.length > firstRows && (
        <button className="text-button" type="button" onClick={() => setShowsAll(true)}>
          {translate("jobs.showAllToSortOut", { count: rows.length })}
        </button>
      )}
    </section>
  );
}
