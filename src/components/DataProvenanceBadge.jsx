import { useTranslation } from "../i18n/translations.js";
import { normalizeDataProvenance } from "../lib/dataProvenance.js";

/**
 * Real records are the norm, so lists label only test or unconfirmed ones.
 * The review control passes `showReal` because it must show the saved value.
 */
export function DataProvenanceBadge({ record, showReal = false }) {
  const { translate } = useTranslation();
  const provenance = normalizeDataProvenance(record);
  if (provenance === "REAL" && !showReal) return null;

  return (
    <span className={`data-provenance-badge data-provenance-badge--${provenance.toLowerCase()}`}>
      {translate(`provenance.${provenance.toLowerCase()}`)}
    </span>
  );
}
