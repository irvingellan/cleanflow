import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { LoadingList } from "../../components/LoadingList.jsx";
import { PhoneFold } from "../../components/PhoneFold.jsx";
import { BackButton, StateCard } from "../../components/UiPrimitives.jsx";
import { ScrollToTopButton } from "../../components/ScrollToTopButton.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatDate, formatDateRange, formatOperationalStatus, formatPrice, formatServiceTime, formatShortWeekday } from "../../lib/presentation.js";
import { buildWhatsAppHandoffUrl } from "../jobs/whatsappHandoff.js";
import { previousServiceWeek, servicePeriod, shiftServiceWeek } from "../weekly-close/weeklyCloseModel.js";
import { agendaFilterOptions, agendaMessage, agendaScheduleKey, buildCleanerAgenda } from "./cleanerAgendaModel.js";
import { agendaText, cleanerMessageCopy, supportedAgendaLanguage } from "./cleanerAgendaMessages.js";
import { loadCleanerAgenda } from "./cleanerAgendaService.js";
import "./cleanerAgenda.css";

const loadDeadlineMs = 15_000;
const localeByLanguage = { en: "en-US", pt: "pt-BR", es: "es-US" };

const thisWeek = () => shiftServiceWeek(previousServiceWeek().start, 1);
// Kept for this page session so returning from a service keeps the same view.
const remembered = { period: null, tab: "schedule", cleanerId: "", propertyId: "", clientId: "" };

function shortDate(value, language) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value
    : new Intl.DateTimeFormat(localeByLanguage[language] || "en-US", { month: "short", day: "numeric" }).format(date).replace(/\.$/, "");
}

function CleanerMessageActions({ group, period, language, t, copiedSchedules }) {
  const [copyState, setCopyState] = useState(null);
  const messageLanguage = supportedAgendaLanguage(group.preferredLanguage) || language;
  // Both handoffs retain the prepared text until the agenda inputs change.
  const message = useMemo(() => agendaMessage({
    group, period, language: messageLanguage, copiedSchedules, copy: cleanerMessageCopy(messageLanguage),
    formatDate: (value) => shortDate(value, messageLanguage),
    formatWeekday: (value) => formatShortWeekday(value, messageLanguage),
  }), [group, period, messageLanguage, copiedSchedules]);
  useEffect(() => setCopyState(null), [message]);
  const whatsappUrl = buildWhatsAppHandoffUrl(group.phone, message);
  const copy = () => {
    Promise.resolve().then(() => navigator.clipboard.writeText(message))
      .then(() => {
        for (const entry of group.rows) {
          copiedSchedules.set(agendaScheduleKey(group.cleanerId, entry.jobId), { date: entry.date, start: entry.start });
        }
        setCopyState("copied");
      }, () => setCopyState("failed"));
  };
  return (
    <div className="cleaner-agenda__actions">
      <button className="button button--secondary button--small" type="button" onClick={copy}>{t("copy")}</button>
      {whatsappUrl
        ? <a className="button button--primary button--small" href={whatsappUrl} target="_blank" rel="noreferrer">{t("whatsapp")}</a>
        : <small className="cleaner-agenda__hint">{t("noPhone")}</small>}
      {copyState === "copied" && <small role="status" className="cleaner-agenda__hint">{t("copied")}</small>}
      {copyState === "failed" && <>
        <small role="alert" className="cleaner-agenda__hint">{t("copyFailed")}</small>
        <textarea className="cleaner-agenda__message" readOnly value={message} rows={Math.min(12, message.split("\n").length)}
          aria-label={t("copy")} onFocus={(event) => event.target.select()} />
      </>}
    </div>
  );
}

