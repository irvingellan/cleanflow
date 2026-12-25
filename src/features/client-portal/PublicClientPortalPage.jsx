import { useCallback, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { formatDate, formatServiceTime } from "../../lib/presentation.js";
import { LanguagePicker } from "../checklists/LanguagePicker.jsx";
import { ClientReportView } from "../checklists/PublicClientReportPage.jsx";
import { serviceTypeLabel } from "../jobs/serviceTypeMessages.js";
import { getPublicClientPortal, getPublicClientPortalReport, publicClientPortalPhotoUrl } from "./clientPortalService.js";
import { usePortalRead } from "./usePortalRead.js";
import { InstallInviteCard, InstallSheet, useInstallInvite } from "../install/InstallInvite.jsx";
import { installText } from "../install/installCopy.js";
import "./clientPortal.css";

const dayLocales = { en: "en-US", pt: "pt-BR", es: "es-ES" };

const farAwayMs = 180 * 86_400_000;

function localDay(date) {
  const parsed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  return parsed && new Date(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3]));
}

/** Day number and short month for the calendar tile; screen readers get the full date from the text. */
function DayTile({ date, language }) {
  const value = localDay(date);
  if (!value) return null;
  const month = new Intl.DateTimeFormat(dayLocales[language] || "en-US", { month: "short" }).format(value).replace(".", "");
  return <span className="client-portal__day" aria-hidden="true"><b>{value.getDate()}</b><small>{month}</small></span>;
}

/** The tile already gives day and month: add the day of the week, or the whole date when the year matters. */
function dayBesideTile(date, translate, language) {
  const value = localDay(date);
  if (!value || Math.abs(value - Date.now()) > farAwayMs) return formatDate(date, translate, language);
  const locale = dayLocales[language] || "en-US";
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(value).replace(".", "");
  return weekday.charAt(0).toLocaleUpperCase(locale) + weekday.slice(1);
}

function Visit({ visit, sameDay, language, translate, children }) {
  const fullDate = formatDate(visit.date, translate, language);
  const day = dayBesideTile(visit.date, translate, language);
  return (
    <li className="client-portal__row" data-same-day={sameDay || undefined}>
      {!sameDay && <DayTile date={visit.date} language={language} />}
      <div>
        <strong>{visit.propertyName}</strong>
        {day !== fullDate && <span className="visually-hidden">{fullDate}</span>}
        <span>{[day, formatServiceTime(visit.start, language)].filter(Boolean).join(", ")}</span>
        <span>{serviceTypeLabel(language, visit.serviceType)}</span>
      </div>
      {children}
    </li>
  );
}

const sharesDay = (visits, index) => index > 0 && Boolean(visits[index].date) && visits[index - 1].date === visits[index].date;

function PortalReport({ token, jobId, onBack }) {
  const read = useCallback((signal) => getPublicClientPortalReport(token, jobId, { signal }), [token, jobId]);
  const photoUrl = useCallback((portalToken, evidenceId, options) => publicClientPortalPhotoUrl(portalToken, jobId, evidenceId, options), [jobId]);
  const { data: report, isLoading, errorKind, retry } = usePortalRead(read);
  return <ClientReportView token={token} report={report} photoUrl={photoUrl} onBack={onBack}
    isLoading={isLoading} errorKind={errorKind} onRetry={retry} />;
}

/** A portal link owns a separate read-only view for each token. */
export function PublicClientPortalPage({ token }) {
  return <PortalPage key={token} token={token} />;
}

