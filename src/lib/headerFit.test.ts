// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fitHeaderRow } from './headerFit';

/** A row whose right-hand group needs `widths[level]` px in 100px of space. */
function row(widths: number[]) {
  const el = document.createElement('div');
  const right = el.appendChild(document.createElement('div'));
  const level = () => ['data-tight1', 'data-tight2', 'data-tight3'].filter((l) => el.hasAttribute(l)).length;
  Object.defineProperty(right, 'clientWidth', { get: () => 100 });
  Object.defineProperty(right, 'scrollWidth', { get: () => widths[level()] });
  return { el, level };
}

describe('fitHeaderRow', () => {
  it('drops nothing when it fits, and only as much as it must', () => {
    for (const [widths, want] of [[[100, 90, 80, 70], 0], [[150, 100, 80, 70], 1], [[150, 140, 90, 70], 2], [[150, 140, 130, 120], 3]] as const) {
      const r = row([...widths]);
      fitHeaderRow(r.el);
      expect(r.level()).toBe(want);
    }
  });
  it('brings the names back when there is room again', () => {
    const widths = [150, 90, 80, 70];
    const r = row(widths);
    fitHeaderRow(r.el);
    expect(r.level()).toBe(1);
    widths[0] = 80;
    fitHeaderRow(r.el);
    expect(r.level()).toBe(0);
  });
});
