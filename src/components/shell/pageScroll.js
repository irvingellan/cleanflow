export function prefersReducedMotion() {
  return typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function scrollPageToTop() {
  if (window.scrollY === 0) return;
  window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

const personMoves = ["touchstart", "wheel", "pointerdown", "keydown"];
let release = null;

/** Lets the page move freely again. */
export function releasePage() {
  release?.();
}

/** One hold at a time. It ends when the person starts to move the page, or after `forMs`. */
function holdPage(onRelease, forMs) {
  const timer = setTimeout(releasePage, forMs);
  personMoves.forEach((name) => window.addEventListener(name, releasePage, { passive: true }));
  release = () => {
    release = null;
    clearTimeout(timer);
    personMoves.forEach((name) => window.removeEventListener(name, releasePage));
    onRelease();
  };
}

function putPageAt(top) {
  if (Math.abs(window.scrollY - top) > 1) window.scrollTo({ top, behavior: "auto" });
}

/**
 * Opens a screen at `top`. A list that is still loading is too short for that:
 * the page follows `content` until the place exists.
 */
export function goToPlace(top, content) {
  releasePage();
  putPageAt(top);
  if (window.scrollY >= top - 1 || typeof ResizeObserver !== "function") return;

  const observer = new ResizeObserver(() => {
    putPageAt(top);
    if (window.scrollY >= top - 1) releasePage();
  });
  holdPage(() => observer.disconnect(), 4000);
  observer.observe(content);
}

/**
 * After a step in its history, the browser scrolls to where the page was when
 * that entry was left. The app may show another screen there by now, and has
 * already put the page in its place: it stays there.
 */
export function keepPlace(leftAt) {
  const place = window.scrollY;
  if (release || Math.abs(place - leftAt) <= 1) return;
  const page = document.documentElement;
  const stay = () => putPageAt(place);
  window.addEventListener("scroll", stay);
  page.classList.toggle("is-held-at-top", place === 0); // shell.css
  holdPage(() => {
    window.removeEventListener("scroll", stay);
    page.classList.remove("is-held-at-top");
  }, 300);
}
