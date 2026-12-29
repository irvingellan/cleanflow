import { useId } from "react";
import { hubMoney } from "./cleanerHubMessages.js";

/**
 * The manager asks whether she accepts another amount for one service. What was agreed stays until
 * she says yes. `place` tells which service it is, where the screen does not say it already.
 */
export function PayQuestion({ t, entry, place }) {
  const id = useId();
  const { payProposal, payAnswer, answerPay } = entry;
  const question = payProposal || payAnswer;
  if (!question) return null;
  const state = question.proposalId === payAnswer?.proposalId ? payAnswer.state : null;
  const amounts = { from: hubMoney(question.fromCents / 100, t.lang), to: hubMoney(question.amountCents / 100, t.lang) };
  const isSending = state === "sending";
  if (["ACCEPTED", "DECLINED", "stale"].includes(state) || (isSending && !payProposal)) {
    return <p className="hb-reschedule-result" role="status">{place && <strong>{place}<br /></strong>}{t(`hb.payq.${state.toLowerCase()}`, amounts)}</p>;
  }
  if (!payProposal) return null;
  return (
    <div className="hb-reschedule" role="group" aria-labelledby={id}>
      <strong className="hb-reschedule-heading" id={id}>{t("hb.payq.heading")}</strong>
      {place && <p>{place}</p>}
      <p><strong>{t("hb.payq.change", amounts)}</strong></p>
      <div className="hb-reschedule-actions">
        <button type="button" className="button button--primary" disabled={isSending} onClick={() => answerPay("ACCEPTED")}>
          {t(isSending ? "hb.payq.sending" : "hb.payq.accept", amounts)}
        </button>
        <button type="button" className="button" disabled={isSending} onClick={() => answerPay("DECLINED")}>
          {t("hb.payq.decline")}
        </button>
      </div>
      {state === "error" ? <p role="alert">{t("hb.payq.error")}</p> : <p>{t("hb.payq.meanwhile", amounts)}</p>}
    </div>
  );
}
