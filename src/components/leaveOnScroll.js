/**
 * For every `<input type="number">`. Chrome steps a focused number field with the wheel, so scrolling
 * the page after typing $25.00 used to save $24.98. Letting go of the field first keeps what was typed.
 */
export function leaveOnScroll(event) {
  event.currentTarget.blur();
}
