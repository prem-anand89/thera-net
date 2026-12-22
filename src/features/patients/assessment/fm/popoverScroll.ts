function parseCssLength(raw: string, rootPx: number, fallback: number): number {
  const s = raw.trim();
  if (!s) return fallback;
  if (s.endsWith('rem')) return parseFloat(s) * rootPx || fallback;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Decides what a portalled popover should do on a captured `scroll` event:
 * - `'ignore'` when the scroll came from inside the popover itself (e.g. PainfulMovementsCell's list).
 * - `'close'` when the anchor button has scrolled out of the visible band below the sticky header
 *   (or out of a scrolling container such as the session-note FM pop-up).
 * - `'place'` when the anchor is still visible and the popover should keep following it.
 */
export function popoverScrollAction(
  eventTarget: EventTarget | null,
  anchor: Element | null | undefined,
  popover: Element | null | undefined
): 'ignore' | 'close' | 'place' {
  if (popover && eventTarget instanceof Node && popover.contains(eventTarget)) {
    return 'ignore';
  }
  if (!anchor) return 'place';
  const r = anchor.getBoundingClientRect();

  // Nested scroll container wrapping the anchor (e.g. the session FM pop-up body or horizontal table scroll).
  if (
    eventTarget instanceof Element &&
    eventTarget !== document.documentElement &&
    eventTarget !== document.body &&
    eventTarget.contains(anchor)
  ) {
    const cr = eventTarget.getBoundingClientRect();
    if (cr.bottom > cr.top) {
      const top = Math.max(0, cr.top);
      const bottom = Math.min(window.innerHeight, cr.bottom);
      return r.bottom < top || r.top > bottom ? 'close' : 'place';
    }
  }

  const rootStyle = getComputedStyle(document.documentElement);
  const rootPx = parseFloat(rootStyle.fontSize) || 16;
  const rawApp = rootStyle.getPropertyValue('--app-header-h').trim();
  const rawBar = getComputedStyle(anchor).getPropertyValue('--assess-bar-h').trim();
  const pinnedTop =
    rawApp || rawBar
      ? parseCssLength(rawApp, rootPx, 56) + parseCssLength(rawBar, rootPx, 0)
      : 0;

  return r.bottom < pinnedTop || r.top > window.innerHeight ? 'close' : 'place';
}
