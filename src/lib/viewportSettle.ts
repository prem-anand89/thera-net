/**
 * iPad and iPhone can leave the page shifted up after the on-screen keyboard closes: everything fixed to the screen (the
 * header, a dialog and its grey backdrop) then sits too high, and the bottom of the page is not covered. The browser still
 * reports the shift as `visualViewport.offsetTop`; a one-pixel scroll and back makes it line up again. Where there is no
 * shift this does nothing.
 */

/** The keyboard takes a moment to slide away, so look again until it has. */
const LOOK_AFTER_MS = [0, 100, 350, 800];

const TYPING = 'input:not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]), textarea, select, [contenteditable="true"]';

/** The page is shifted, nobody is typing (the shift is right while the keyboard is up), and it isn't a pinch zoom. */
export function isLeftShifted(): boolean {
  const vv = window.visualViewport;
  if (!vv || vv.offsetTop < 1 || Math.abs(vv.scale - 1) > 0.01) return false;
  return !document.activeElement?.matches(TYPING);
}

function settleNow() {
  if (!isLeftShifted()) return;
  const { scrollX, scrollY } = window;
  window.scrollTo({ left: scrollX, top: scrollY > 0 ? scrollY - 1 : 1, behavior: 'instant' });
  requestAnimationFrame(() => window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' }));
}

let timers: number[] = [];

export function settleViewport() {
  if (typeof window === 'undefined' || !window.visualViewport) return;
  timers.forEach((t) => window.clearTimeout(t));
  timers = LOOK_AFTER_MS.map((ms) => window.setTimeout(settleNow, ms));
}

export function installViewportSettle() {
  if (typeof window === 'undefined' || !window.visualViewport) return;
  document.addEventListener('focusout', settleViewport);
  window.visualViewport.addEventListener('resize', settleViewport);
  window.addEventListener('orientationchange', settleViewport);
  window.addEventListener('pageshow', settleViewport);
}
