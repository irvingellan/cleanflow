import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";

// A property belongs to a client and a job happens at a property: a step opens when it can be finished.
const order = [
  { step: "client" },
  { step: "property", needs: "client" },
  { step: "cleaner" },
  { step: "job", needs: "property" },
];

/** Home of a company that has no job yet: what to register, in the order the app needs it. */
export function FirstSteps({ done, onOpen }) {
  const { translate } = useTranslation();
  const next = order.find(({ step }) => !done[step]).step;

  return (
    <section className="cf-block first-steps" aria-labelledby="first-steps-title">
      <div className="cf-block__header">
        <div>
          <h3 id="first-steps-title">{translate("firstSteps.title")}</h3>
          <p className="cf-block__subtitle">{translate("firstSteps.subtitle")}</p>
        </div>
      </div>
      <ol className="first-steps__list" aria-label={translate("firstSteps.title")}>
        {order.map(({ step, needs }, index) => {
          const isDone = Boolean(done[step]);
          const isWaiting = !isDone && needs && !done[needs];
          const Row = isDone || isWaiting ? "div" : "button";
          return (
            <li key={step} aria-current={step === next ? "step" : undefined}
              className={`first-steps__item${isDone ? " is-done" : ""}${isWaiting ? " is-waiting" : ""}${step === next ? " is-next" : ""}`}>
              <Row className="first-steps__row" {...(Row === "button" ? { type: "button", onClick: () => onOpen(step) } : {})}>
                <span className="first-steps__mark" aria-hidden="true">{isDone ? <Icon name="check" size={16} /> : index + 1}</span>
                <span className="first-steps__text">
                  <strong>{translate(`firstSteps.${step}`)}</strong>
                  <span>{isDone ? translate("firstSteps.done") : translate(isWaiting ? `firstSteps.${step}Waiting` : `firstSteps.${step}Hint`)}</span>
                </span>
                {Row === "button" && <Icon name="arrowR" size={18} />}
              </Row>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
