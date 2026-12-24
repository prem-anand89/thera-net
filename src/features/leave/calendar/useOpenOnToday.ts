import { useLayoutEffect, type RefObject } from 'react';

/**
 * A month table wider than its box opens with today in view instead of on the 1st. Mark today's header cell with
 * `data-today` and the fixed names cell with `data-names` (and a totals
 * cell held at the right with `data-totals`). `at` is where today lands in the room beside the names
 * (0 = left, 1 = right). It runs again when `when` changes or the box changes width (Approvals opening beside it, a
 * tablet turned round), never on a refresh, so it does not move what someone scrolled to.
 */
export function useOpenOnToday(box: RefObject<HTMLElement | null>, at: number, when: string) {
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const show = () => {
      const today = el.querySelector('[data-today]');
      if (!today) {
        el.scrollLeft = 0;
        return;
      }
      const names = el.querySelector('[data-names]')?.getBoundingClientRect().width ?? 0;
      // Totals held at the right take room too (they are not held on phones).
      const totals = el.querySelector('[data-totals]');
      const end = totals && getComputedStyle(totals).right === '0px' ? totals.getBoundingClientRect().width : 0;
      const cell = today.getBoundingClientRect();
      const left = cell.left - el.getBoundingClientRect().left + el.scrollLeft;
      el.scrollLeft = Math.max(0, left - names - (el.clientWidth - names - end - cell.width) * at);
    };
    show();
    if (typeof ResizeObserver === 'undefined') return;
    let width = el.clientWidth;
    const watch = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      show();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [box, at, when]);
}
