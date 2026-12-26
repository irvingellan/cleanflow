import { useEffect, useState } from "react";
import { LoadingList } from "../../components/LoadingList.jsx";
import { BackButton, StateCard } from "../../components/UiPrimitives.jsx";
import { ScrollToTopButton } from "../../components/ScrollToTopButton.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatPrice } from "../../lib/presentation.js";
import { WeeklyCloseClients } from "./WeeklyCloseClients.jsx";
import { WeeklyCloseMoneyReview } from "./WeeklyCloseMoneyReview.jsx";
import { WeeklyClosePeriod } from "./WeeklyClosePeriod.jsx";
import { WeeklyCloseSummary } from "./WeeklyCloseSummary.jsx";
import { previousServiceWeek } from "./weeklyCloseModel.js";
import { periodMessage } from "./weeklyClosePeriodMessages.js";
import { loadWeeklyClose } from "./weeklyCloseService.js";
import "./weeklyClose.css";

const loadDeadlineMs = 15_000;

/** Manager-only reconciliation; no invoice, payment or record-editing controls. */
export function WeeklyClosePreview({ onBack, onOpenJob, onOpenStatement, initialSelection }) {
  const { language, translate } = useTranslation();
  const [period, setPeriod] = useState(() => initialSelection?.period || previousServiceWeek());
  const [selectedClient, setSelectedClient] = useState(initialSelection?.selectedClient || "");
  const [refreshKey, setRefreshKey] = useState(0);
  const [model, setModel] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const t = (key, replacements) => periodMessage(language, key, replacements);
  const showPeriod = (next) => {
    setSelectedClient("");
    setIsLoading(true);
    setHasError(false);
    setModel(null);
    setPeriod(next);
  };

  useEffect(() => {
    let current = true;
    let pending = true;
    let timer;
    const controller = new AbortController();
    const expiresAt = Date.now() + loadDeadlineMs;
    const checkDeadline = () => {
      if (current && pending && Date.now() >= expiresAt) {
        current = false;
        controller.abort();
        clearTimeout(timer);
        setModel(null);
        setHasError(true);
        setIsLoading(false);
      }
    };
    const onVisible = () => { if (document.visibilityState === "visible") checkDeadline(); };
    window.addEventListener("pageshow", checkDeadline);
    window.addEventListener("online", checkDeadline);
    document.addEventListener("visibilitychange", onVisible);
    setIsLoading(true);
    setHasError(false);
    setModel(null);
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("weekly-close-timeout"));
      }, loadDeadlineMs);
    });
    Promise.race([loadWeeklyClose(period, { signal: controller.signal }), deadline]).then((result) => {
      if (Date.now() >= expiresAt) throw new Error("weekly-close-timeout");
      if (current) {
        setModel(result);
        setSelectedClient((key) => result.clients.some((client) => client.key === key) ? key : "");
      }
    }).catch(() => {
      if (current) setHasError(true);
    }).finally(() => {
      pending = false;
      clearTimeout(timer);
      if (current) setIsLoading(false);
    });
    return () => {
      current = false; controller.abort(); clearTimeout(timer);
      window.removeEventListener("pageshow", checkDeadline);
      window.removeEventListener("online", checkDeadline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [period, refreshKey]);

  const activeClient = model?.clients.find((client) => client.key === selectedClient);
  const isPartial = model?.coverage?.truncated === true;
  const money = (amount) => amount === null || amount === undefined
    ? translate("weeklyClose.unknown") : formatPrice(amount, translate);

  return (
    <section className="period-page weekly-close-preview" aria-labelledby="weekly-close-title">
      <BackButton onClick={onBack} />
      <header className="period-page__head">
        <h2 id="weekly-close-title" className="panel__title">{translate("weeklyClose.title")}</h2>
        <button className="button button--secondary" type="button" disabled={isLoading}
          onClick={() => setRefreshKey((key) => key + 1)}>{translate("weeklyClose.refresh")}</button>
      </header>
      <WeeklyClosePeriod period={period} onChange={showPeriod} clients={isLoading ? null : model?.clients}
        selectedClient={selectedClient} onSelectClient={setSelectedClient}
        language={language} translate={translate} t={t} />
      {isLoading && <LoadingList message={t("loading")} rows={3} />}
      {hasError && <StateCard message={t("error")} status="alert" isError />}
      {model && !isLoading && !hasError && <>
        {isPartial && <p role="status" className="weekly-close-attention">{t("partial", { limit: model.coverage.limit })}</p>}
        <div className="weekly-close-body">
          <WeeklyCloseSummary totals={activeClient || model.overall} excluded={activeClient ? null : model.excluded}
            isPartial={isPartial} money={money} translate={translate} t={t} />
          <div className="weekly-close-main">
            <WeeklyCloseMoneyReview key={selectedClient} jobs={activeClient ? activeClient.jobs : model.jobs}
              t={t} translate={translate} language={language}
              onOpenJob={(job) => onOpenJob(job, { period, selectedClient })} />
            {model.clients.length === 0
              ? <StateCard message={t(isPartial ? "emptyPartial" : "empty")} status="status" />
              : <WeeklyCloseClients clients={activeClient ? [activeClient] : model.clients}
                money={money} language={language} translate={translate}
                onOpenStatement={({ clientId, clientName }) => onOpenStatement({ clientId, clientName, period }, { period, selectedClient })} />}
          </div>
        </div>
      </>}
      <ScrollToTopButton />
    </section>
  );
}
