import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { nextServiceLabel } from "../cleaners/cleanerDirectoryActivity.js";
import { lastServiceLabel } from "./recordServices.js";

/**
 * One line of a house or client row: the next service or, without one, the last.
 * Nothing at all when that could not be read, never "no services".
 */
export function RecordServicesLine({ id, services, record, detailOf }) {
  const { language } = useTranslation();
  if (services?.loading) {
    return (
      <span className="directory-activity" aria-hidden="true">
        <span className="directory-activity__placeholder" />
      </span>
    );
  }
  const { next = null, last = null } = record ?? {};
  if (!services?.jobs || (!next && !last && !services.isPastComplete)) return <span className="directory-activity" />;
  const label = next
    ? nextServiceLabel(next, services.today, language, "")
    : lastServiceLabel(last, services.today, language);
  const detail = (next || last) && detailOf(next || last, Boolean(next));
  return (
    <span className="directory-activity" id={id}>
      <span className={next ? "directory-activity__next" : "directory-activity__next directory-activity__next--empty"}>
        <Icon name="calendar" size={15} />
        <span>{label}{detail && <> · {detail}</>}</span>
      </span>
    </span>
  );
}
