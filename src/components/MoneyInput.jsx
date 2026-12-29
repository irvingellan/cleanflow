import { leaveOnScroll } from "./leaveOnScroll.js";
import "./moneyInput.css";

/** A field for an amount in dollars. The sign is always in view, so no label has to explain the currency. */
export function MoneyInput(props) {
  return (
    <span className="money-input">
      <input type="number" min="0" step="0.01" inputMode="decimal" onWheel={leaveOnScroll} {...props} />
    </span>
  );
}
