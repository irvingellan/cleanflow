// The small card that invites to install on every browser visit; and the sheet that opens
// the interactive guide over any screen.
import { useEffect, useRef, useState } from "react";
import { useCloseOnBack } from "../../components/shell/screenNavigation.js";
import { installText } from "./installCopy.js";
import { isStandalone } from "./installEnvironment.js";
import { InstallGuide } from "./InstallGuide.jsx";
import { dismissInvite, markInstalled, readInviteState, recordVisit, shouldOfferInvite } from "./installInvitePolicy.js";
import { useInstallPrompt } from "./installPrompt.js";

/**
 * Visit counting, "Not now" for this visit and the install prompt for one audience.
 * `busy` keeps the card away while the person is in the middle of a task.
 */
export function useInstallInvite(audience, { busy = false } = {}) {
  const install = useInstallPrompt();
  const [state, setState] = useState(() => readInviteState(audience));
  const [standalone] = useState(() => isStandalone());
  useEffect(() => { setState(recordVisit(audience)); }, [audience]);
  useEffect(() => {
    if (install.installed) setState(markInstalled(audience));
  }, [audience, install.installed]);
  return {
    install,
    standalone,
    installed: install.installed || Boolean(state.doneAt),
    visible: shouldOfferInvite(state, { audience, standalone, installed: install.installed, busy }),
    dismiss: () => setState(dismissInvite(audience)),
    done: () => setState(markInstalled(audience)),
  };
}

function CloseGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>;
}

/**
 * @param {{ language: string, audience: string, invite: ReturnType<typeof useInstallInvite>,
 *   iconSrc: string, onOpenGuide: Function, allowPrompt?: boolean }} props
 */
export function InstallInviteCard({ language, audience, invite, iconSrc, onOpenGuide, allowPrompt = true }) {
  const t = (key) => installText(language, key);
  if (!invite.visible) return null;
  const oneTap = allowPrompt && invite.install.canPrompt;
  async function installNow() {
    const outcome = await invite.install.prompt();
    if (outcome === "accepted") invite.done();
    else if (outcome === "unavailable") onOpenGuide();
  }
  return (
    <section className="ixg-invite" aria-labelledby={`ixg-invite-${audience}`} data-testid="install-invite">
      <img className="ixg-invite__icon" src={iconSrc} alt="" />
      <div className="ixg-invite__body">
        <strong id={`ixg-invite-${audience}`}>{t(`title.${audience}`)}</strong>
        <p>{t(`invite.body.${audience}`)}</p>
        <div className="ixg-invite__actions">
          {oneTap && <button type="button" className="ixg-btn ixg-btn--primary ixg-btn--small" onClick={installNow}>{t("invite.install")}</button>}
          <button type="button" className={`ixg-btn ${oneTap ? "ixg-btn--secondary" : "ixg-btn--primary"} ixg-btn--small`} onClick={onOpenGuide}>{t("invite.how")}</button>
          <button type="button" className="ixg-btn ixg-btn--quiet ixg-btn--small" onClick={invite.dismiss}>{t("invite.later")}</button>
        </div>
      </div>
      <button type="button" className="ixg-invite__close" aria-label={t("invite.later")} onClick={invite.dismiss}><CloseGlyph /></button>
    </section>
  );
}

/** Modal sheet around the guide: Escape closes, focus returns to what opened it. */
export function InstallSheet({ open, onClose, ...guideProps }) {
  const panel = useRef(null);
  useCloseOnBack(onClose, open);
  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    panel.current?.querySelector("h2, h3")?.focus();
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="ixg-sheet" data-testid="install-sheet">
      <div className="ixg-sheet__scrim" aria-hidden="true" onClick={onClose} />
      <div className="ixg-sheet__panel" role="dialog" aria-modal="true" aria-labelledby={`ixg-title-${guideProps.audience}`} ref={panel}>
        <button type="button" className="ixg-invite__close ixg-sheet__close" aria-label={installText(guideProps.language, "close")} onClick={onClose}><CloseGlyph /></button>
        <InstallGuide {...guideProps} onClose={onClose} />
      </div>
    </div>
  );
}
