import { useEffect, useState } from "react";
import { useBackHandler } from "../../components/shell/screenNavigation.js";
import { BackButton, FormGroup } from "../../components/UiPrimitives.jsx";
import { useTranslation } from "../../i18n/translations.js";
import {
  supportedCleanerTeamTypes,
  supportedPaymentMethods,
} from "./cleanerService.js";
import {
  cleanerProfileLimits,
  cleanerToForm,
  normalizeCleanerPhone,
  supportedCleanerLanguages,
} from "./cleanerProfile.js";

export function CleanerProfileForm({
  cleaner,
  onBack,
  onSave,
  onSaved,
}) {
  const { translate } = useTranslation();
  const isEditing = Boolean(cleaner);
  const [formValues, setFormValues] = useState(() =>
    cleanerToForm(cleaner),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    setFormValues(cleanerToForm(cleaner));
    setFormError("");
    setIsSaving(false);
  }, [cleaner]);

  function updateField(event) {
    const { name, value, checked, type } = event.target;

    setFormValues((currentValues) => ({
      ...currentValues,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  async function saveCleaner(event) {
    event.preventDefault();
    const name = formValues.name.trim();
    const phone = normalizeCleanerPhone(formValues.phone);
    const cityOrRegion = formValues.cityOrRegion.trim();
    const internalNotes = formValues.internalNotes.trim();
    const paymentContact = formValues.paymentContact.trim();

    // Every problem is listed at once, so the form is fixed in one pass.
    const errors = [];
    if (!name) errors.push(translate("cleaners.nameRequired"));
    if (!phone) errors.push(translate("cleaners.phoneRequired"));
    else if (!/^\+\d{7,15}$/.test(phone)) errors.push(translate("cleaners.phoneInvalid"));
    if (!supportedCleanerLanguages.includes(formValues.preferredLanguage)) errors.push(translate("cleaners.preferredLanguageRequired"));
    if (!supportedCleanerTeamTypes.includes(formValues.teamType)) errors.push(translate("cleaners.teamTypeInvalid"));
    if (errors.length) {
      setFormError(errors.join(" "));
      return;
    }

    if (!supportedPaymentMethods.includes(formValues.preferredPaymentMethod)) {
      setFormError(translate("cleaners.preferredPaymentMethodInvalid"));
      return;
    }

    if (cityOrRegion.length > cleanerProfileLimits.cityOrRegion) {
      setFormError(
        translate("cleaners.cityOrRegionTooLong", {
          count: cleanerProfileLimits.cityOrRegion,
        }),
      );
      return;
    }

    if (internalNotes.length > cleanerProfileLimits.internalNotes) {
      setFormError(
        translate("cleaners.internalNotesTooLong", {
          count: cleanerProfileLimits.internalNotes,
        }),
      );
      return;
    }

    if (paymentContact.length > cleanerProfileLimits.paymentContact) {
      setFormError(
        translate("cleaners.paymentContactTooLong", {
          count: cleanerProfileLimits.paymentContact,
        }),
      );
      return;
    }

    setIsSaving(true);
    setFormError("");

    try {
      const savedProfile = await onSave(cleaner, {
        name,
        phone,
        preferredLanguage: formValues.preferredLanguage,
        active: formValues.active,
        cityOrRegion,
        teamType: formValues.teamType,
        internalNotes,
        preferredPaymentMethod: formValues.preferredPaymentMethod,
        paymentContact,
      });

      onSaved(savedProfile);
    } catch {
      setFormError(
        translate(isEditing ? "cleaners.updateError" : "cleaners.createError"),
      );
      setIsSaving(false);
    }
  }

  return (
    <section className="form-page" aria-labelledby="cleaner-profile-title">
      <BackButton onClick={onBack} />
      <h2 id="cleaner-profile-title" className="panel__title">
        {translate(isEditing ? "cleaners.editTitle" : "cleaners.createTitle")}
      </h2>

      <form className="cleaning-form" noValidate onSubmit={saveCleaner}>
        <FormGroup title={translate("cleaners.details")}>
          <label className="form-page__wide">
            {translate("cleaners.name")}
            <input name="name" value={formValues.name} onChange={updateField} required />
          </label>

          <label>
            {translate("cleaners.phone")}
            <input
              type="tel"
              name="phone"
              value={formValues.phone}
              placeholder={translate("cleaners.phoneExample")}
              autoComplete="off"
              inputMode="tel"
              onChange={updateField}
              required
            />
          </label>

          <label>
            {translate("cleaners.preferredLanguage")}
            <select
              name="preferredLanguage"
              value={formValues.preferredLanguage}
              onChange={updateField}
              required
            >
              <option value="" disabled>{translate("cleaners.preferredLanguageRequired")}</option>
              <option value="en">{translate("language.english")}</option>
              <option value="pt">{translate("language.portuguese")}</option>
              <option value="es">{translate("language.spanish")}</option>
            </select>
          </label>
        </FormGroup>

        <FormGroup title={translate("cleaners.operations")}>
          <label>
            {translate("cleaners.cityOrRegion")}
            <input
              name="cityOrRegion"
              value={formValues.cityOrRegion}
              maxLength={cleanerProfileLimits.cityOrRegion}
              onChange={updateField}
            />
          </label>

          <label>
            {translate("cleaners.teamType")}
            <select name="teamType" value={formValues.teamType} onChange={updateField}>
              <option value="">{translate("common.notProvided")}</option>
              <option value="SOLO">{translate("cleaners.teamTypeSolo")}</option>
              <option value="COUPLE">{translate("cleaners.teamTypeCouple")}</option>
              <option value="TEAM">{translate("cleaners.teamTypeTeam")}</option>
            </select>
          </label>
        </FormGroup>

        <FormGroup title={translate("cleaners.payment")}>
          <label>
            {translate("cleaners.preferredPaymentMethod")}
            <select
              name="preferredPaymentMethod"
              value={formValues.preferredPaymentMethod}
              onChange={updateField}
            >
              <option value="">{translate("common.notProvided")}</option>
              <option value="ZELLE">Zelle</option>
              <option value="VENMO">Venmo</option>
              <option value="CASH">{translate("cleaners.paymentMethodCash")}</option>
              <option value="CHECK">{translate("cleaners.paymentMethodCheck")}</option>
              <option value="OTHER">{translate("cleaners.paymentMethodOther")}</option>
            </select>
          </label>

          <label>
            {translate("cleaners.paymentContact")}
            <input
              name="paymentContact"
              value={formValues.paymentContact}
              maxLength={cleanerProfileLimits.paymentContact}
              onChange={updateField}
            />
          </label>
        </FormGroup>

        <div className="cleaning-form__group">
          <label className="form-page__wide">
            {translate("cleaners.internalNotes")}
            <textarea
              name="internalNotes"
              rows="4"
              value={formValues.internalNotes}
              maxLength={cleanerProfileLimits.internalNotes}
              onChange={updateField}
            />
          </label>

          <label className="cleaner-active-field">
            <input
              type="checkbox"
              name="active"
              checked={formValues.active}
              onChange={updateField}
            />
            {translate("common.active")}
          </label>
        </div>

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        <div className="button-row">
          <button className="button button--primary" type="submit" disabled={isSaving}>
            {isSaving ? translate("cleaners.saving") : translate("cleaners.save")}
          </button>
        </div>
      </form>
    </section>
  );
}

export function CleanerProfileSuccess({ cleaner, onBack, backLabel }) {
  const { translate } = useTranslation();
  useBackHandler(onBack);

  return (
    <section className="panel success-panel" aria-labelledby="cleaner-success-title">
      <span className="success-mark" aria-hidden="true">
        ✓
      </span>
      <p className="eyebrow">{translate("navigation.cleaners")}</p>
      <h2 id="cleaner-success-title" className="panel__title">
        {translate(cleaner.wasCreated ? "cleaners.created" : "cleaners.updated")}
      </h2>
      <p className="success-panel__detail">{cleaner.name}</p>
      <div className="button-row">
        <button className="button button--primary" type="button" onClick={onBack}>
          {translate(backLabel)}
        </button>
      </div>
    </section>
  );
}
