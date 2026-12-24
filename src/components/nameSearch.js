/**
 * What every search by name shares. The phone neither corrects nor underlines a name, and Enter only
 * searches: it never submits the form around the field, and on a phone it puts the keyboard away so the
 * results behind it show.
 */
export const nameSearchProps = {
  type: "search",
  autoComplete: "off",
  autoCorrect: "off",
  autoCapitalize: "none",
  spellCheck: false,
  enterKeyHint: "search",
  onKeyDown(event) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (window.matchMedia?.("(hover: none)").matches) event.currentTarget.blur();
  },
};
