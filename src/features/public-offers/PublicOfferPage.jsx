import { useEffect, useRef, useState } from "react";
import { BrandMark } from "../../components/BrandMark.jsx";
import { Icon } from "../../components/Icon.jsx";
import { StateCard } from "../../components/UiPrimitives.jsx";
import { phoneLanguage, usePublicTranslation } from "../../i18n/translations.js";
import { dayHeading, formatServiceTime } from "../../lib/presentation.js";
import { LanguagePicker } from "../checklists/LanguagePicker.jsx";
import { FIRST_ACCEPT_WINS } from "../jobs/automaticOffers.js";
import { serviceToday } from "../weekly-close/weeklyCloseModel.js";
import { PublicOfferAssignmentAcknowledgment } from "./PublicOfferAssignmentAcknowledgment.jsx";
import { PublicOfferCompensation } from "./PublicOfferCompensation.jsx";
import {
  acknowledgePublicOfferAssignment,
  getPublicOffer,
  respondToPublicOffer,
} from "./publicOfferService.js";
import "./publicOffer.css";

/** Why there is no offer to show. A closed link has nothing to try again. */
const loadProblems = {
  offer_not_found: { isClosed: true, title: "publicOffer.closedTitle", message: "publicOffer.notFound" },
  offer_expired: { isClosed: true, title: "publicOffer.closedTitle", message: "publicOffer.expired" },
  offer_unavailable: { isClosed: true, title: "publicOffer.closedTitle", message: "publicOffer.unavailable" },
  offer_already_taken: { isClosed: true, title: "publicOffer.takenTitle", message: "publicOffer.alreadyTaken" },
  offer_stale_schedule: { title: "publicOffer.staleTitle", message: "publicOffer.staleSchedule" },
};
const loadFailed = { title: "publicOffer.loadErrorTitle", message: "publicOffer.loadError" };

const momentTitles = {
  open: "publicOffer.title",
  hub: "publicOffer.hubTitle",
  accepted: "publicOffer.acceptedTitle",
  interested: "publicOffer.interestedTitle",
  declined: "publicOffer.declinedTitle",
  assigned: "publicOffer.assignmentTitle",
  present: "publicOffer.assignmentAcknowledgedTitle",
};
const resultMessages = {
  accepted: "publicOffer.jobConfirmed",
  interested: "publicOffer.interestedConfirmation",
  declined: "publicOffer.declinedConfirmation",
};

function offerMoment(offer, confirmsImmediately) {
  // New Hosting can load before updated Functions. Preserve the old Hub route
  // while the backend still advertises an automatic offer without link acceptance.
  if (!confirmsImmediately && offer.offerDistributionMode === FIRST_ACCEPT_WINS) return "hub";
  if (offer.status === "ACCEPTED") return "accepted";
  if (offer.assignmentAcknowledgment === "CONFIRMED") return "present";
  if (offer.assignmentAcknowledgment === "AWAITING_CONFIRMATION") return "assigned";
  if (offer.status === "DECLINED") return "declined";
  return offer.status === "INTERESTED" && !confirmsImmediately ? "interested" : "open";
}

function ServiceMoment({ offer, language, translate }) {
  const day = dayHeading(offer.scheduledDate, serviceToday(), language);
  const time = formatServiceTime(offer.scheduledStart, language) || offer.scheduledStart;
  return (
    <div>
      <dt><Icon name="calendar" size={16} />{translate("publicOffer.when")}</dt>
      <dd>
        <span>{day ? `${day.title}, ${day.detail}` : translate("publicOffer.dateNotSet")}</span>
        <span className={time ? "public-offer__figure" : "public-offer__missing"}>{time || translate("publicOffer.timeNotSet")}</span>
      </dd>
    </div>
  );
}

