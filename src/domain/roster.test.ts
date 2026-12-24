import { describe, expect, it } from 'vitest';
import { therapistAddBlocked, therapistLimitMessage, therapistsOverLimit, therapistsUsed } from './roster';

const person = (id: string, over: { active?: boolean; userId?: string | null } = {}) => ({ id, active: true, userId: null as string | null, ...over });
const team = (n: number) => Array.from({ length: n }, (_, i) => person(`t${i + 1}`, { userId: i % 2 ? null : `u${i}` }));

describe('therapist limit', () => {
  it('counts every active therapist, with or without a login', () => {
    expect(therapistsUsed([person('a', { userId: 'u1' }), person('b'), person('c', { active: false })])).toBe(2);
  });

  it('Practice with 5 active therapists cannot add or switch on a sixth', () => {
    expect(therapistAddBlocked(team(4), 5)).toBe(false);
    expect(therapistAddBlocked(team(5), 5)).toBe(true);
    expect(therapistAddBlocked([...team(5), person('off', { active: false })], 5, 'off')).toBe(true);
    expect(therapistAddBlocked([...team(4), person('off', { active: false })], 5, 'off')).toBe(false);
  });

  it('never blocks without a limit', () => {
    expect(therapistAddBlocked(team(50), null)).toBe(false);
    expect(therapistsOverLimit(team(50), null)).toBe(false);
  });

  it('flags a clinic that is over its limit, not one that is exactly full', () => {
    expect(therapistsOverLimit(team(2), 1)).toBe(true);
    expect(therapistsOverLimit(team(1), 1)).toBe(false);
  });

  it('words the refusal, naming the plan with more', () => {
    expect(therapistLimitMessage(1, 'solo')).toBe('Your plan includes 1 therapist. Practice includes 5 therapists. To add another, upgrade or stop treating patients for someone.');
    expect(therapistLimitMessage(10, 'clinic_plus')).toBe('Your plan includes 10 therapists. To add another, upgrade or stop treating patients for someone.');
  });
});
