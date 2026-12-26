import { useCallback, useEffect, useRef, useState } from "react";
import { signInDemoPhone } from "../cleaner-hub/cleanerHubService.js";
import { newAgendaNotices, noticeKey, postDemoPhoneNotice } from "./demoPhoneBridge.js";

/**
 * Demo phone only: instead of the access-code screen, the phone asks the demo
 * manager page for a session for its demo cleaner. After a revoked access the
 * Hub keeps a sticky notice, so it reloads once signed in again.
 */
export function DemoPhoneConnect({ t, reloadAfter = false, connect = signInDemoPhone }) {
  const [state, setState] = useState("connecting");
  const run = useCallback(() => {
    setState("connecting");
    connect()
      .then(() => { if (reloadAfter) window.location.replace("/agenda"); })
      .catch(() => setState("failed"));
  }, [connect, reloadAfter]);
  useEffect(() => { run(); }, [run]);
  return (
    <div className="hb-screen hb-onb">
      <p className="hb-onb-body" role="status">{t(state === "failed" ? "hb.demo.failed" : "hb.demo.connecting")}</p>
      {state === "failed" && (
        <button type="button" className="cfv2-button cfv2-button-primary mw-btn mw-btn-block" onClick={run}>{t("hb.demo.retry")}</button>
      )}
    </div>
  );
}

/**
 * Demo phone only: a real phone would get a push for a new offer or service.
 * The first agenda is the baseline; only entries that appear after it are
 * announced, to the demo manager page, which draws the simulated notification.
 */
export function useDemoPhoneNotices({ enabled, active, entries, verifiedAt }) {
  const known = useRef(null);
  useEffect(() => {
    if (!enabled || !active) {
      known.current = null;
      return;
    }
    if (!verifiedAt) return;
    if (known.current) for (const notice of newAgendaNotices(known.current, entries)) postDemoPhoneNotice(notice);
    known.current = new Set((entries || []).map(noticeKey).filter(Boolean));
  }, [enabled, active, entries, verifiedAt]);
}