export function PublicOfferPage({ token }) {
  const [offer, setOffer] = useState(null);
  const [offerLoadAttempt, setOfferLoadAttempt] = useState(0);
  // Who the link is for is known once it answers. Until then, and on a closed link, read like the phone.
  const { language, setLanguage, translate } = usePublicTranslation(offer ? offer.preferredLanguage : phoneLanguage());
  const [loadError, setLoadError] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [answering, setAnswering] = useState(null);
  const [responseError, setResponseError] = useState(null);
  const titleRef = useRef(null);
  const hasAnsweredRef = useRef(false);
  const confirmsImmediately = offer?.confirmationMode === FIRST_ACCEPT_WINS;
  const moment = offer && offerMoment(offer, confirmsImmediately);

  function handleResponseError(error) {
    if (Object.hasOwn(loadProblems, error.code)) {
      setLoadError(error.code);
    } else if (error.code === "offer_hub_required") {
      setOffer((current) => ({ ...current, offerDistributionMode: FIRST_ACCEPT_WINS, confirmationMode: null }));
    } else {
      setResponseError(error.code || "request_failed");
    }
  }

  useEffect(() => {
    let isCurrent = true;

    async function loadOffer() {
      if (!token) {
        if (isCurrent) {
          setLoadError("offer_not_found");
          setIsLoading(false);
        }
        return;
      }

      setIsLoading(true);
      setLoadError(null);

      try {
        const loadedOffer = await getPublicOffer(token);

        if (isCurrent) {
          setOffer(loadedOffer);
        }
      } catch (error) {
        if (isCurrent) {
          setLoadError(error.code || "request_failed");
        }
      } finally {
        if (isCurrent) {
          setIsLoading(false);
        }
      }
    }

    loadOffer();

    return () => {
      isCurrent = false;
    };
  }, [token, offerLoadAttempt]);

  // The answer removes the button that had the focus: carry on from the title, which now says the result.
  useEffect(() => {
    if (!hasAnsweredRef.current) return;
    hasAnsweredRef.current = false;
    titleRef.current?.focus({ preventScroll: true });
  }, [moment, loadError]);

  async function answer(kind, send) {
    setAnswering(kind);
    setResponseError(null);

    try {
      const change = await send();
      setOffer((currentOffer) => ({ ...currentOffer, ...change }));
    } catch (error) {
      handleResponseError(error);
    } finally {
      hasAnsweredRef.current = true;
      setAnswering(null);
    }
  }

  const submitResponse = (status) => answer(status, async () => {
    const result = await respondToPublicOffer({ token, status, scheduleRevision: confirmsImmediately ? offer.scheduleRevision : undefined });
    return { status: result.status };
  });

  const acknowledgeAssignment = () => answer("PRESENCE", async () => {
    const result = await acknowledgePublicOfferAssignment({ token });
    return { assignmentAcknowledgment: result.assignmentAcknowledgment };
  });

  const problem = !isLoading && loadError ? loadProblems[loadError] || loadFailed : null;
  const shown = !isLoading && !loadError && offer ? offer : null;
  const acceptance = confirmsImmediately ? "ACCEPTED" : "INTERESTED";

  return (
    <main className="public-offer-page checklist-public-page">
      <article className="panel public-checklist public-offer" aria-labelledby="public-offer-title" aria-busy={isLoading}>
        <header className="public-checklist__header">
          <div className="public-checklist__topline">
            <p className="public-checklist__brand"><BrandMark className="public-checklist__mark" />CleanFlow</p>
            <LanguagePicker language={language} setLanguage={setLanguage} translate={translate} />
          </div>
          {shown && (
            <>
              <h1 id="public-offer-title" className="panel__title" ref={titleRef} tabIndex={-1}>{translate(momentTitles[moment])}</h1>
              {moment !== "hub" && <p className="public-checklist__property">{shown.propertyName || translate("properties.unnamed")}</p>}
            </>
          )}
          {problem && (
            <div className="public-offer__problem" role="alert">
              <h1 id="public-offer-title" className="panel__title" ref={titleRef} tabIndex={-1}>{translate(problem.title)}</h1>
              <p className="public-checklist__context">{translate(problem.message)}</p>
              {problem.isClosed && <p className="public-checklist__context">{translate("publicOffer.askManager")}</p>}
            </div>
          )}
        </header>

        {isLoading && <section><StateCard message={translate("publicOffer.loading")} status="status" /></section>}

        {problem && !problem.isClosed && (
          <div className="public-offer__answer">
            <button className="button button--primary" type="button" onClick={() => setOfferLoadAttempt((attempt) => attempt + 1)}>
              {translate("common.retry")}
            </button>
          </div>
        )}

        {shown && moment !== "hub" && (
          <dl className="public-offer__facts">
            <ServiceMoment offer={shown} language={language} translate={translate} />
            <PublicOfferCompensation
              offeredPay={shown.offeredPay}
              offeredFirstSlotExtraCents={shown.offeredFirstSlotExtraCents}
              offeredPayEstimated={shown.offeredPayEstimated}
              recipientTranslation={{ language, translate }}
              amount={shown.offeredCompensation}
            />
          </dl>
        )}

        {shown && responseError && (
          <p className="public-offer__error" role="alert">{translate("publicOffer.responseError")}</p>
        )}

        {shown && moment === "hub" && (
          <div className="public-offer__answer">
            <p>{translate("publicOffer.hubRequired")}</p>
            <a className="button button--primary" href="/agenda">{translate("publicOffer.openHub")}</a>
          </div>
        )}

        {shown && moment === "open" && (
          <div className="public-offer__answer" role="group" aria-labelledby="public-offer-title">
            <button className="button button--primary" type="button" disabled={Boolean(answering)} onClick={() => submitResponse(acceptance)}>
              {translate(answering === acceptance ? "publicOffer.responding" : confirmsImmediately ? "publicOffer.confirmJob" : "cleaner.interested")}
            </button>
            <button className="button button--secondary" type="button" disabled={Boolean(answering)} onClick={() => submitResponse("DECLINED")}>
              {translate(answering === "DECLINED" ? "publicOffer.responding" : "cleaner.notAvailable")}
            </button>
            <p className="public-offer__note">
              {translate(confirmsImmediately ? "publicOffer.firstConfirmationWins" : "publicOffer.interestDoesNotReserve")}
            </p>
          </div>
        )}

        {shown && ["assigned", "present"].includes(moment) && (
          <PublicOfferAssignmentAcknowledgment
            state={shown.assignmentAcknowledgment}
            isSaving={Boolean(answering)}
            onConfirm={acknowledgeAssignment}
            recipientTranslation={{ language, translate }}
          />
        )}

        {shown && resultMessages[moment] && (
          <p className="public-offer__result" data-result={moment} role="status">{translate(resultMessages[moment])}</p>
        )}
      </article>
    </main>
  );
}
