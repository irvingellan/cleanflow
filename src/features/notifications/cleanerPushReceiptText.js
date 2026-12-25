import { translateInLanguage } from "../../i18n/translations.js";
import { formatTimeOfDay } from "../../lib/presentation.js";

export function cleanerPushReceiptText({ attemptedAt, receipt }, language, { lastTest = false } = {}) {
  const copy = (key, values) => translateInLanguage(language, `cleanerPushReceipt.${key}`, values);
  // Seconds matter here: a test usually arrives within a few of them.
  const time = (iso) => iso && Number.isFinite(Date.parse(iso))
    ? formatTimeOfDay(new Date(iso), language, { second: "2-digit" }) : null;
  const attempted = time(attemptedAt);
  const received = time(receipt?.receivedAt);
  const status = received
    ? copy("reached", { time: received, visibility: copy(receipt.clientVisible ? "open" : "closed") })
    : copy("unconfirmed");
  const failure = received && ["error", "suppressed"].includes(receipt.outcome) ? copy(receipt.outcome) : null;
  const summary = [attempted && copy("sent", { time: attempted }), status, failure].filter(Boolean).join(" · ");
  return lastTest ? copy("lastTest", { summary }) : summary;
}
