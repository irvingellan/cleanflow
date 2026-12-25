/**
 * The screens that Back still has to pass, from the app's first screen to the
 * open one. ScreenStage keeps it; the browser's history gets one entry for each.
 *
 * A screen is `{ screen, record, level, home }`: `level` 0 is a menu screen, 2 a
 * form, and `home` names the first screen, where menu screens go back to.
 */
const formLevel = 2;
const unknown = "";

/** One screen can show many records: moving to another record is a new place too. */
export const placeOf = ({ screen, record }) => `${screen}/${record || ""}`;

export function firstTrail(open) {
  if (open.screen === open.home) return [placeOf(open)];
  // Opened by its own address: the screens in between were never shown.
  return open.level ? [unknown, unknown, placeOf(open)] : [unknown, placeOf(open)];
}

export function nextTrail(trail, from, to, move) {
  const place = placeOf(to);
  if (to.screen === to.home) return [place];
  if (!to.level) return [trail[0], place];
  const visited = move === "back" ? trail.lastIndexOf(place) : -1;
  if (visited >= 0) return trail.slice(0, visited + 1);
  // A form is done when it opens its record. A record beside another takes its place.
  const isAdded = move === "forward" && from.level !== formLevel;
  return [...(isAdded ? trail : trail.slice(0, -1)), place];
}
