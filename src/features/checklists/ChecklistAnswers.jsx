import { useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { leaveOnScroll } from "../../components/leaveOnScroll.js";
import { formatChecklistInventoryAnswer } from "../../i18n/checklistInventoryMessages.js";
import {
  checklistInventoryLevels,
  checklistInventoryQuantityMax,
  supportsChecklistInventoryQuantity,
  validChecklistInventoryQuantity,
} from "../../../functions/src/checklistInventory.js";
import { checklistDefinitionText } from "./serviceTypeChecklistMessages.js";

// Anything that is not answered yet needs attention.
const answerTones = {
  DONE: "ok", HIGH: "ok",
  NOT_APPLICABLE: "neutral", MEDIUM: "neutral",
  LOW: "attention",
  EMPTY: "warning", NEEDS_RESTOCK: "warning",
};
const toneIcons = { ok: "check", neutral: "minus", attention: "alert", warning: "alert" };
const answerTone = (item) => answerTones[item.answer] || "attention";

export function isAnswered(item) {
  return Boolean(item.answer) && item.answer !== "UNANSWERED";
}

export function needsRestock(item, definitionVersion) {
  return item.answer === "NEEDS_RESTOCK" || (definitionVersion === 2 && ["LOW", "EMPTY"].includes(item.answer));
}

export function checklistLabel(item, translate) {
  return checklistDefinitionText(translate, item?.labelKey || item?.id || "checklists.itemCount", item?.label);
}

/** One room, or the stock: a line with how much of it is answered, which opens on its answers. */
function AnswerGroup({ id, title, items, restockCount, translate, onToggle, children }) {
  const answered = items.filter(isAnswered).length;
  const isComplete = answered === items.length;
  const tone = isComplete && restockCount === 0 ? "ok" : "attention";
  return (
    <details className="checklist-run__room" data-tone={tone} onToggle={onToggle}>
      <summary>
        <span className="checklist-run__answer-icon"><Icon name={toneIcons[tone]} size={14} /></span>
        <h4 id={id}>{title}</h4>
        {restockCount > 0 && <span className="checklist-run__room-note">{translate("checklists.toRestockCount", { count: restockCount })}</span>}
        <span className={`checklist-run__count${isComplete ? " is-complete" : ""}`} data-numeric>{answered}/{items.length}</span>
        <Icon name="chevronD" size={18} />
      </summary>
      <ul className="checklist-run__answers">{children}</ul>
    </details>
  );
}

/** What the cleaner answered, room by room. The manager can correct one answer at a time. */
export function ChecklistAnswers({ checklistRun, translate, onCorrect }) {
  const { definitionVersion, sections = [], inventoryItems = [] } = checklistRun;
  const rooms = useRef(null);
  const [areAllOpen, setAreAllOpen] = useState(false);
  // One answer at a time can be open for correction: "checklist:<id>" or "inventory:<id>".
  const [correcting, setCorrecting] = useState(null);
  const [inventoryLevel, setInventoryLevel] = useState("");
  const [inventoryQuantity, setInventoryQuantity] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [hasError, setHasError] = useState(false);

  const tasks = sections.flatMap((section) => section.items || []);
  const summary = [
    ["checklists.answersDone", tasks.filter((item) => item.answer === "DONE").length],
    ["checklists.answersNotApplicable", tasks.filter((item) => item.answer === "NOT_APPLICABLE").length],
    ["checklists.answersUnanswered", tasks.filter((item) => !isAnswered(item)).length],
  ].filter(([, count], index) => index === 0 || count > 0);
  const groupCount = sections.length + Number(inventoryItems.length > 0);

  const allRooms = () => [...rooms.current.querySelectorAll("details")];
  function toggleAll() {
    allRooms().forEach((room) => { room.open = !areAllOpen; });
    setAreAllOpen(!areAllOpen);
  }

  async function saveCorrection(kind, itemId, answer) {
    setIsSaving(true);
    setHasError(false);
    try {
      await onCorrect(kind, itemId, answer);
      setCorrecting(null);
    } catch {
      setHasError(true);
    } finally {
      setIsSaving(false);
    }
  }

  function answerRow(kind, item) {
    const key = `${kind}:${item.id}`;
    const inventory = kind === "inventory";
    const newInventory = inventory && definitionVersion === 2;
    const prefix = inventory ? "checklists.inventory" : "checklists.answer";
    const options = inventory ? (newInventory ? checklistInventoryLevels(definitionVersion) : ["LOW", "MEDIUM", "HIGH", "NEEDS_RESTOCK"])
      : ["DONE", ...(item.canBeNotApplicable ? ["NOT_APPLICABLE"] : [])];
    const displayAnswer = (answer, quantity) => inventory
      ? formatChecklistInventoryAnswer(translate, answer, quantity)
      : translate(`${prefix}${answer || "UNANSWERED"}`);
    const quantityApplicable = newInventory && supportsChecklistInventoryQuantity(definitionVersion, inventoryLevel);
    const parsedQuantity = quantityApplicable && inventoryQuantity !== "" ? Number(inventoryQuantity) : null;
    const validCorrection = options.includes(inventoryLevel)
      && (parsedQuantity === null || validChecklistInventoryQuantity(parsedQuantity));
    const tone = answerTone(item);
    return <li key={item.id} data-tone={tone} className={item.correctedByManager ? "is-corrected" : undefined}>
      <span className="checklist-run__answer-icon"><Icon name={toneIcons[tone]} size={14} /></span>
      <span className="checklist-run__answer-label">{checklistLabel(item, translate)}</span>
      <strong>{displayAnswer(item.answer, item.quantity)}</strong>
      {item.correctedByManager && <small className="checklist-run__corrected">{translate("checklists.correctedByManager", { answer: displayAnswer(item.cleanerAnswer, item.originalQuantity) })}</small>}
      {onCorrect && correcting !== key && <button className="button button--text checklist-run__correct" type="button" onClick={() => {
        setHasError(false);
        setCorrecting(key);
        setInventoryLevel(options.includes(item.answer) ? item.answer : "");
        setInventoryQuantity(Number.isInteger(item.quantity) ? String(item.quantity) : "");
      }}>{translate("checklists.correctAnswer")}</button>}
      {onCorrect && correcting === key && <div className="checklist-run__correction" role="group" aria-label={translate("checklists.correctAnswerFor", { item: checklistLabel(item, translate) })}>
        {newInventory ? <>
          <label>{translate("checklists.inventoryLevel")}
            <select value={inventoryLevel} disabled={isSaving} onChange={(event) => {
              setInventoryLevel(event.target.value);
              if (!supportsChecklistInventoryQuantity(definitionVersion, event.target.value)) setInventoryQuantity("");
            }}>
              <option value="">{translate("checklists.inventoryUNANSWERED")}</option>
              {options.map((level) => <option key={level} value={level}>{translate(`${prefix}${level}`)}</option>)}
            </select>
          </label>
          {quantityApplicable && <label>{translate("checklists.inventoryQuantityOptional")}
            <input type="number" inputMode="numeric" min={0} max={checklistInventoryQuantityMax} step={1} onWheel={leaveOnScroll}
              value={inventoryQuantity} disabled={isSaving} onChange={(event) => setInventoryQuantity(event.target.value)} />
          </label>}
          <button className="button button--small button--primary" type="button" disabled={isSaving || !validCorrection} onClick={() => saveCorrection(
            kind, item.id, parsedQuantity === null ? inventoryLevel : { level: inventoryLevel, quantity: parsedQuantity },
          )}>{translate("checklists.inventorySaveCorrection")}</button>
        </> : options.filter((answer) => answer !== item.answer).map((answer) => (
          <button key={answer} className="button button--small" type="button" disabled={isSaving} onClick={() => saveCorrection(kind, item.id, answer)}>{translate(`${prefix}${answer}`)}</button>
        ))}
        {item.correctedByManager && <button className="button button--small button--secondary" type="button" disabled={isSaving} onClick={() => saveCorrection(kind, item.id, null)}>{translate("checklists.undoCorrection")}</button>}
        <button className="button button--small button--secondary" type="button" disabled={isSaving} onClick={() => setCorrecting(null)}>{translate("common.cancel")}</button>
        {hasError && <p className="form-error" role="alert">{translate("checklists.correctionError")}</p>}
      </div>}
    </li>;
  }

  const groupProps = { translate, onToggle: () => setAreAllOpen(allRooms().every((room) => room.open)) };

  return (
    <section className="checklist-run__section checklist-run__answers-card" id="checklist-run-answers" aria-labelledby="checklist-answers-title">
      <div className="checklist-run__section-head">
        <div>
          <h3 id="checklist-answers-title">{translate("checklists.answersTitle")}</h3>
          {tasks.length > 0 && <p className="cf-block__subtitle">{summary.map(([key, count]) => translate(key, { count })).join(" · ")}</p>}
        </div>
        {groupCount > 1 && <button className="button button--small" type="button" onClick={toggleAll}>
          {translate(areAllOpen ? "checklists.closeAll" : "checklists.openAll")}
        </button>}
      </div>
      <div className="checklist-run__rooms" ref={rooms}>
        {sections.map((section) => (
          <AnswerGroup key={section.id} id={`run-section-${section.id}`} items={section.items || []} restockCount={0} {...groupProps}
            title={checklistDefinitionText(translate, section.titleKey || section.id, section.title)}>
            {(section.items || []).map((item) => answerRow("checklist", item))}
          </AnswerGroup>
        ))}
        {inventoryItems.length > 0 && (
          <AnswerGroup id="checklist-saved-inventory-title" items={inventoryItems} {...groupProps}
            restockCount={inventoryItems.filter((item) => needsRestock(item, definitionVersion)).length}
            title={translate("checklists.inventoryCount")}>
            {inventoryItems.map((item) => answerRow("inventory", item))}
          </AnswerGroup>
        )}
      </div>
    </section>
  );
}
