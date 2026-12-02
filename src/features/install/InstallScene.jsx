// Animated miniature of the screen the person is looking at, with a finger (phone)
// or a cursor (computer) that moves to the control to tap. Decorative only: the
// step text next to it says the same thing for screen readers.
import { installText } from "./installCopy.js";

function Glyph({ name }) {
  const paths = {
    share: <><path d="M12 3v12M8 7l4-4 4 4" /><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" /></>,
    plusSquare: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8v8M8 12h8" /></>,
    dots: <><circle cx="5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="19" cy="12" r="1.6" fill="currentColor" /></>,
    vdots: <><circle cx="12" cy="5" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="19" r="1.6" fill="currentColor" /></>,
    burger: <path d="M4 7h16M4 12h16M4 17h16" />,
    install: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M12 8v6M9 11l3 3 3-3M8 21h8" /></>,
    back: <path d="M15 5l-7 7 7 7" />,
    fwd: <path d="M9 5l7 7-7 7" />,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>,
    star: <path d="M12 4l2.4 5 5.6.6-4.2 3.8 1.2 5.6L12 16.3 7 19l1.2-5.6L4 9.6 9.6 9z" />,
    home: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />,
    tab: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 9h16" /></>,
    globe: <><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16" /></>,
  };
  return <svg className="isc-glyph" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

/** The tap marker sits inside the control it points at, so it needs no coordinates. */
function Tap({ kind, phase = "solo" }) {
  return (
    <span className={`isc-tap isc-tap--${phase}`} aria-hidden="true">
      <span className="isc-ripple" />
      {kind === "cursor"
        ? <svg className="isc-cursor" viewBox="0 0 24 24"><path d="M5 3l14 8-6 1.6L10.4 19z" /></svg>
        : <span className="isc-finger" />}
    </span>
  );
}

function Hot({ children, kind, phase, className = "" }) {
  return <span className={`isc-hot isc-hot--${phase || "solo"} ${className}`}>{children}<Tap kind={kind} phase={phase} /></span>;
}

function MiniPage({ iconSrc, appName }) {
  return (
    <div className="isc-page">
      <div className="isc-page__head"><img src={iconSrc} alt="" /><b>{appName}</b></div>
      <div className="isc-page__card" /><div className="isc-page__card is-short" /><div className="isc-page__card" />
    </div>
  );
}

function AppIcon({ iconSrc, className = "" }) {
  return <img className={`isc-appicon ${className}`} src={iconSrc} alt="" />;
}

function PhoneScene({ scene, label, iconSrc, appName }) {
  const finger = "finger";
  const page = <MiniPage iconSrc={iconSrc} appName={appName} />;
  const safariBar = (hot) => (
    <div className="isc-safari-bar">
      <span className="isc-url">clean-flow…</span>
      <span className="isc-bar-row"><Glyph name="back" /><Glyph name="fwd" />
        {hot ? <Hot kind={finger} phase="first"><Glyph name="dots" /></Hot> : <Glyph name="dots" />}
      </span>
    </div>
  );
  switch (scene) {
    case "ios-more":
      return (
        <>
          {page}
          <div className="isc-popover isc-reveal isc-popover--bottom">
            <span><Glyph name="copy" />{label("label.copy")}</span>
            <Hot kind={finger} phase="second"><Glyph name="share" />{label("label.share")}</Hot>
            <span><Glyph name="star" />{label("label.bookmark")}</span>
          </div>
          {safariBar(true)}
        </>
      );
    case "ios-share":
      return (
        <>
          {page}
          <div className="isc-sheet isc-slide">
            <div className="isc-sheet__apps"><span /><span /><span /><span /></div>
            <span><Glyph name="copy" />{label("label.copy")}</span>
            <span><Glyph name="star" />{label("label.bookmark")}</span>
            <Hot kind={finger}><Glyph name="plusSquare" />{label("label.addHome")}</Hot>
          </div>
        </>
      );
    case "ios-confirm":
      return (
        <div className="isc-sheet isc-sheet--full">
          <div className="isc-sheet__top"><span>{label("label.cancel")}</span><b>{label("label.addHome")}</b><Hot kind={finger}><b className="isc-link">{label("label.add")}</b></Hot></div>
          <div className="isc-confirm"><AppIcon iconSrc={iconSrc} /><div><b>{appName}</b><small>clean-flow…</small></div></div>
          <div className="isc-toggle-row"><span>{label("label.openWebApp")}</span><span className="isc-toggle is-on" /></div>
        </div>
      );
    case "phone-home":
      return (
        <div className="isc-home">
          {Array.from({ length: 11 }, (_, index) => <span key={index} className="isc-home__app" />)}
          <Hot kind={finger} className="isc-home__new"><AppIcon iconSrc={iconSrc} className="isc-pop" /></Hot>
          <small className="isc-home__label">{appName}</small>
        </div>
      );
    case "android-menu":
    case "android-sheet":
      return (
        <>
          <div className="isc-chrome-bar">
            <Glyph name="home" /><span className="isc-url">clean-flow…</span>
            {scene === "android-menu" ? <Hot kind={finger}><Glyph name="vdots" /></Hot> : <Glyph name="vdots" />}
          </div>
          {page}
          {scene === "android-sheet" && (
            <div className="isc-popover isc-popover--top isc-slide-down">
              <span><Glyph name="tab" />{label("label.newTab")}</span>
              <span><Glyph name="star" />{label("label.history")}</span>
              <Hot kind={finger}><Glyph name="install" />{label("label.addHomeAndroid")}</Hot>
            </div>
          )}
        </>
      );
    case "samsung-menu":
    case "samsung-sheet":
      return (
        <>
          {page}
          {scene === "samsung-sheet" && (
            <div className="isc-sheet isc-slide">
              <Hot kind={finger} phase="first"><Glyph name="plusSquare" />{label("label.addPageTo")}</Hot>
              <span className="isc-reveal isc-indent"><Hot kind={finger} phase="second"><Glyph name="home" />{label("label.homeScreen")}</Hot></span>
            </div>
          )}
          <div className="isc-samsung-bar"><Glyph name="back" /><Glyph name="fwd" /><Glyph name="home" />
            {scene === "samsung-menu" ? <Hot kind={finger}><Glyph name="burger" /></Hot> : <Glyph name="burger" />}
          </div>
        </>
      );
    case "android-confirm":
      return (
        <>
          {page}
          <div className="isc-dialog isc-pop">
            <b>{label("label.installApp")}</b>
            <div className="isc-confirm"><AppIcon iconSrc={iconSrc} /><div><b>{appName}</b><small>clean-flow…</small></div></div>
            <div className="isc-dialog__actions"><span>{label("label.cancel")}</span><Hot kind={finger}><b className="isc-link">{label("label.install")}</b></Hot></div>
          </div>
        </>
      );
    case "inapp-menu":
    case "inapp-open":
      return (
        <>
          <div className="isc-chrome-bar isc-chrome-bar--inapp">
            <span className="isc-x">×</span><span className="isc-url">clean-flow…</span>
            {scene === "inapp-menu" ? <Hot kind={finger}><Glyph name="dots" /></Hot> : <Glyph name="dots" />}
          </div>
          {page}
          {scene === "inapp-open" && (
            <div className="isc-sheet isc-slide">
              <span><Glyph name="copy" />{label("label.copy")}</span>
              <Hot kind={finger}><Glyph name="globe" />{label("label.openBrowser")}</Hot>
            </div>
          )}
        </>
      );
    default:
      return page;
  }
}

function ComputerScene({ scene, label, iconSrc, appName }) {
  const cursor = "cursor";
  const page = <MiniPage iconSrc={iconSrc} appName={appName} />;
  const browserWindow = (toolbar, body) => (
    <div className="isc-window">
      <div className="isc-window__chrome"><i /><i /><i />{toolbar}</div>
      <div className="isc-window__body">{body}</div>
    </div>
  );
  const addressBar = (hot) => (
    <span className="isc-address"><span className="isc-url">clean-flow-prototipo.web.app</span>
      {hot ? <Hot kind={cursor}><Glyph name="install" /></Hot> : <Glyph name="install" />}
    </span>
  );
  switch (scene) {
    case "mac-menu":
    case "mac-file":
      return (
        <>
          <div className="isc-macbar"><span className="isc-apple" /><b>Safari</b>
            {scene === "mac-menu" ? <Hot kind={cursor}><span>{label("label.file")}</span></Hot> : <span className="is-open">{label("label.file")}</span>}
            <span>{label("label.edit")}</span><span>{label("label.view")}</span>
          </div>
          {scene === "mac-file" && (
            <div className="isc-macmenu isc-slide-down">
              <span>{label("label.newWindow")}</span>
              <span>{label("label.newTab")}</span>
              <Hot kind={cursor}><span>{label("label.addDock")}</span></Hot>
            </div>
          )}
          {browserWindow(<span className="isc-address"><span className="isc-url">clean-flow-prototipo.web.app</span></span>, page)}
        </>
      );
    case "mac-confirm":
      return (
        <>
          {browserWindow(<span className="isc-address"><span className="isc-url">clean-flow-prototipo.web.app</span></span>, page)}
          <div className="isc-dialog isc-dialog--desk isc-pop">
            <b>{label("label.dockTitle")}</b>
            <div className="isc-confirm"><AppIcon iconSrc={iconSrc} /><div><b>{appName}</b><small>clean-flow-prototipo.web.app</small></div></div>
            <div className="isc-dialog__actions"><span>{label("label.cancel")}</span><Hot kind={cursor}><b className="isc-btn">{label("label.add")}</b></Hot></div>
          </div>
        </>
      );
    case "mac-dock":
    case "desk-window":
      return (
        <>
          {scene === "desk-window"
            ? <div className="isc-window isc-window--app"><div className="isc-window__chrome"><i /><i /><i /><b className="isc-window__title">{appName}</b></div><div className="isc-window__body">{page}</div></div>
            : browserWindow(<span className="isc-address"><span className="isc-url">clean-flow-prototipo.web.app</span></span>, page)}
          <div className="isc-dock">
            <span /><span /><span />
            <Hot kind={cursor}><AppIcon iconSrc={iconSrc} className="isc-pop" /></Hot>
            <span />
          </div>
        </>
      );
    case "desk-icon":
      return browserWindow(addressBar(true), page);
    case "desk-confirm":
      return (
        <>
          {browserWindow(addressBar(false), page)}
          <div className="isc-dialog isc-dialog--desk isc-dialog--anchored isc-pop">
            <b>{label("label.installApp")}</b>
            <div className="isc-confirm"><AppIcon iconSrc={iconSrc} /><div><b>{appName}</b><small>clean-flow-prototipo.web.app</small></div></div>
            <div className="isc-dialog__actions"><Hot kind={cursor}><b className="isc-btn">{label("label.install")}</b></Hot><span>{label("label.cancel")}</span></div>
          </div>
        </>
      );
    default:
      return browserWindow(addressBar(false), page);
  }
}

/** @param {{ scene: string, device: "ios"|"android"|"computer", language: string, iconSrc: string, appName: string }} props */
export function InstallScene({ scene, device, language, iconSrc, appName }) {
  const label = (key) => installText(language, key);
  const computer = device === "computer";
  return (
    <div className={`isc ${computer ? "isc--computer" : "isc--phone"} isc--${device}`} data-scene={scene} aria-hidden="true">
      <div className="isc-screen" key={scene}>
        {computer
          ? <ComputerScene scene={scene} label={label} iconSrc={iconSrc} appName={appName} />
          : <PhoneScene scene={scene} label={label} iconSrc={iconSrc} appName={appName} />}
      </div>
    </div>
  );
}
