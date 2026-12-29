import { useState } from "react";
import { isArchived } from "../../lib/archiveState.js";
import { useTranslation } from "../../i18n/translations.js";
import { RecordArchiveControl } from "../../components/RecordArchiveControl.jsx";
import { repeatMessage } from "../repeating-services/repeatMessages.js";
import { JobArchiveReasonFields } from "./JobArchiveReasonFields.jsx";
import { isValidJobArchiveReason, jobArchiveNotifiesCleaner, jobArchiveSummary } from "./jobArchiveReason.js";

const noReason = { reason: "", note: "" };

/** Deleting a service asks for a reason. Other records keep the plain confirmation. */
export function JobArchiveControl({ job, currentUid, canRestore, onArchive, onRestore }) {
  const { language, translate } = useTranslation();
  const [answer, setAnswer] = useState(noReason);

  return (
    <>
      {isArchived(job) && (
        <p className="job-archive__summary">{jobArchiveSummary(job, { translate, language, currentUid })}</p>
      )}
      <RecordArchiveControl
        record={job}
        canRestore={canRestore}
        onRestore={onRestore}
        onArchive={async () => { await onArchive(answer); }}
        onBack={() => setAnswer(noReason)}
        backLabel={translate("jobArchive.back")}
        confirmTitle={translate("jobArchive.confirmTitle")}
        canConfirm={isValidJobArchiveReason(answer)}
        renderDetails={(isSaving) => (
          <>
            {job.repeat && <p>{repeatMessage(language, "deleteOnlyThis")}</p>}
            {jobArchiveNotifiesCleaner(job) && <p><strong>{translate("jobArchive.cleanerNotice")}</strong></p>}
            <JobArchiveReasonFields title={translate("jobArchive.reasonTitle")} value={answer} disabled={isSaving} onChange={setAnswer} />
          </>
        )}
      />
    </>
  );
}
