import { useEffect, useRef, useState } from "react";
import { formatDate, formatPrice } from "../../lib/presentation.js";
import { ServicesToSortOut } from "../jobs/ServicesToSortOut.jsx";
import { reasonMessage } from "./weeklyClosePeriodMessages.js";
import { loadWeeklyCloseJob } from "./weeklyCloseService.js";

const isAmountReason = (reason) => /^(hours_review|(missing|invalid)_(client_price|cleaner_payout))$/.test(reason);

/** Services without one of the two amounts: they hold the totals back, and each one opens where it gets filled in. */
export function WeeklyCloseMoneyReview({ jobs, t, translate, language, onOpenJob }) {
  const [opening, setOpening] = useState("");
  const [failed, setFailed] = useState("");
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  const incomplete = jobs.filter((job) => job.clientCharge === null || job.cleanerPayout === null);

  async function openService(id) {
    request.current?.abort();
    const current = new AbortController();
    request.current = current;
    setOpening(id);
    setFailed("");
    try {
      const job = await loadWeeklyCloseJob(id);
      if (!current.signal.aborted) onOpenJob(job);
    } catch {
      if (!current.signal.aborted) setFailed(id);
    } finally {
      if (!current.signal.aborted) setOpening("");
    }
  }

  const knownAmount = (label, amount) => amount !== null && `${translate(label)} · ${formatPrice(amount, translate)}`;
  return (
    <ServicesToSortOut title={t(incomplete.length === 1 ? "moneyIssue" : "moneyIssues", { count: incomplete.length })}
      hint={t("marginPending")} onOpen={openService} openLabel={t("openService")}
      openingId={opening} openingLabel={t("openingService")} failedId={failed} failedLabel={t("openServiceError")}
      rows={incomplete.map((job) => ({
        id: job.id,
        place: job.propertyName || translate("weeklyClose.unnamedProperty"),
        detail: [formatDate(job.serviceDate, translate, language), job.clientName].filter(Boolean).join(" · "),
        missing: job.attentionReasons.filter(isAmountReason).map((reason) => reasonMessage(reason, translate)),
        known: [knownAmount("weeklyClose.clientCharge", job.clientCharge), knownAmount("weeklyClose.cleanerPayout", job.cleanerPayout)].filter(Boolean),
      }))} />
  );
}
