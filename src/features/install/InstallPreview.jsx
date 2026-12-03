// /install-preview: a data-free showcase of the install invite and guide, to review
// every device and audience without a phone. No account, no network.
import { useMemo, useState } from "react";
import { InstallGuide } from "./InstallGuide.jsx";
import { InstallInviteCard, InstallSheet } from "./InstallInvite.jsx";
import { guideFor, detectBrowser, detectPlatform } from "./installEnvironment.js";

const audiences = [
  ["cleaner", "Cleaner", "/agenda-icon-192.png", "Minha agenda"],
  ["manager", "Gestora", "/icon-192.png", "CleanFlow"],
  ["client", "Dono (portal)", "/apple-touch-icon.png", "CleanFlow"],
];
const languages = [["pt", "PT"], ["en", "EN"], ["es", "ES"]];

export function InstallPreview() {
  const [audience, setAudience] = useState("cleaner");
  const [language, setLanguage] = useState("pt");
  const [oneTap, setOneTap] = useState(false);
  const [inApp, setInApp] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [cardShown, setCardShown] = useState(true);
  const [, iconLabel, iconSrc, appName] = audiences.find(([id]) => id === audience);
  const detected = useMemo(() => guideFor(detectPlatform(), detectBrowser()), []);
  const target = inApp ? { ...detected, inApp: true } : detected;
  const install = useMemo(() => ({
    canPrompt: oneTap,
    // Simulation: a real browser would show its own install dialog here.
    prompt: () => new Promise((resolve) => { setTimeout(() => resolve("accepted"), 500); }),
  }), [oneTap]);
  const invite = { visible: cardShown, install, dismiss: () => setCardShown(false), done: () => setCardShown(false) };
  const guideProps = { language, audience, install, iconSrc, appName, initialTarget: target };

  return (
    <main className="ixg-preview">
      <header className="ixg-preview__bar">
        <h1>Convite para instalar · prévia</h1>
        <div className="ixg-preview__controls">
          <div className="ixg-seg ixg-seg--small" role="group" aria-label="Público">
            {audiences.map(([id, label]) => <button key={id} type="button" aria-pressed={audience === id} onClick={() => { setAudience(id); setCardShown(true); }}>{label}</button>)}
          </div>
          <div className="ixg-seg ixg-seg--small" role="group" aria-label="Idioma">
            {languages.map(([id, label]) => <button key={id} type="button" aria-pressed={language === id} onClick={() => setLanguage(id)}>{label}</button>)}
          </div>
          <label><input type="checkbox" checked={oneTap} onChange={(event) => setOneTap(event.target.checked)} /> Navegador oferece instalar em 1 toque</label>
          <label><input type="checkbox" checked={inApp} onChange={(event) => setInApp(event.target.checked)} /> Aberto dentro de outro app</label>
        </div>
      </header>
      <section className="ixg-preview__col" aria-label={`Cartão · ${iconLabel}`}>
        <h2 className="ixg-preview__label">Cartão que aparece sozinho (toda visita fora do app)</h2>
        {cardShown
          ? <InstallInviteCard language={language} audience={audience} invite={invite} iconSrc={iconSrc} allowPrompt={audience !== "client"} onOpenGuide={() => setSheet(true)} />
          : <button type="button" className="ixg-btn ixg-btn--secondary" onClick={() => setCardShown(true)}>Mostrar o cartão de novo</button>}
        <button type="button" className="ixg-btn ixg-btn--primary" onClick={() => setSheet(true)}>Abrir o guia por cima da tela</button>
      </section>
      <section className="ixg-preview__col ixg-preview__guide" aria-label="Guia">
        <h2 className="ixg-preview__label">Guia na própria tela</h2>
        <InstallGuide key={`${audience}-${inApp}`} {...guideProps} install={audience === "client" ? { ...install, canPrompt: false } : install} headingLevel={3} />
      </section>
      <InstallSheet key={`sheet-${audience}-${inApp}`} open={sheet} onClose={() => setSheet(false)} {...guideProps} install={audience === "client" ? { ...install, canPrompt: false } : install} />
    </main>
  );
}
