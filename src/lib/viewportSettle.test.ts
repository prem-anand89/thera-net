// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isLeftShifted, settleViewport } from './viewportSettle';

const vv = { offsetTop: 0, scale: 1 };
const scrollTo = vi.fn((to: ScrollToOptions) => {
  Object.defineProperty(window, 'scrollY', { value: to.top, configurable: true });
  vv.offsetTop = 0;
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('visualViewport', vv);
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => (fn(), 0));
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  Object.defineProperty(window, 'scrollY', { value: 500, configurable: true });
  Object.assign(vv, { offsetTop: 0, scale: 1 });
  scrollTo.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('settleViewport', () => {
  it('lines the page up again and ends where the page was scrolled to', () => {
    vv.offsetTop = 134;
    settleViewport();
    vi.runAllTimers();
    expect(scrollTo.mock.calls.map(([to]) => to.top)).toEqual([499, 500]);
  });
  it('does nothing when the page is not shifted', () => {
    settleViewport();
    vi.runAllTimers();
    expect(scrollTo).not.toHaveBeenCalled();
  });
  it('catches a shift that shows only after the keyboard has slid away', () => {
    settleViewport();
    vi.advanceTimersByTime(200);
    vv.offsetTop = 134;
    vi.runAllTimers();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });
  it('leaves the page alone while someone types, and while it is zoomed in', () => {
    vv.offsetTop = 134;
    const input = document.body.appendChild(document.createElement('input'));
    input.focus();
    expect(isLeftShifted()).toBe(false);
    input.blur();
    expect(isLeftShifted()).toBe(true);
    vv.scale = 1.5;
    expect(isLeftShifted()).toBe(false);
  });
});