function ServiceRow({ entry, language, translate, t, onOpen, children }) {
  return (
    <li className="cleaner-agenda__row">
      <span className="cleaner-agenda__when">
        <strong>{formatShortWeekday(entry.date, language)} {shortDate(entry.date, language)}</strong>
        <small>{formatServiceTime(entry.start, language) ?? t("noTime")}</small>
      </span>
      <span className="cleaner-agenda__where">
        <strong>{entry.propertyName || t("unnamedProperty")}</strong>
        <small>{entry.address || t("noAddress")}</small>
      </span>
      <span className="cleaner-agenda__extra">{children}</span>
      <button className="button button--small cleaner-agenda__open" type="button"
        onClick={() => onOpen(entry.jobId)} aria-label={`${t("openService")}: ${entry.propertyName || t("unnamedProperty")}, ${formatDate(entry.date, translate, language)}`}>
        <span className="cleaner-agenda__open-text">{t("openService")}</span>
        <Icon name="chevronR" size={18} />
      </button>
    </li>
  );
}

const countLabel = (t, count) => (count === 1 ? t("serviceOne") : t("services", { count }));

/** Manager-only, read-only views of one service period. */
export function CleanerAgendaView({ onBack, onOpenJob, copiedSchedules: sessionSchedules }) {
  const localSchedules = useRef(new Map());
  const copiedSchedules = sessionSchedules || localSchedules.current;
  const { language, translate } = useTranslation();
  const t = (key, replacements) => agendaText(language, key, replacements);
  const [period, setPeriod] = useState(() => remembered.period || thisWeek());
  const [dates, setDates] = useState(period);
  const [invalidDates, setInvalidDates] = useState(false);
  const [tab, setTab] = useState(remembered.tab);
  const [cleanerId, setCleanerId] = useState(remembered.cleanerId);
  const [propertyId, setPropertyId] = useState(remembered.propertyId);
  const [clientId, setClientId] = useState(remembered.clientId);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loaded, setModel] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  const applyPeriod = (next) => {
    setDates(next);
    setInvalidDates(false);
    if (next.start !== period.start || next.end !== period.end) setPeriod(next);
  };

  useEffect(() => {
    Object.assign(remembered, { period, tab, cleanerId, propertyId, clientId });
  }, [period, tab, cleanerId, propertyId, clientId]);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), loadDeadlineMs);
    setIsLoading(true);
    setHasError(false);
    setModel(null);
    // A Firestore read can stay pending forever on a bad connection; the
    // deadline must end the wait itself, not only the next page read.
    const deadline = new Promise((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(new Error("agenda-load-aborted")), { once: true });
    });
    Promise.race([loadCleanerAgenda(period, { signal: controller.signal }), deadline]).then((result) => {
      if (current) setModel(result);
    }).catch(() => {
      if (current) setHasError(true);
    }).finally(() => {
      clearTimeout(timer);
      if (current) setIsLoading(false);
    });
    return () => { current = false; controller.abort(); clearTimeout(timer); };
  }, [period, refreshKey]);

  const filterOptions = useMemo(() => (loaded?.source ? agendaFilterOptions(loaded.source) : { properties: [], clients: [] }), [loaded]);
  // A choice from another period that has no service here is ignored, not shown as empty.
  const activePropertyId = filterOptions.properties.some(([id]) => id === propertyId) ? propertyId : "";
  const activeClientId = filterOptions.clients.some(([id]) => id === clientId) ? clientId : "";
  const model = useMemo(() => (loaded?.source && (activePropertyId || activeClientId)
    ? { ...loaded, ...buildCleanerAgenda({ ...loaded.source, filters: { propertyId: activePropertyId, clientId: activeClientId } }) }
    : loaded), [loaded, activePropertyId, activeClientId]);
  // Services without a cleaner are never narrowed by the cleaner chosen in the other lists.
  const filterCount = [activePropertyId, activeClientId, tab !== "unassigned" && cleanerId].filter(Boolean).length;
  const clearFilters = () => { setPropertyId(""); setClientId(""); setCleanerId(""); };
  const groups = tab === "completed" ? model?.completed : model?.schedule;
  const cleanerOptions = useMemo(() => {
    const seen = new Map();
    for (const group of [...(loaded?.schedule || []), ...(loaded?.completed || [])]) {
      if (!seen.has(group.cleanerId)) seen.set(group.cleanerId, group.name);
    }
    return [...seen.entries()];
  }, [loaded]);
  const visibleGroups = (groups || []).filter((group) => !cleanerId || group.cleanerId === cleanerId);
  const money = (amount) => formatPrice(amount, translate);
  const openService = (jobId) => {
    const job = model?.jobsById?.get(jobId);
    if (job) onOpenJob(job);
  };
  const submitDates = (event) => {
    event.preventDefault();
    try { applyPeriod(servicePeriod(dates)); } catch { setInvalidDates(true); }
  };
  const weeks = [[t("lastWeek"), previousServiceWeek()], [t("thisWeek"), thisWeek()], [t("nextWeek"), shiftServiceWeek(thisWeek().start, 1)]];
  const tabs = [["schedule", t("tabSchedule")], ["unassigned", t("tabUnassigned")], ["completed", t("tabCompleted")]];

  return (
    <section className="period-page cleaner-agenda" aria-labelledby="cleaner-agenda-title">
      <BackButton onClick={onBack} />
      <header className="period-page__head">
        <div>
          <h2 id="cleaner-agenda-title" className="panel__title">{t("title")}</h2>
          <p className="period-page__dates">
            <strong>{formatDateRange(period.start, period.end, language)}</strong>
            <span className="period-page__aside">{t("readOnly")}</span>
          </p>
        </div>
        <button className="button button--secondary" type="button" disabled={isLoading}
          onClick={() => setRefreshKey((key) => key + 1)}>{t("refresh")}</button>
      </header>
      <p className="period-page__note period-page__aside">{t("intro")}</p>

      <form className="period-page__card period-page__period" onSubmit={submitDates} noValidate>
        <div className="cf-segmented period-page__weeks" role="group" aria-label={t("week")}>
          {weeks.map(([label, week]) => (
            <button key={label} type="button" aria-pressed={period.start === week.start && period.end === week.end}
              onClick={() => applyPeriod(week)}>{label}</button>
          ))}
        </div>
        <PhoneFold label={t("chooseDates")} className="period-page__dates-fields">
          <label>{t("start")}
            <input id="cleaner-agenda-start" type="date" value={dates.start} aria-invalid={invalidDates}
              onChange={(event) => { const start = event.target.value; setDates((old) => ({ ...old, start })); setInvalidDates(false); }} />
          </label>
          <label>{t("end")}
            <input id="cleaner-agenda-end" type="date" value={dates.end} aria-invalid={invalidDates}
              onChange={(event) => { const end = event.target.value; setDates((old) => ({ ...old, end })); setInvalidDates(false); }} />
          </label>
          <button className="button button--secondary" type="submit">{t("apply")}</button>
        </PhoneFold>
      </form>
      {invalidDates && <StateCard message={t("invalidPeriod")} status="alert" isError />}

      <div className="cleaner-agenda__tabs" role="group" aria-label={t("title")}>
        {tabs.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={tab === value}
            className={`job-filter-chip${tab === value ? " job-filter-chip--active" : ""}`}
            onClick={() => setTab(value)}>
            {label}
            {model && <span className="cleaner-agenda__count">
              {value === "unassigned" ? model.unassigned.length
                : (value === "completed" ? model.completed : model.schedule).reduce((sum, group) => sum + group.rows.length, 0)}
            </span>}
          </button>
        ))}
      </div>

      {isLoading && <LoadingList message={t("loading")} rows={3} />}
      {hasError && <StateCard message={t("error")} status="alert" isError />}
      {model && !isLoading && !hasError && <>
        {model.coverage?.truncated && <p role="status" className="weekly-close-attention">{t("partial", { limit: model.coverage.limit })}</p>}

        {(filterOptions.properties.length > 1 || filterOptions.clients.length > 1
          || (tab !== "unassigned" && cleanerOptions.length > 1)) && (
          <PhoneFold label={filterCount > 0 ? `${t("filters")} (${filterCount})` : t("filters")} className="period-page__card period-page__filters">
            {filterOptions.clients.length > 1 && <label>{t("client")}
              <select id="cleaner-agenda-client" value={activeClientId} onChange={(event) => setClientId(event.target.value)}>
                <option value="">{t("allClients")}</option>
                {filterOptions.clients.map(([id, name]) => <option key={id} value={id}>{name || t("unnamedClient")}</option>)}
              </select>
            </label>}
            {filterOptions.properties.length > 1 && <label>{t("house")}
              <select id="cleaner-agenda-house" value={activePropertyId} onChange={(event) => setPropertyId(event.target.value)}>
                <option value="">{t("allHouses")}</option>
                {filterOptions.properties.map(([id, name]) => <option key={id} value={id}>{name || t("unnamedProperty")}</option>)}
              </select>
            </label>}
            {tab !== "unassigned" && cleanerOptions.length > 1 && <label>{t("cleaner")}
              <select id="cleaner-agenda-cleaner" value={cleanerId} onChange={(event) => setCleanerId(event.target.value)}>
                <option value="">{t("allCleaners")}</option>
                {cleanerOptions.map(([id, name]) => <option key={id} value={id}>{name || t("unnamedCleaner")}</option>)}
              </select>
            </label>}
            {filterCount > 0 && <button className="button button--secondary button--small" type="button" onClick={clearFilters}>{t("clearFilters")}</button>}
          </PhoneFold>
        )}

        {tab === "unassigned" && (model.unassigned.length === 0
          ? <StateCard message={t("emptyUnassigned")} status="status" />
          : <ul className="cleaner-agenda__rows cleaner-agenda__rows--cards">
            {model.unassigned.map((entry) => (
              <ServiceRow key={entry.jobId} entry={entry} language={language} translate={translate} t={t} onOpen={openService}>
                {/* A partly filled team still needs someone here, so it is not shown as confirmed. */}
                <span className="cleaner-agenda__badge" data-stage={entry.status === "ASSIGNED" ? undefined : entry.status}>{formatOperationalStatus(entry.status, translate)}</span>
                {entry.required > 1 && <small className="cleaner-agenda__warning">{t("spots", { filled: entry.filled, required: entry.required })}
                  {entry.cleanerNames.length > 0 && ` · ${entry.cleanerNames.join(", ")}`}</small>}
              </ServiceRow>
            ))}
          </ul>)}

        {tab !== "unassigned" && (visibleGroups.length === 0
          ? <StateCard message={t(tab === "completed" ? "emptyCompleted" : "emptySchedule")} status="status" />
          : <div className="cleaner-agenda__groups">
            {visibleGroups.map((group) => (
              <article className="cleaner-agenda__group" key={group.cleanerId} aria-labelledby={`cleaner-agenda-${tab}-${group.cleanerId}`}>
                <header className="cleaner-agenda__group-header">
                  <div>
                    <h3 id={`cleaner-agenda-${tab}-${group.cleanerId}`}>{group.name || t("unnamedCleaner")}</h3>
                    <small>{countLabel(t, group.rows.length)}</small>
                  </div>
                  {tab === "schedule" && <CleanerMessageActions group={group} period={period} language={language} t={t} copiedSchedules={copiedSchedules} />}
                  {tab === "completed" && <div className="cleaner-agenda__total">
                    <small>{t(group.total === null ? "knownTotal" : "total")}</small>
                    <strong>{money(group.total === null ? group.knownTotal : group.total)}</strong>
                    {group.total === null && <small className="cleaner-agenda__warning">{t("totalIncomplete", { count: group.unknownCount })}</small>}
                  </div>}
                </header>
                <ul className="cleaner-agenda__rows">
                  {group.rows.map((entry) => (
                    <ServiceRow key={entry.jobId} entry={entry} language={language} translate={translate} t={t} onOpen={openService}>
                      {tab === "schedule" && <span className="cleaner-agenda__badge" data-stage={entry.status}>{formatOperationalStatus(entry.status, translate)}</span>}
                      {tab === "completed" && (entry.payout === null
                        ? <small>{t("payoutUnknown")}</small>
                        : <strong className="cleaner-agenda__payout">{entry.paid && `${t("paid")} · `}{money(entry.payout)}</strong>)}
                    </ServiceRow>
                  ))}
                </ul>
              </article>
            ))}
          </div>)}

        {tab === "schedule" && <p className="period-page__note">{t("privacy")}</p>}
      </>}
      <ScrollToTopButton />
    </section>
  );
}
