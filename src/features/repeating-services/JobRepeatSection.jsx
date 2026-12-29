import { useState } from "react";
import { bringIntoView } from "../../components/bringIntoView.js";
import { useTranslation } from "../../i18n/translations.js";
import { isArchived } from "../../lib/archiveState.js";
import { formatDate } from "../../lib/presentation.js";
import { localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { useCleanerNames } from "../cleaners/useCleanerNames.js";
import { JobDetailSection } from "../jobs/JobDetailSection.jsx";
import { rosterCleanerIds } from "../jobs/offerSlots.js";
import { RecordServiceRow } from "../jobs/RecordServiceRow.jsx";
import { normalizeRepeat } from "./repeatDates.js";
import { repeatLabel, repeatMessage } from "./repeatMessages.js";
import { RepeatCleaner } from "./RepeatCleaner.jsx";
import { RepeatMore } from "./RepeatMore.jsx";
import { repeatEnding, servicesWithoutCleaner } from "./repeatSeries.js";
import { RepeatStop } from "./RepeatStop.jsx";
import { useRepeatSeries } from "./useRepeatSeries.js";
import "./repeatingServices.css";

const nextShown = 3;
const startHere = (node) => node?.closest("details").scrollIntoView?.({ block: "start" });

function NextServices({ jobs, onOpenJob }) {
  const { language } = useTranslation();
  const [showsAll, setShowsAll] = useState(false);
  const cleanerNames = useCleanerNames(jobs) ?? {};
  if (!jobs.length) return <p>{repeatMessage(language, "noFollowing")}</p>;
  return (
    <div className="repeat-next">
      <h3>{repeatMessage(language, "following")}</h3>
      {jobs.slice(0, showsAll ? jobs.length : nextShown).map((job) => (
        <RecordServiceRow key={job.id} job={job} usualStatus="ASSIGNED" who={rosterCleanerIds(job).map((id) => cleanerNames[id])} onOpen={onOpenJob} />
      ))}
      {!showsAll && jobs.length > nextShown && (
        <button className="button button--text" type="button" onClick={() => setShowsAll(true)}>
          {repeatMessage(language, "seeAll", { count: jobs.length })}
        </button>
      )}
    </div>
  );
}

/**
 * The repetition of a service, on its page: how far it goes, what comes next, and what can be done with the next ones.
 * It opens by itself only to ask something: a cleaner for the next ones, or more dates near the end.
 * `isRequested`: Home sent her here for more dates.
 */
export function JobRepeatSection({ job, cleaners, currentUid, isRequested = false, onOpenJob, onChange }) {
  const { language, translate } = useTranslation();
  const t = (key, values) => repeatMessage(language, key, values);
  const [panel, setPanel] = useState(null); // "more", "stop" or a cleaner's id
  const [notice, setNotice] = useState("");
  const [isUsed, setIsUsed] = useState(false); // closing a panel does not close the section around it
  const [hadNoCleaner] = useState(!cleaners.length);
  const { series, hasError, reload } = useRepeatSeries(job);
  const rule = normalizeRepeat(job.repeat);
  const isDeleted = isArchived(job);
  if (!job.propertyId || !job.scheduledDate || (!rule && isDeleted)) return null;

  const ending = repeatEnding(series?.endsOn, localDateKey());
  const lacking = series && !isDeleted
    ? cleaners.map((cleaner) => ({ cleaner, jobs: servicesWithoutCleaner(series.following, cleaner.id) })).filter(({ jobs }) => jobs.length) : [];
  const openCount = new Set(lacking.flatMap(({ jobs }) => jobs.map(({ id }) => id))).size;
  const chosenCleaner = lacking.find(({ cleaner }) => cleaner.id === panel);

  function open(next, text = "") {
    setIsUsed(true);
    setNotice(text);
    setPanel(next);
  }

  function finish(text, deletedIds = []) {
    open(null, text);
    reload();
    onChange({ deletedIds });
  }
  const panelProps = { onDone: finish, onStale: reload, onCancel: () => open(null) };

  return (
    <JobDetailSection jobId={job.id} title={t("title")} detail={rule ? repeatLabel(rule, language) : t("never")}
      isOpen={Boolean(ending || lacking.length || isUsed || isRequested)}>
      <div className="repeat-section" ref={isRequested && series ? startHere : undefined}>
        {notice && <p className="form-success" role="status">{notice}</p>}
        {!rule && !notice && <RepeatMore job={job} onDone={finish} onStale={reload} />}
        {rule && !series && !hasError && <p role="status">{t("loading")}</p>}
        {rule && !series && hasError && (
          <div className="repeat-section__error" role="alert">
            <p>{t("loadError")}</p>
            <button className="button" type="button" onClick={reload}>{translate("common.retry")}</button>
          </div>
        )}
        {series && (
          <>
            <p className={ending ? "repeat-notes__check" : undefined}>
              {series.endsOn ? t({ soon: "endsSoon", past: "ended" }[ending] ?? "goesUntil", { date: formatDate(series.endsOn, null, language) }) : t("stopped")}
            </p>
            {chosenCleaner ? <RepeatCleaner key={panel} {...chosenCleaner} {...panelProps} /> : lacking.length > 0 && !panel && (
              <div className="repeat-section__ask" ref={hadNoCleaner ? bringIntoView : undefined}>
                <p>{t("needCleaner", { count: openCount })}</p>
                {lacking.map(({ cleaner, jobs }) => (
                  <button key={cleaner.id} className="button button--primary" type="button" onClick={() => open(cleaner.id)}>
                    {t("assignToo", { name: cleaner.name, count: jobs.length })}
                  </button>
                ))}
              </div>
            )}
            {panel === "more" && series.model && <RepeatMore job={job} series={series} {...panelProps} />}
            {panel === "stop" && <RepeatStop job={job} series={series} currentUid={currentUid} {...panelProps} />}
            {!panel && (
              <>
                <NextServices jobs={series.following} onOpenJob={onOpenJob} />
                <div className="button-row">
                  {series.model && <button className="button" type="button" onClick={() => open("more")}>{t(series.endsOn ? "more" : "again")}</button>}
                  {(series.endsOn || series.following.length > 0) && <button className="button" type="button" onClick={() => open("stop")}>{t("stop")}</button>}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </JobDetailSection>
  );
}
