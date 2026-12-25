import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const invoke = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc, functions: { invoke } }) }));

import { planRequestService } from './planRequestService';

const clinic = { id: 'c1', name: 'Apex' };
const offer = { tier: 'solo', source: 'locked', feature: 'booking' } as const;

describe('planRequestService.send', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { onLine: true });
    rpc.mockReset().mockResolvedValue({ error: null });
    invoke.mockReset().mockResolvedValue({ error: null });
  });

  it('saves the request, then emails', async () => {
    await planRequestService.send(clinic, offer, 'Upgrade request');
    expect(rpc).toHaveBeenCalledWith('request_plan', { p_clinic: 'c1', p_tier: 'solo', p_source: 'locked', p_feature: 'booking' });
    expect(invoke).toHaveBeenCalledWith('brevo-mailer', { body: { type: 'feedback', category: 'support', message: 'Upgrade request', clinicId: 'c1' } });
  });

  it('saves how they want to pay, when the website said', async () => {
    await planRequestService.send(clinic, { tier: 'solo', source: 'signup', feature: null, billing: 'yearly' }, 'x');
    expect(rpc).toHaveBeenCalledWith('request_plan', { p_clinic: 'c1', p_tier: 'solo', p_source: 'signup', p_feature: null, p_billing: 'yearly' });
  });

  it('a failed email does not fail the request', async () => {
    invoke.mockRejectedValue(new Error('no email'));
    await expect(planRequestService.send(clinic, offer, 'x')).resolves.toBeUndefined();
  });

  it('a refused request is an error, and sends no email', async () => {
    rpc.mockResolvedValue({ error: { message: 'This clinic already has that plan.' } });
    await expect(planRequestService.send(clinic, offer, 'x')).rejects.toThrow('already has that plan');
    expect(invoke).not.toHaveBeenCalled();
  });
});
