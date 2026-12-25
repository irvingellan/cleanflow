import { Icon } from "../../components/Icon.jsx";
import { offerPayNote, pricingMessage } from "../pricing/pricingMessages.js";
import { useTranslation } from "../../i18n/translations.js";
import { hasValue } from "../../lib/presentation.js";
import { formatOfferCompensation } from "../jobs/offerCompensation.js";

/** The amount stands out; the conditions that come with it stay readable right below. */
export function PublicOfferCompensation({ amount, offeredPay, offeredFirstSlotExtraCents, offeredPayEstimated, recipientTranslation }) {
  const currentTranslation = useTranslation();
  const { language, translate } = recipientTranslation ?? currentTranslation;
  const note = offeredPay
    ? pricingMessage(language, "reportHours")
    : offerPayNote({ offeredCompensation: amount, offeredFirstSlotExtraCents, offeredPayEstimated }, language);

  return (
    <div>
      <dt><Icon name="dollar" size={16} />{translate("publicOffer.offeredCompensation")}</dt>
      <dd>
        <span className={offeredPay || hasValue(amount) ? "public-offer__figure" : "public-offer__missing"}>
          {formatOfferCompensation({ offeredPay, offeredCompensation: amount }, translate, language)}
        </span>
        {note && <small>{note}</small>}
      </dd>
    </div>
  );
}
