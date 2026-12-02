// Interactive "put CleanFlow on your Home Screen / Dock" guide, shared by the cleaner
// schedule, the manager app and the owner portal. One tap where the browser offers its
// own install dialog; an animated step-by-step everywhere else (iPhone, Mac Safari).
import { useEffect, useRef, useState } from "react";
import { installText } from "./installCopy.js";
import { computerBrowsers, detectBrowser, detectPlatform, guideDevices, guideFor } from "./installEnvironment.js";
import { InstallScene } from "./InstallScene.jsx";
import { stepsFor } from "./installSteps.js";

const benefits = {
  cleaner: ["benefit.oneTap", "benefit.fullScreen", "benefit.alerts"],
  manager: ["benefit.oneTap", "benefit.ownWindow", "benefit.alerts"],
  client: ["benefit.oneTap", "benefit.noLink", "benefit.fullScreen"],
};

function CheckGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
}

/**
 * @param {{
 *   language: string, audience: "cleaner"|"manager"|"client",
 *   install?: { canPrompt: boolean, prompt: () => Promise<string> },
 *   iconSrc: string, appName: string, standalone?: boolean, note?: string,
 *   initialTarget?: object, onDone?: Function, onClose?: Function, closeLabel?: string,
 *   headingLevel?: 2|3,
 * }} props
 */
