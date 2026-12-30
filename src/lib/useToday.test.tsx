// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useToday } from './useToday';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useToday', () => {
  it('moves to the new day on a page left open past midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 30, 23, 59, 0));
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe('2026-12-30');
    act(() => void vi.advanceTimersByTime(90_000));
    expect(result.current).toBe('2026-12-31');
  });

  it('catches up at once when a sleeping device wakes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 30, 18, 0, 0));
    const { result } = renderHook(() => useToday());
    vi.setSystemTime(new Date(2026, 11, 31, 8, 0, 0));
    act(() => void window.dispatchEvent(new Event('focus')));
    expect(result.current).toBe('2026-12-31');
  });
});
