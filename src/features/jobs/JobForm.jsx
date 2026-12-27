import { useState } from "react";
import { defaultServiceType } from "../../../functions/src/serviceTypes.js";
import { nameSearchProps } from "../../components/nameSearch.js";
import { BackButton, FormGroup } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { maximumGuestNameLength } from "./jobCompatibility.js";
import { resolveJobPricing } from "../pricing/pricingModel.js";
import { withHourlyServiceDefaults } from "../pricing/hourlyDefaults.js";
import { jobPriceFormValues } from "./jobPricingForm.js";
import { newJobInput, newJobPriceValues } from "./newJob.js";
import { JobPriceFields } from "./JobPriceFields.jsx";
import { serviceTypeMessage } from "./serviceTypeMessages.js";
import { createJob } from "./jobService.js";
import { SameHouseNotice } from "./SameHouseNotice.jsx";
import { schedulePasteMessage } from "../schedule-paste/schedulePasteMessages.js";
import { RepeatFields } from "../repeating-services/RepeatFields.jsx";
import { repeatMessage } from "../repeating-services/repeatMessages.js";
import { createRepeatedJobs } from "../repeating-services/repeatService.js";
import { useRepeatDraft } from "../repeating-services/useRepeatDraft.js";
import { JobServiceTypeSelect } from "./JobServiceTypeSelect.jsx";