export function InstallGuide({
  language, audience, install = { canPrompt: false, prompt: async () => "unavailable" }, iconSrc, appName,
  standalone = false, note = "", initialTarget, onDone, onClose, closeLabel, headingLevel = 2,
}) {
  const t = (key, values) => installText(language, key, values);
  const [target, setTarget] = useState(() => initialTarget || guideFor(detectPlatform(), detectBrowser()));
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState("guide");
  const [promptState, setPromptState] = useState("idle");
  const [copied, setCopied] = useState(false);
  const heading = useRef(null);
  const swipeStart = useRef(null);
  const steps = stepsFor(target);
  const current = steps[Math.min(step, steps.length - 1)];
  const last = step >= steps.length - 1;
  const Heading = headingLevel === 3 ? "h3" : "h2";

  useEffect(() => { if (phase === "done") heading.current?.focus(); }, [phase]);

  function choose(next) {
    setTarget((previous) => ({ ...previous, ...next }));
    setStep(0);
  }

  function finish() {
    setPhase("done");
    onDone?.();
  }

  async function installNow() {
    setPromptState("busy");
    const outcome = await install.prompt();
    if (outcome === "accepted") {
      setPromptState("idle");
      finish();
    } else {
      setPromptState(outcome === "dismissed" ? "idle" : "failed");
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function onKeyDown(event) {
    if (event.key === "ArrowRight" && !last) setStep(step + 1);
    if (event.key === "ArrowLeft" && step > 0) setStep(step - 1);
  }

  function onTouchEnd(event) {
    const start = swipeStart.current;
    swipeStart.current = null;
    const end = event.changedTouches?.[0];
    if (start === null || !end) return;
    const delta = end.clientX - start;
    if (delta < -40 && !last) setStep(step + 1);
    if (delta > 40 && step > 0) setStep(step - 1);
  }

  const header = (
    <header className="ixg-hero">
      <img className="ixg-hero__icon" src={iconSrc} alt="" />
      <div>
        <Heading ref={heading} tabIndex={-1} id={`ixg-title-${audience}`}>{phase === "done" ? t("done.title") : t(`title.${audience}`)}</Heading>
        {phase !== "done" && <p className="ixg-lead">{t(`lead.${audience}`)}</p>}
      </div>
    </header>
  );

  if (standalone) {
    return (
      <section className="ixg" aria-labelledby={`ixg-title-${audience}`}>
        {header}
        <p className="ixg-note is-success"><CheckGlyph />{t("standalone")}</p>
        {onClose && <button type="button" className="ixg-btn ixg-btn--quiet" onClick={onClose}>{closeLabel || t("close")}</button>}
      </section>
    );
  }

  if (phase === "done") {
    return (
      <section className="ixg ixg--done" aria-labelledby={`ixg-title-${audience}`}>
        {header}
        <div className="ixg-done" role="status">
          <span className="ixg-done__check"><CheckGlyph /></span>
          <p>{t(target.device === "computer" ? "done.computer" : "done.phone", { app: appName })}</p>
          {note && <p className="ixg-note">{note}</p>}
        </div>
        <div className="ixg-actions">
          {onClose && <button type="button" className="ixg-btn ixg-btn--primary" onClick={onClose}>{closeLabel || t("close")}</button>}
          <button type="button" className="ixg-btn ixg-btn--quiet" onClick={() => { setPhase("guide"); setStep(0); }}>{t("replay")}</button>
        </div>
      </section>
    );
  }

  const oneTap = install.canPrompt && !target.inApp;
  return (
    <section className="ixg" aria-labelledby={`ixg-title-${audience}`}>
      {header}
      <ul className="ixg-benefits">{benefits[audience].map((key) => <li key={key}><CheckGlyph />{t(key)}</li>)}</ul>

      {oneTap && (
        <div className="ixg-onetap">
          <button type="button" className="ixg-btn ixg-btn--primary ixg-btn--big" onClick={installNow} disabled={promptState === "busy"}>
            <img src={iconSrc} alt="" />{t("installNow")}
          </button>
          <p className="ixg-hint">{t(promptState === "failed" ? "installFailed" : "installNote")}</p>
          <p className="ixg-divider"><span>{t("orSteps")}</span></p>
        </div>
      )}

      {target.inApp && (
        <div className="ixg-note is-attention">
          <div><strong>{t("inapp.title")}</strong><p>{t("inapp.body")}</p></div>
          <button type="button" className="ixg-btn ixg-btn--secondary" onClick={copyLink}>{t("copy")}</button>
          {copied && <p role="status" className="ixg-hint">{t("copied")}</p>}
        </div>
      )}
      {target.unsupported && target.device === "computer" && <p className="ixg-note is-attention">{t("unsupported")}</p>}

      <div className="ixg-pickers">
        <div className="ixg-seg" role="group" aria-label={t("device")}>
          {guideDevices.map((device) => (
            <button key={device} type="button" aria-pressed={target.device === device} onClick={() => choose({ device, inApp: false, unsupported: false })}>{t(`device.${device}`)}</button>
          ))}
        </div>
        {target.device === "computer" && (
          <div className="ixg-seg ixg-seg--small" role="group" aria-label={t("browser")}>
            {computerBrowsers.map((browser) => (
              <button key={browser} type="button" aria-pressed={target.computerBrowser === browser} onClick={() => choose({ computerBrowser: browser, unsupported: false })}>{t(`browser.${browser}`)}</button>
            ))}
          </div>
        )}
      </div>

      <div
        className="ixg-stage"
        tabIndex={0}
        role="group"
        aria-roledescription="carousel"
        aria-label={t("step", { n: step + 1, total: steps.length })}
        onKeyDown={onKeyDown}
        onTouchStart={(event) => { swipeStart.current = event.touches?.[0]?.clientX ?? null; }}
        onTouchEnd={onTouchEnd}
      >
        <InstallScene scene={current.scene} device={target.device} language={language} iconSrc={iconSrc} appName={appName} />
        <div className="ixg-caption" aria-live="polite">
          <p className="ixg-count">{t("step", { n: step + 1, total: steps.length })}</p>
          <p className="ixg-text">{t(current.text, { app: appName })}</p>
          {current.hint && <p className="ixg-hint">{t(current.hint)}</p>}
          {target.device === "ios" && target.phoneBrowser === "other" && step === 0 && <p className="ixg-hint">{t("note.iosOtherBrowser")}</p>}
        </div>
      </div>

      <div className="ixg-nav">
        <button type="button" className="ixg-btn ixg-btn--secondary" onClick={() => setStep(step - 1)} disabled={step === 0}>{t("back")}</button>
        <div className="ixg-dots">
          {steps.map((item, index) => (
            <button key={`${item.scene}-${index}`} type="button" aria-label={t("goTo", { n: index + 1 })} aria-current={index === step ? "step" : undefined} onClick={() => setStep(index)} />
          ))}
        </div>
        {last
          ? <button type="button" className="ixg-btn ixg-btn--primary" onClick={finish}>{t("finish")}</button>
          : <button type="button" className="ixg-btn ixg-btn--primary" onClick={() => setStep(step + 1)}>{t("next")}</button>}
      </div>

      {note && <p className="ixg-note">{note}</p>}
      {onClose && <button type="button" className="ixg-btn ixg-btn--quiet" onClick={onClose}>{closeLabel || t("later")}</button>}
    </section>
  );
}
