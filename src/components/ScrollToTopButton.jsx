import { useEffect, useState } from "react";
import { useTranslation } from "../i18n/translations.js";

/**
 * revealOnScrollUp: show the button only while the person scrolls back up (the
 * moment they want the top) and hide it while they read or scroll down, so it
 * never sits on top of the content they are working on.
 */
export function ScrollToTopButton({ threshold = 400, revealOnScrollUp = false }) {
  const { translate } = useTranslation();
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    let lastY = window.scrollY;
    function updateVisibility() {
      const y = window.scrollY;
      if (!revealOnScrollUp || y <= threshold) {
        setIsVisible(y > threshold);
        lastY = y;
        return;
      }
      const delta = y - lastY;
      if (Math.abs(delta) < 8) return;
      setIsVisible(delta < 0);
      lastY = y;
    }
    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateVisibility);
  }, [threshold, revealOnScrollUp]);

  if (!isVisible) return null;

  function scrollToTop() {
    const prefersReducedMotion = typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
  }

  return (
    <button
      className="scroll-to-top-button"
      type="button"
      aria-label={translate("jobs.scrollToTop")}
      title={translate("jobs.scrollToTop")}
      onClick={scrollToTop}
    >
      ↑
    </button>
  );
}
