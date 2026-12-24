/**
 * Where a photo is while a person enlarges and moves it. Numbers only.
 *
 * A view is { scale, x, y }: 1 shows the whole photo, and x and y move its centre away
 * from the centre of the stage. Points are measured from the centre of the stage too.
 */

export const largestScale = 5;
/** What two quick taps, a click or the zoom button show. */
export const tapScale = 2.5;
export const wholePhoto = { scale: 1, x: 0, y: 0 };

/** The size of the whole photo inside the stage. */
export function fitPhoto(photo, stage) {
  if (!photo?.width || !photo?.height) return { width: stage.width, height: stage.height };
  const scale = Math.min(stage.width / photo.width, stage.height / photo.height);
  return { width: photo.width * scale, height: photo.height * scale };
}

export function zoomAt(view, scale, point) {
  const growth = scale / view.scale;
  return {
    scale,
    x: point.x - (point.x - view.x) * growth,
    y: point.y - (point.y - view.y) * growth,
  };
}

const within = (value, limit) => Math.min(limit, Math.max(-limit, value));

/** How far the photo can move before the stage shows beside it. */
function reach(scale, fitted, stage) {
  return {
    x: Math.max(0, (fitted.width * scale - stage.width) / 2),
    y: Math.max(0, (fitted.height * scale - stage.height) / 2),
  };
}

/** The nearest view a photo can stay in once the fingers leave it. */
export function settleView(view, fitted, stage) {
  if (view.scale <= 1) return wholePhoto;
  const scale = Math.min(view.scale, largestScale);
  const limit = reach(scale, fitted, stage);
  return { scale, x: within(view.x, limit.x) + 0, y: within(view.y, limit.y) + 0 };
}

/** Beyond a limit the photo follows the finger a third of the way. */
export function softView(view, fitted, stage) {
  const limit = reach(view.scale, fitted, stage);
  const soften = (value, end) => within(value, end) + (value - within(value, end)) / 3;
  return { scale: view.scale, x: soften(view.x, limit.x), y: soften(view.y, limit.y) };
}

export function softScale(scale) {
  if (scale > largestScale) return largestScale * (scale / largestScale) ** 0.3;
  return scale < 1 ? scale ** 0.4 : scale;
}

/**
 * How to draw the photo of the stage exactly over its cut preview: the move and the scale,
 * and how much to cut from each side of the stage, in its own pixels.
 */
export function cropOver(preview, fitted, stage) {
  const scale = Math.max(preview.width / fitted.width, preview.height / fitted.height);
  return {
    scale,
    x: preview.left + preview.width / 2 - (stage.left + stage.width / 2),
    y: preview.top + preview.height / 2 - (stage.top + stage.height / 2),
    cut: { x: (stage.width - preview.width / scale) / 2, y: (stage.height - preview.height / scale) / 2 },
  };
}
