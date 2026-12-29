import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import { clipboardText } from "./clipboardTable.js";
import { schedulePasteCount, schedulePasteMessage } from "./schedulePasteMessages.js";

export function Banner({ tone = "", children }) {
  return (
    <div className={`cf-banner${tone && ` cf-banner--${tone}`}`} role={tone === "risk" ? "alert" : "status"}>
      <Icon name={tone ? "alert" : "info"} size={18} />
      <div>{children}</div>
    </div>
  );
}

/** Pasting anywhere on the screen, from the button or into the field. A text that was read folds away on a phone. */
export function usePasteText({ setText, addText, isBusy, hasResults }) {
  const [isOpen, setIsOpen] = useState(!hasResults);
  const [problem, setProblem] = useState(null);
  const fieldRef = useRef(null);
  const resultsRef = useRef(null);

  function addPasted(pasted) {
    addText(pasted);
    setProblem(null);
    setIsOpen(false);
  }

  useEffect(() => {
    function handlePaste(event) {
      const field = event.target === fieldRef.current ? fieldRef.current : null;
      if (isBusy || (!field && event.target.closest?.("input, select, textarea"))) return;
      const pasted = clipboardText(event.clipboardData);
      if (!pasted.trim()) return;
      if (!field) {
        event.preventDefault();
        addPasted(pasted);
      } else {
        // The browser pastes plain text by itself; a rebuilt table has to be placed.
        if (pasted !== event.clipboardData.getData("text/plain")) {
          event.preventDefault();
          field.setRangeText(pasted, field.selectionStart, field.selectionEnd, "end");
          setText(field.value);
        }
        setIsOpen(false);
      }
    }
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  });

  async function pasteFromButton() {
    try {
      const pasted = await navigator.clipboard.readText();
      if (!pasted.trim()) { setProblem("pasteEmpty"); return; }
      addPasted(pasted);
      resultsRef.current?.focus({ preventScroll: true });
    } catch {
      setProblem("pasteBlocked");
      fieldRef.current?.focus();
    }
  }

  return {
    fieldRef, resultsRef, problem, pasteFromButton, isCollapsed: !isOpen && hasResults,
    open: () => setIsOpen(true), reset: () => { setProblem(null); setIsOpen(true); },
  };
}

/** The card with the pasted text. */
export function PasteText({ paste, text, label, placeholder, privacy, isBusy, onChange, onClear }) {
  const { language } = useTranslation();
  const id = useId();
  const t = (key) => schedulePasteMessage(language, key);
  const { isCollapsed } = paste;
  const hasText = Boolean(text.trim());

  return (
    <div className="paste-card paste-text">
      <div className="paste-text__head">
        <label htmlFor={`${id}-text`}>{label}</label>
        {isCollapsed && <span className="paste-text__summary">{schedulePasteCount(language, "lines", text.trim().split(/\n+/).length)}</span>}
        <div className="paste-text__actions">
          <button className={`button button--small paste-text__paste${hasText ? "" : " button--primary"}`} type="button" disabled={isBusy} onClick={paste.pasteFromButton}>
            <Icon name="clipboard" size={16} />{t("paste")}
          </button>
          {isCollapsed && <button className="button button--small paste-text__open" type="button" onClick={paste.open}>{t("editText")}</button>}
          {hasText && <button className="button button--small" type="button" disabled={isBusy} onClick={onClear}>{t("clear")}</button>}
        </div>
      </div>
      <textarea id={`${id}-text`} ref={paste.fieldRef} value={text} placeholder={placeholder} aria-describedby={`${id}-privacy`}
        readOnly={isBusy} spellCheck={false} autoCapitalize="sentences" onChange={(event) => onChange(event.target.value)} />
      {paste.problem && <p className="paste-text__problem" role="status">{t(paste.problem)}</p>}
      <p id={`${id}-privacy`} className="paste-text__privacy">{privacy}</p>
    </div>
  );
}
