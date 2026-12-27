// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freshenPlanNumbers, planNumbers, setPlanNumbers } from '@/domain/planNumbers';
import { startingPlanNumbers } from '@/test/planNumbers';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));
import { startPlanNumbers } from './planNumbersService';

const at = (monthlyPaise: number) => {
  const n = startingPlanNumbers();
  return { ...n, plans: { ...n.plans, solo: { ...n.plans.solo, monthlyPaise } } };
};
const solo = () => planNumbers()?.plans.solo.monthlyPaise;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  setPlanNumbers(null);
});
afterEach(() => {
  vi.useRealTimers();
  setPlanNumbers(startingPlanNumbers());
});

it('shows the kept list at once, then the new one; asks again when a screen needs it, not more than every 5 minutes', async () => {
  localStorage.setItem('theranet:plan-numbers', JSON.stringify(at(39900)));
  rpc.mockResolvedValue({ data: at(42900), error: null });
  startPlanNumbers();
  expect(solo()).toBe(39900);
  await vi.advanceTimersByTimeAsync(0);
  expect(solo()).toBe(42900);

  rpc.mockResolvedValue({ data: at(49900), error: null });
  freshenPlanNumbers();
  expect(rpc).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(6 * 60 * 1000);
  freshenPlanNumbers();
  await vi.advanceTimersByTimeAsync(0);
  expect(solo()).toBe(49900);
  expect(JSON.parse(localStorage.getItem('theranet:plan-numbers')!).plans.solo.monthlyPaise).toBe(49900);

  // Half an answer, or none, never replaces a good list.
  for (const bad of [{ data: { plans: {} }, error: null }, { data: null, error: { message: 'offline' } }]) {
    rpc.mockResolvedValue(bad);
    await vi.advanceTimersByTimeAsync(6 * 60 * 1000);
    freshenPlanNumbers();
    await vi.advanceTimersByTimeAsync(0);
    expect(solo()).toBe(49900);
  }
});
