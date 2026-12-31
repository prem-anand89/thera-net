/**
 * Keeps the app's top bar inside the screen. How wide the bar is depends on the person (menu items, places, clinics,
 * the clock pill, a sync message), so no fixed breakpoint fits everyone. When the right-hand group no longer fits, the
 * bar steps down one level at a time and stops at the first that does, by setting `data-tight1`…`data-tight3` on the
 * row (`group/hdr`), which the children read with `group-data-[tight1]/hdr:`:
 *  1. the menu items' names go small, under their icons
 *  2. the app name and the clinic name
 *  3. the menu items' names, the clock pill's words, and tighter spacing
 * Every icon keeps its accessible name at every level.
 */
const LEVELS = ['data-tight1', 'data-tight2', 'data-tight3'] as const;

export function fitHeaderRow(row: HTMLElement): void {
  const right = row.lastElementChild;
  if (!right) return;
  LEVELS.forEach((l) => row.removeAttribute(l));
  for (const level of LEVELS) {
    if (right.scrollWidth <= right.clientWidth) return;
    row.setAttribute(level, '');
  }
}

let stop: (() => void) | null = null;

/** Ref callback for the top bar's row. */
export function trackHeaderFit(row: HTMLElement | null): void {
  stop?.();
  stop = null;
  if (!row || typeof ResizeObserver === 'undefined') return;
  const fit = () => fitHeaderRow(row);
  // The row for a turned or resized screen; its groups' contents for a clock-in, a new badge or another place.
  const ro = new ResizeObserver(fit);
  ro.observe(row);
  for (const group of Array.from(row.children)) {
    ro.observe(group);
    for (const item of Array.from(group.children)) ro.observe(item);
  }
  // Menu items and pills appear once the person's role has loaded.
  const mo = new MutationObserver(fit);
  mo.observe(row, { childList: true, subtree: true, characterData: true });
  fit();
  stop = () => {
    ro.disconnect();
    mo.disconnect();
  };
}
