import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));

import { planRequestService } from './planRequestService';

const clinic = { id: 'c1', name: 'Apex' };
const offer = { tier: 'solo', source: 'locked', feature: 'booking' } as const;

describe('planRequestService.send', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { onLine: true });
    rpc.mockReset().mockResolvedValue({ data: 'r1', error: null });
  });

  it('saves the request; the database sends the email', async () => {
    expect(await planRequestService.send(clinic, offer)).toBe('r1');
    expect(rpc).toHaveBeenCalledWith('request_plan', { p_clinic: 'c1', p_tier: 'solo', p_source: 'locked', p_feature: 'booking' });
  });

  it('saves how they want to pay, when the website said', async () => {
    await planRequestService.send(clinic, { tier: 'solo', source: 'signup', feature: null, billing: 'yearly' });
    expect(rpc).toHaveBeenCalledWith('request_plan', { p_clinic: 'c1', p_tier: 'solo', p_source: 'signup', p_feature: null, p_billing: 'yearly' });
  });

  it('a refused request is an error', async () => {
    rpc.mockResolvedValue({ error: { message: 'This clinic already has that plan.' } });
    await expect(planRequestService.send(clinic, offer)).rejects.toThrow('already has that plan');
  });
});
