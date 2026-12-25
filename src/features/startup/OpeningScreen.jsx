import mark from "./openingMark.svg?inline";

/** What the person sees from the icon to the app. The page draws the same screen before React
 * (index.html, startupShell.css), so the steps in between never look like different pages. */
export function OpeningScreen({ message, isWaiting = false, children }) {
  return (
    <main className="cf-opening">
      <img className="cf-opening__mark" src={mark} width="88" height="88" alt="" draggable="false" />
      <div className="cf-opening__note">
        <p className={isWaiting ? "cf-opening__wait" : undefined} role={isWaiting ? "status" : "alert"}>{message}</p>
        {children}
      </div>
    </main>
  );
}
