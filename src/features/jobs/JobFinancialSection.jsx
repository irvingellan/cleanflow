import { JobDetailSection } from "./JobDetailSection.jsx";
import { DetailItem } from "../../components/UiPrimitives.jsx";
import { formatPrice } from "../../lib/presentation.js";
import { AdditionalFees } from "../billing/AdditionalFees.jsx";
import { additionalFees } from "../billing/billingStatementModel.js";
import { resolveJobPricing } from "../pricing/pricingModel.js";
import { formatPricingRate, pricingMessage } from "../pricing/pricingMessages.js";
import { JobPriceFields } from "./JobPriceFields.jsx";
import { JobPriceCorrectionForm } from "./JobPriceCorrection.jsx";
import { canEditJobCleanerPay, jobHasRecordedPayout } from "./jobPricingForm.js";
import { serviceTypeMessage } from "./serviceTypeMessages.js";

/** The Financial section of Job Detail: the financial snapshot and the price edit form. */
export function JobFinancialSection({
  job,
  translate,
  language,
  grossMargin,
  isEditingPrices,
  startPriceEdit,
  hasSavedPrices,
  savePrices,
  priceValues,
  setPriceValues,
  priceSaveError,
  isSavingPrices,
  setIsEditingPrices,
  setPriceSaveError,
  onCorrectPrice,
  onRefresh,
  cleanerPay = null,
}) {
  const { client, cleaner } = resolveJobPricing(job);
  const paid = jobHasRecordedPayout(job);
  const canEdit = canEditJobCleanerPay(job);
  const canCorrectPrice = Boolean(onCorrectPrice && paid);
  const editLabel = paid && canEdit ? "jobs.editCleanerPay" : "jobs.editPrices";
  const fees = job.billing?.additionalFees ?? [];
  const canChangeFees = Boolean(onRefresh) && !job.archivedAt && job.operationalStatus !== "CANCELLED";
  return (
    <JobDetailSection jobId={job.id} title={translate("jobs.section.financial")}>
    <section className="service-financial-summary" aria-label={translate("lifecycle.financialSnapshot")}>
      <h3>{translate("lifecycle.financialSnapshot")}</h3>
      <dl className="detail-list">
        <DetailItem label={translate("jobs.clientPrice")} value={formatPricingRate(client, language, translate)} />
        {fees.length > 0 && <DetailItem label={translate("additionalFee.title")} value={additionalFees(job)
          ? formatPrice(additionalFees(job).feeCents / 100, translate) : translate("additionalFee.unreadable")} />}
        <DetailItem label={cleaner.perCleaner ? pricingMessage(language, "teamAmount") : translate("jobs.cleanerPayout")} value={formatPricingRate(cleaner, language, translate)} />
        <DetailItem label={translate("jobs.grossMargin")} value={grossMargin === null
          ? translate("jobs.notSet") : formatPrice(grossMargin, translate)} />
      </dl>
    </section>
    <section className="job-pricing" aria-label={translate(canCorrectPrice ? "jobs.correctPrice" : "jobs.editPrices")}>
      {canCorrectPrice && <JobPriceCorrectionForm key={job.id} job={job} translate={translate} onCorrectPrice={onCorrectPrice} />}
      {(!canCorrectPrice || canEdit) && !isEditingPrices && (
        <button className="button" type="button" disabled={!canEdit} onClick={startPriceEdit}>
          {translate(editLabel)}
        </button>
      )}
      {!canEdit && !canCorrectPrice && <p className="form-hint">{serviceTypeMessage(language, "paidPrices")}</p>}
      {hasSavedPrices && !isEditingPrices && (
        <p className="form-success" role="status">{translate("jobs.pricesSaved")}</p>
      )}
      {isEditingPrices && canEdit && (
        <form className="cleaning-form" noValidate onSubmit={savePrices}>
          <JobPriceFields cleanerOnly={paid} values={priceValues} disabled={isSavingPrices} onChange={(event) => {
            const { name, value } = event.target;
            setPriceValues((current) => ({ ...current, [name]: value, ...(name === "cleanerMode" ? { fixedPerCleaner: false } : {}) }));
          }} />
          {priceSaveError && <p className="form-error" role="alert">{priceSaveError}</p>}
          <div className="button-row">
            <button
              className="button"
              type="button"
              disabled={isSavingPrices}
              onClick={() => {
                setIsEditingPrices(false);
                setPriceSaveError("");
              }}
            >
              {translate("common.cancel")}
            </button>
            <button className="button button--primary" type="submit" disabled={isSavingPrices}>
              {isSavingPrices ? translate("jobs.savingPrices") : translate("jobs.savePrices")}
            </button>
          </div>
        </form>
      )}
    </section>
    {canChangeFees && <AdditionalFees key={`fees-${job.id}`} jobs={[{ id: job.id, name: "", fees }]} onChanged={onRefresh} translate={translate} />}
    {cleanerPay}

    </JobDetailSection>
  );
}
