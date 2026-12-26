import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "../../i18n/translations.js";
import { demoPhoneFrameName, demoPhoneMessages } from "./demoAccess.js";
import "./demoPhone.css";

const noticeLifetimeMs = 8000;

async function callable(name, data) {
  const [{ httpsCallable }, { functions }] = await Promise.all([
    import("firebase/functions"), import("../../services/firebase/functionsClient.js")]);
  return (await httpsCallable(functions, name)(data)).data;
}

const defaultService = {
  startCleanerSession: () => callable("startDemoCleanerSession", {}),
  issueOwnerLink: async (clientId) => (await callable("clientPortalAccess", { clientId, action: "issue" })).access?.token || null,
};

/**
 * Demo company only: a phone drawn beside the manager screen, with the real
 * cleaner app signed in as the demo cleaner, or the property owner's portal.
 * On a narrow screen it becomes a button that opens the phone full screen.
 * A real push cannot reach a drawn phone, so new offers and services appear
 * as notifications labelled as simulated.
 */
export function DemoPhoneDock({ service = defaultService }) {
  const { translate } = useTranslation();
  const [view, setView] = useState("cleaner");
  const [open, setOpen] = useState(false);
  const [owner, setOwner] = useState({ state: "idle", url: null });
  const [notices, setNotices] = useState([]);
  const cleanerFrame = useRef(null);
  const ownerClientId = useRef(null);
  const launcher = useRef(null);

  useEffect(() => {
    document.body.classList.add("has-demo-phone");
    return () => document.body.classList.remove("has-demo-phone");
  }, []);

  useEffect(() => {
    function listen(event) {
      const phone = cleanerFrame.current?.contentWindow;
      if (!phone || event.source !== phone || event.origin !== window.location.origin) return;
      const type = event.data?.type;
      if (type === demoPhoneMessages.needSession) {
        service.startCleanerSession()
          .then((result) => {
            ownerClientId.current = result?.ownerClientId || null;
            phone.postMessage({ type: demoPhoneMessages.session, token: result.token }, window.location.origin);
          })
          .catch(() => phone.postMessage({ type: demoPhoneMessages.sessionFailed }, window.location.origin));
      } else if (type === demoPhoneMessages.notice && event.data.notice?.key) {
        const notice = { ...event.data.notice, id: `${event.data.notice.key}:${Date.now()}` };
        setNotices((current) => [notice, ...current].slice(0, 3));
        setTimeout(() => setNotices((current) => current.filter((item) => item.id !== notice.id)), noticeLifetimeMs);
      }
    }
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [service]);

  useEffect(() => {
    if (!open) return undefined;
    const escape = (event) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      launcher.current?.focus();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [open]);

  const showOwner = useCallback(async () => {
    setView("owner");
    if (owner.state === "ready" || owner.state === "loading") return;
    setOwner({ state: "loading", url: null });
    try {
      let clientId = ownerClientId.current;
      if (!clientId) clientId = (await service.startCleanerSession())?.ownerClientId || null;
      const token = clientId ? await service.issueOwnerLink(clientId) : null;
      if (!token) throw new Error("No owner link.");
      setOwner({ state: "ready", url: `/portal?${new URLSearchParams({ t: token })}` });
    } catch {
      setOwner({ state: "error", url: null });
    }
  }, [owner.state, service]);

  function close() {
    setOpen(false);
    launcher.current?.focus();
  }

  return (
    <section className={`demo-phone${open ? " is-open" : ""}`} aria-label={translate("demo.phone.title")}>
      <button ref={launcher} className="button button--primary demo-phone__launcher" type="button" onClick={() => setOpen(true)}>
        {translate("demo.phone.open")}
      </button>
      <div className="demo-phone__panel">
        <div className="demo-phone__bar">
          <div className="demo-phone__views" role="group" aria-label={translate("demo.phone.views")}>
            <button type="button" aria-pressed={view === "cleaner"} onClick={() => setView("cleaner")}>{translate("demo.phone.cleaner")}</button>
            <button type="button" aria-pressed={view === "owner"} onClick={showOwner}>{translate("demo.phone.owner")}</button>
          </div>
          <button className="demo-phone__close" type="button" onClick={close}>{translate("demo.phone.close")}</button>
        </div>
        <div className="demo-phone__device">
          <span className="demo-phone__speaker" aria-hidden="true" />
          {notices.length > 0 && (
            <ol className="demo-phone__notices" aria-live="polite">
              {notices.map((notice) => (
                <li key={notice.id} className="demo-phone__notice">
                  <button type="button" onClick={() => setNotices((current) => current.filter((item) => item.id !== notice.id))}>
                    <span className="demo-phone__notice-label">CleanFlow · {translate("demo.phone.simulated")}</span>
                    <span className="demo-phone__notice-text">
                      {translate(notice.kind === "OFFER" ? "demo.phone.offer" : "demo.phone.assigned", { property: notice.propertyName || "—" })}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          <iframe ref={cleanerFrame} name={demoPhoneFrameName} className="demo-phone__screen" src="/agenda"
            title={translate("demo.phone.title")} hidden={view !== "cleaner"} />
          {view === "owner" && owner.state === "error" && <p className="demo-phone__message" role="alert">{translate("demo.phone.ownerError")}</p>}
          {owner.url && <iframe className="demo-phone__screen" src={owner.url} title={translate("demo.phone.owner")} hidden={view !== "owner"} />}
        </div>
        <p className="demo-phone__hint">{translate("demo.phone.hint")}</p>
      </div>
    </section>
  );
}