export function CreateCleaningForm({
  property = null,
  properties = [],
  isLoadingProperties = false,
  hasPropertyError = false,
  onBack,
  onCreated,
  onPasteSchedule = null,
}) {
  const { translate, language } = useTranslation();
  const [selectedProperty, setSelectedProperty] = useState(property);
  const [propertySearch, setPropertySearch] = useState("");
  const [formValues, setFormValues] = useState(() => ({
    serviceType: defaultServiceType,
    scheduledDate: "",
    scheduledStart: "11:00",
    ...newJobPriceValues({ property, serviceType: defaultServiceType }),
    guestName: "",
    notes: "",
    requiredCleanerCount: "1",
  }));
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const repeat = useRepeatDraft({ propertyId: selectedProperty?.id, start: formValues.scheduledDate });
  const repeatCount = repeat.selectedDates.length;
  const clientName = selectedProperty?.clientName ?? "";
  const availableProperties = properties.filter(
    (candidate) => candidate.active !== false && !candidate.archivedAt,
  );
  const normalizedSearch = propertySearch.trim().toLocaleLowerCase();
  const matchingProperties = availableProperties.filter((candidate) =>
    `${candidate.name || ""} ${candidate.address || ""}`
      .toLocaleLowerCase()
      .includes(normalizedSearch),
  );
  const propertyOptions = selectedProperty &&
    !matchingProperties.some((candidate) => candidate.id === selectedProperty.id)
    ? [selectedProperty, ...matchingProperties]
    : matchingProperties;

  // Warn only while an amount is still blank; typed amounts are the job's prices.
  const missingRate = [formValues.clientPrice, formValues.cleanerPayout]
    .some((amount) => !String(amount ?? "").trim());
  const legacyType = !selectedProperty?.serviceRates && formValues.serviceType !== defaultServiceType;

  function selectProperty(event) {
    const nextProperty = availableProperties.find(
      (candidate) => candidate.id === event.target.value,
    ) || null;
    if (nextProperty?.id !== selectedProperty?.id) {
      setSelectedProperty(nextProperty);
      setFormValues((currentValues) => ({
        ...currentValues,
        ...jobPriceFormValues(resolveJobPricing({ serviceType: currentValues.serviceType }, {
          property: nextProperty, cleanerCount: Number(currentValues.requiredCleanerCount),
        })),
      }));
    }
    setPropertySearch("");
    setSaveError("");
  }

  function updateField(event) {
    const { name, value } = event.target;

    setFormValues((current) => {
      const next = { ...current, [name]: value };
      if (name === "cleanerMode") next.fixedPerCleaner = false;
      if (name === "serviceType" || name === "requiredCleanerCount") {
        const pricing = jobPriceFormValues(resolveJobPricing({ serviceType: next.serviceType }, {
          property: selectedProperty, cleanerCount: Number(next.requiredCleanerCount),
        }));
        if (name === "serviceType") {
          const rates = resolveJobPricing({ serviceType: next.serviceType }, {
            property: selectedProperty, cleanerCount: Number(next.requiredCleanerCount),
          });
          // Legacy forms kept the entered amounts when changing type before a rate table existed.
          const base = selectedProperty?.serviceRates || value === defaultServiceType ? { ...next, ...pricing } : next;
          return withHourlyServiceDefaults(base, value, rates);
        } else if (selectedProperty?.serviceRates?.[next.serviceType]?.cleaner?.byCleanerCount) {
          return { ...next, cleanerPayout: pricing.cleanerPayout, cleanerMode: pricing.cleanerMode, fixedPerCleaner: pricing.fixedPerCleaner };
        }
      }
      return next;
    });
  }

  /** Reads the house's schedule right before, so a second try never repeats what the first one created. */
  async function createEveryJob(input) {
    const agenda = await repeat.check();
    if (agenda === "ready") {
      const [firstJob] = await createRepeatedJobs(input, { rule: repeat.rule, dates: repeat.selectedDates });
      onCreated(firstJob);
      return;
    }
    setSaveError(repeatMessage(language, agenda));
    setIsSaving(false);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSaveError("");

    if (!selectedProperty) {
      setSaveError(translate("jobs.propertyRequired"));
      return;
    }

    // The form is noValidate (own messages), so the date needs its own check:
    // a service without a date never reaches the agenda.
    if (!formValues.scheduledDate) {
      setSaveError(translate("jobs.dateRequired"));
      return;
    }

    const input = newJobInput(selectedProperty, formValues);

    if (!input) {
      setSaveError(translate("jobs.priceInvalid"));
      return;
    }

    if (repeat.frequency && !repeatCount) {
      setSaveError(repeatMessage(language, "noDays"));
      return;
    }

    setIsSaving(true);
    try {
      if (repeat.frequency) await createEveryJob(input);
      else onCreated(await createJob(input));
    } catch {
      setSaveError(repeat.frequency ? repeatMessage(language, "createError") : translate("jobs.createError"));
      setIsSaving(false);
    }
  }

  return (
    <section className="form-page" aria-labelledby="create-cleaning-title">
      <BackButton onClick={onBack} />

      <h2 id="create-cleaning-title" className="panel__title">
        {translate("jobs.newService")}
      </h2>
      {!property && onPasteSchedule && (
        <p className="form-page__shortcut">
          {schedulePasteMessage(language, "formHint")}
          <button className="button button--text" type="button" disabled={isSaving} onClick={onPasteSchedule}>{schedulePasteMessage(language, "title")}</button>
        </p>
      )}

      <form className="cleaning-form" noValidate onSubmit={handleSubmit}>
        <div className="form-page__columns">
          <div className="form-page__column">
            <FormGroup title={translate("jobs.form.service")}>
              <label className="form-page__wide">
                {translate("properties.search")}
                <input
                  {...nameSearchProps}
                  value={propertySearch}
                  placeholder={translate("properties.searchPlaceholder")}
                  onChange={(event) => setPropertySearch(event.target.value)}
                  disabled={isSaving || (isLoadingProperties && !selectedProperty)}
                />
              </label>

              <label className="form-page__wide">
                {translate("common.property")}
                <select
                  name="propertyId"
                  value={selectedProperty?.id ?? ""}
                  onChange={selectProperty}
                  disabled={isSaving || (!selectedProperty && (isLoadingProperties || hasPropertyError))}
                  required
                >
                  <option value="">{translate("jobs.chooseProperty")}</option>
                  {propertyOptions.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name || translate("properties.unnamed")}
                      {candidate.address ? ` — ${candidate.address}` : ""}
                    </option>
                  ))}
                </select>
              </label>

              {!selectedProperty && isLoadingProperties && (
                <p role="status">{translate("properties.loading")}</p>
              )}
              {!selectedProperty && hasPropertyError && (
                <p role="alert">{translate("properties.error")}</p>
              )}
              {!selectedProperty && !isLoadingProperties && !hasPropertyError && availableProperties.length === 0 && (
                <p role="status">{translate("jobs.noActiveProperties")}</p>
              )}
              {normalizedSearch && matchingProperties.length === 0 && availableProperties.length > 0 && (
                <p>{translate("properties.noMatchingSearch")}</p>
              )}

              <label className="form-page__wide">
                {translate("common.client")}
                <input
                  type="text"
                  value={selectedProperty ? clientName || translate("common.notProvided") : ""}
                  readOnly
                />
              </label>

              <JobServiceTypeSelect value={formValues.serviceType} onChange={updateField} disabled={isSaving} />

              <label>
                {translate("jobs.cleanersNeeded")}
                <select name="requiredCleanerCount" value={formValues.requiredCleanerCount} onChange={updateField} disabled={isSaving}>
                  {Array.from({ length: 10 }, (_, index) => String(index + 1)).map((count) => (
                    <option key={count} value={count}>{count}</option>
                  ))}
                </select>
              </label>

            </FormGroup>

            <FormGroup title={translate("jobs.form.schedule")} isPair>
              <label>
                {translate("common.date")}
                <input
                  type="date"
                  name="scheduledDate"
                  value={formValues.scheduledDate}
                  onChange={updateField}
                  required
                />
              </label>

              <label>
                {translate("jobs.scheduledTime")}
                <input
                  type="time"
                  name="scheduledStart"
                  value={formValues.scheduledStart}
                  onChange={updateField}
                />
              </label>

              {!isSaving && !repeat.frequency && (
                <SameHouseNotice propertyId={selectedProperty?.id} scheduledDate={formValues.scheduledDate} />
              )}

              <RepeatFields draft={repeat} start={formValues.scheduledDate} disabled={isSaving} />
            </FormGroup>
          </div>

          <div className="form-page__column">
            <FormGroup title={translate("jobs.form.amounts")}>
              <JobPriceFields values={formValues} onChange={updateField} disabled={isSaving} />
              {selectedProperty && (
                <p className="form-helper" aria-live="polite">{missingRate
                  ? serviceTypeMessage(language, legacyType ? "legacyTypeRate" : "missingTypeRate")
                  : translate("jobs.propertyPriceHint")}</p>
              )}

            </FormGroup>

            <FormGroup title={translate("jobs.form.more")}>
              <label className="form-page__wide">
                {translate("jobs.guestName")}
                <input
                  type="text"
                  name="guestName"
                  value={formValues.guestName}
                  maxLength={maximumGuestNameLength}
                  onChange={updateField}
                  aria-describedby={repeat.frequency ? "new-service-guest-hint" : undefined}
                />
                {repeat.frequency && <small id="new-service-guest-hint" className="form-helper">{repeatMessage(language, "guestHint")}</small>}
              </label>

              <label className="form-page__wide">
                {translate("common.notes")}
                <textarea
                  name="notes"
                  rows="4"
                  value={formValues.notes}
                  onChange={updateField}
                />
              </label>
            </FormGroup>
          </div>
        </div>

        {saveError && (
          <p className="form-error" role="alert">
            {saveError}
          </p>
        )}

        <div className="button-row">
          <button
            className="button button--primary"
            type="submit"
            disabled={isSaving || (!selectedProperty && (isLoadingProperties || hasPropertyError))}
          >
            {repeatCount ? repeatMessage(language, isSaving ? "creating" : "create", { count: repeatCount })
              : translate(isSaving ? "jobs.creating" : "jobs.create")}
          </button>
        </div>
      </form>
    </section>
  );
}
