import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon.jsx";
import { followPhoto } from "./photoGestures.js";
import { useCloseOnBack } from "./shell/screenNavigation.js";

function Photo({ src, placeholder, alt, offset, translate, holder }) {
  // Load state belongs to one photo address. Resetting it in an effect lost a cached photo whose
  // "load" fired before the effect ran, so the spinner stayed up forever.
  const [loadedSrc, setLoadedSrc] = useState(null);
  const [failedSrc, setFailedSrc] = useState(null);
  const loaded = Boolean(src) && loadedSrc === src;
  const failed = Boolean(src) && failedSrc === src;
  return (
    <div className="photo-lightbox__slide" style={{ "--photo-offset": offset }} aria-hidden={offset !== 0 || undefined}>
      <div className="photo-lightbox__photo" ref={holder}>
        {src && !failed && (
          <img key={src} className={loaded ? "photo-lightbox__image is-loaded" : "photo-lightbox__image"} src={src} alt={alt}
            decoding="async" draggable={false} onLoad={() => setLoadedSrc(src)} onError={() => setFailedSrc(src)} />
        )}
        {placeholder && !failed && <img className="photo-lightbox__placeholder" src={placeholder} alt="" aria-hidden="true" draggable={false} />}
      </div>
      {!loaded && !failed && <span className="photo-lightbox__spinner" role="status" aria-label={translate("photoViewer.loading")} />}
      {failed && <p className="photo-lightbox__error">{translate("photoViewer.unavailable")}</p>}
    </div>
  );
}

/**
 * Full-screen photo viewer shared by the manager checklist, the client report and the cleaner's
 * access photos. The photo comes from its preview and returns to it; see photoGestures.js for what
 * the fingers, the mouse and the trackpad do.
 *
 * `getSrc(index)` returns a ready URL or null while it is still loading;
 * `onNeed(index)` asks the owner to load that photo (current and neighbours);
 * `getOrigin(index)` returns the preview image of that photo on the page, if there is one.
 */
export function PhotoLightbox({
  count, index, getSrc, getPlaceholderSrc, getOrigin, onNeed, onIndexChange, onClose, translate, alt, renderActions,
}) {
  const viewerRef = useRef(null);
  const backdropRef = useRef(null);
  const stageRef = useRef(null);
  const trackRef = useRef(null);
  const photoRef = useRef(null);
  const gestures = useRef(null);
  const latest = useRef(null);
  const [isEnlarged, setIsEnlarged] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  // `position` goes on counting around the ends, so that each photo keeps its place on the track.
  const [place, setPlace] = useState({ index, position: 0 });
  if (place.index !== index) setPlace({ index, position: place.position + index - place.index });

  const move = useCallback((step) => {
    const next = (index + step + count) % count;
    setPlace(({ position }) => ({ index: next, position: position + step }));
    onIndexChange(next);
  }, [count, index, onIndexChange]);

  const leave = useCallback(() => {
    if (isLeaving) return;
    setIsLeaving(true);
    const preview = getOrigin?.(index);
    const { top, bottom } = preview?.getBoundingClientRect() || {};
    if (top < 0 || bottom > window.innerHeight) preview.scrollIntoView?.({ block: "center" });
    const flight = gestures.current.leave(preview, backdropRef.current);
    if (flight) flight.then(onClose, onClose);
    else onClose();
  }, [getOrigin, index, isLeaving, onClose]);

  useCloseOnBack(onClose);
  useLayoutEffect(() => { latest.current = { count, getOrigin, index, leave, move }; });

  useLayoutEffect(() => {
    gestures.current = followPhoto({
      stage: stageRef.current,
      track: trackRef.current,
      photo: () => photoRef.current,
      canStep: () => latest.current.count > 1,
      onStep: (step) => latest.current.move(step),
      onPull: (pulled) => { backdropRef.current.style.opacity = 1 - pulled * 0.8; },
      onClose: () => latest.current.leave(),
      onEnlarge: setIsEnlarged,
    });
    gestures.current.open(latest.current.getOrigin?.(latest.current.index));
    return () => gestures.current.stop();
  }, []);

  const shown = useRef({ position: place.position, photo: null });
  useLayoutEffect(() => {
    const { position, photo } = shown.current;
    shown.current = { position: place.position, photo: photoRef.current };
    if (position !== place.position) gestures.current.arrive(Math.sign(place.position - position), photo);
  }, [place.position]);

  useEffect(() => {
    onNeed?.(index);
    if (count > 1) {
      onNeed?.((index + 1) % count);
      onNeed?.((index - 1 + count) % count);
    }
  }, [count, index, onNeed]);

  useEffect(() => {
    // Safari does not focus a tapped button. Focusing it on the way back would draw a ring around it.
    const hadFocus = document.activeElement !== document.body;
    viewerRef.current.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      const { getOrigin: originOf, index: last } = latest.current;
      if (hadFocus) originOf?.(last)?.closest("button")?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") leave();
      else if (event.key === "ArrowRight" && count > 1) move(1);
      else if (event.key === "ArrowLeft" && count > 1) move(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count, leave, move]);

  const label = translate("photoViewer.counter", { index: index + 1, count });
  const offsets = count > 1 ? [-1, 0, 1] : [0];

  return (
    <div className={`photo-lightbox${isEnlarged ? " is-enlarged" : ""}${isLeaving ? " is-leaving" : ""}`}
      ref={viewerRef} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
      <div className="photo-lightbox__backdrop" ref={backdropRef} />
      <div className="photo-lightbox__stage" ref={stageRef}>
        <div className="photo-lightbox__track" ref={trackRef}>
          {offsets.map((offset) => {
            const photo = (index + offset + count) % count;
            return <Photo key={place.position + offset} src={getSrc(photo)} placeholder={getPlaceholderSrc?.(photo) || null}
              alt={offset === 0 ? alt : ""} offset={offset} translate={translate} holder={offset === 0 ? photoRef : undefined} />;
          })}
        </div>
        {count > 1 && (
          <>
            <button className="photo-lightbox__arrow is-previous" type="button" aria-label={translate("photoViewer.previous")} onClick={() => move(-1)}><Icon name="chevronL" size={24} /></button>
            <button className="photo-lightbox__arrow is-next" type="button" aria-label={translate("photoViewer.next")} onClick={() => move(1)}><Icon name="chevronR" size={24} /></button>
          </>
        )}
      </div>
      <div className="photo-lightbox__bar">
        <span className="photo-lightbox__counter">{label}</span>
        <button className="photo-lightbox__zoom" type="button" aria-label={translate(isEnlarged ? "photoViewer.showWhole" : "photoViewer.enlarge")}
          onClick={() => gestures.current.toggle()}><Icon name={isEnlarged ? "zoomOut" : "zoomIn"} size={20} /></button>
        <button className="photo-lightbox__close" type="button" onClick={leave}>{translate("photoViewer.close")}</button>
      </div>
      {renderActions && <div className="photo-lightbox__actions">{renderActions(index)}</div>}
    </div>
  );
}