function PortalPage({ token }) {
  const { language, setLanguage, translate } = useTranslation();
  const [openJobId, setOpenJobId] = useState(null);
  const [installOpen, setInstallOpen] = useState(false);
  const closeInstall = useCallback(() => setInstallOpen(false), []);
  // Link pages carry no app manifest, so the one-tap install never applies here.
  const installInvite = useInstallInvite("client", { busy: Boolean(openJobId) });
  const read = useCallback((signal) => getPublicClientPortal(token, { signal }), [token]);
  const { data: portal, isLoading, errorKind, retry } = usePortalRead(read);
  const closeReport = useCallback(() => setOpenJobId(null), []);

  // The list is capped; its omission of a Job does not settle direct report access.
  // A permanent error on the portal link takes priority over the report's state.
  if (openJobId && portal) return <PortalReport key={openJobId} token={token} jobId={openJobId} onBack={closeReport} />;

  if (isLoading) {
    return <main className="public-offer-page checklist-public-page"><section className="panel"><StateCard message={translate("clientPortal.loading")} status="status" /></section></main>;
  }
  if (errorKind || !portal) {
    const retryable = errorKind !== "permanent";
    return (
      <main className="public-offer-page checklist-public-page">
        <section className="panel">
          <StateCard message={translate(retryable ? "clientPortal.loadRetryable" : "clientPortal.unavailable")} status="alert" isError />
          {retryable && (
            <button className="button button--primary" type="button" onClick={retry}>
              {translate("clientReport.retry")}
            </button>
          )}
        </section>
      </main>
    );
  }

  return (
    <main className="public-offer-page checklist-public-page client-report-page">
      <article className="panel public-checklist client-portal" aria-labelledby="client-portal-title">
        <header className="public-checklist__header">
          <div className="public-checklist__topline">
            <p className="client-report__badge client-portal__badge"><Icon name="lock" size={15} /><span>{translate("clientPortal.badge")}</span></p>
            <LanguagePicker language={language} setLanguage={setLanguage} translate={translate} />
          </div>
          <h1 id="client-portal-title" className="panel__title">{portal.clientName || translate("clientPortal.title")}</h1>
          <p className="public-checklist__context client-portal__intro">{translate("clientPortal.intro")}</p>
        </header>

        <section className="client-portal__section" aria-labelledby="client-portal-coming">
          <h2 id="client-portal-coming"><Icon name="calendar" size={18} />{translate("clientPortal.comingTitle")}</h2>
          {portal.coming.length === 0 ? <p className="client-portal__empty">{translate("clientPortal.comingEmpty")}</p> : (
            <ul className="client-portal__list">
              {portal.coming.map((visit, index) => <Visit key={`${visit.propertyId}-${visit.date}-${index}`} visit={visit} sameDay={sharesDay(portal.coming, index)} language={language} translate={translate} />)}
            </ul>
          )}
        </section>

        <section className="client-portal__section" aria-labelledby="client-portal-reports">
          <h2 id="client-portal-reports"><Icon name="clipCheck" size={18} />{translate("clientPortal.reportsTitle")}</h2>
          {portal.reports.length === 0 ? <p className="client-portal__empty">{translate("clientPortal.reportsEmpty")}</p> : (
            <ul className="client-portal__list">
              {portal.reports.map((report, index) => (
                <Visit key={report.jobId} visit={report} sameDay={sharesDay(portal.reports, index)} language={language} translate={translate}>
                  <button className="button button--secondary" type="button" onClick={() => setOpenJobId(report.jobId)}
                    aria-label={translate("clientPortal.openReportFor", { property: report.propertyName, date: formatDate(report.date, translate, language) })}>
                    {translate("clientPortal.openReport")}<Icon name="chevronR" size={18} />
                  </button>
                </Visit>
              ))}
            </ul>
          )}
        </section>

        {portal.properties.length > 0 && (
          <section className="client-portal__section" aria-labelledby="client-portal-properties">
            <h2 id="client-portal-properties"><Icon name="home" size={18} />{translate("clientPortal.propertiesTitle")}</h2>
            <ul className="client-portal__properties">
              {portal.properties.map((property) => <li key={property.id}><Icon name="pin" size={15} /><span>{property.name}</span></li>)}
            </ul>
          </section>
        )}

        {!installInvite.standalone && (
          <footer className="client-portal__install">
            <InstallInviteCard language={language} audience="client" invite={installInvite} iconSrc="/apple-touch-icon.png"
              allowPrompt={false} onOpenGuide={() => setInstallOpen(true)} />
            {!installInvite.visible && (
              <button className="button button--secondary" type="button" onClick={() => setInstallOpen(true)}>
                <Icon name="phone" size={18} />{installText(language, "menu.client")}
              </button>
            )}
          </footer>
        )}
      </article>
      <InstallSheet open={installOpen} onClose={closeInstall} language={language} audience="client"
        install={{ canPrompt: false, prompt: async () => "unavailable" }} iconSrc="/apple-touch-icon.png" appName="CleanFlow"
        onDone={installInvite.done} />
    </main>
  );
}
