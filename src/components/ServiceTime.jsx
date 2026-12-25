import { formatServiceTime } from "../lib/presentation.js";

/**
 * A service time for the narrow column that opens a row. "AM" and "PM" are a part of their own,
 * so the column can set them under the numbers; read aloud or copied it is still "1:30 PM".
 */
export function ServiceTime({ value, language }) {
  const [time, period] = (formatServiceTime(value, language) ?? value ?? "").split(/\s/);
  return <>{time}{period && <>{" "}<small className="cf-time__period">{period}</small></>}</>;
}
