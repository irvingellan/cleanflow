import { useEffect, useRef } from "react";

/**
 * The title of one day in a list. It stays at the top while that day's rows scroll under it,
 * and only then paints its own ground (`data-stuck`): the page behind it is a gradient.
 * A list that scrolls by itself marks its scroller with `data-scroll-pane`. In a short block
 * (`isHeld={false}`) it is a plain title that scrolls away with its rows.
 */
export function DayHeading({ id, title, detail, note, count, level: Heading = "h3", isHeld = true }) {
  const headingRef = useRef(null);

  useEffect(() => {
    const heading = headingRef.current;
    if (!isHeld || !heading || typeof IntersectionObserver !== "function") return undefined;

    // One pixel of the title leaves this area only while it is being held at the top.
    const edge = (Number.parseFloat(getComputedStyle(heading).top) || 0) + 1;
    const observer = new IntersectionObserver(([entry]) => {
      const areaTop = entry.rootBounds?.top ?? edge;
      heading.toggleAttribute("data-stuck", entry.intersectionRatio < 1 && entry.boundingClientRect.top <= areaTop);
    }, { root: heading.closest("[data-scroll-pane]"), rootMargin: `-${edge}px 0px 0px 0px`, threshold: [0, 1] });

    observer.observe(heading);
    return () => observer.disconnect();
  }, [isHeld]);

  return (
    <Heading ref={headingRef} className={`cf-day-heading${isHeld ? "" : " cf-day-heading--still"}`}>
      <span id={id} className="cf-day-heading__day">
        <strong>{title}</strong>
        {detail && <> <span>{detail}</span></>}
      </span>
      {note && <> <span className="cf-day-heading__note">{note}</span></>}
      {count && <> <span className="cf-day-heading__count" data-numeric>{count}</span></>}
    </Heading>
  );
}
