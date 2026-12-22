import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, sb } = vi.hoisted(() => {
  const rpc = vi.fn();
  return { rpc, sb: { rpc } as Record<string, unknown> };
});
vi.mock('@/lib/supabase', () => ({ getSupabase: () => sb }));

import { leaveService } from './leaveService';

const input = { type: 'casual' as const, start: '2026-12-21', end: '2026-12-21', days: [{ date: '2026-12-21', part: 'full' as const }], reason: ' flu ' };

beforeEach(() => {
  rpc.mockReset();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});
afterEach(() => vi.restoreAllMocks());

describe('leaveService.requestFor', () => {
  it('calls desk_request_leave with the PIN and returns the id', async () => {
    rpc.mockResolvedValue({ data: { id: 'l1' }, error: null });
    const id = await leaveService.requestFor('c1', { staffId: 's1' }, '1234', input);
    expect(id).toBe('l1');
    expect(rpc).toHaveBeenCalledWith('desk_request_leave', {
      p_clinic: 'c1',
      p_therapist: null,
      p_staff: 's1',
      p_pin: '1234',
      p_type: 'casual',
      p_start: '2026-12-21',
      p_end: '2026-12-21',
      p_days: input.days,
      p_reason: 'flu',
    });
  });

  it('throws a DeskError with the returned message (wrong PIN is returned, not raised)', async () => {
    rpc.mockResolvedValue({ data: { error: 'Wrong PIN.' }, error: null });
    await expect(leaveService.requestFor('c1', { therapistId: 't1' }, '0000', input)).rejects.toMatchObject({ name: 'DeskError', message: 'Wrong PIN.' });
  });

  it('throws on an rpc error', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Not authorized.' } });
    await expect(leaveService.requestFor('c1', { staffId: 's1' }, '1234', input)).rejects.toThrow('Not authorized.');
  });
});

describe('leaveService.listRange', () => {
  it('reads approved and waiting requests touching the dates', async () => {
    const calls: Record<string, unknown[]> = {};
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'lte', 'gte']) chain[m] = (...a: unknown[]) => { calls[m] = a; return chain; };
    chain.limit = () => Promise.resolve({ data: [{ id: 'r1', day_list: [], days: '2' }], error: null });
    sb.from = () => chain;
    const rows = await leaveService.listRange('c1', '2026-12-01', '2026-12-31');
    expect(rows[0]).toMatchObject({ id: 'r1', days: 2 });
    expect(calls.in).toEqual(['status', ['approved', 'pending']]);
    expect(calls.lte).toEqual(['start_date', '2026-12-31']);
    expect(calls.gte).toEqual(['end_date', '2026-12-01']);
  });

  it("carries the person's name, even for someone no longer on the roster", async () => {
    const calls: Record<string, unknown[]> = {};
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'lte', 'gte']) chain[m] = (...a: unknown[]) => { calls[m] = a; return chain; };
    chain.limit = () =>
      Promise.resolve({
        data: [
          { id: 'r1', day_list: [], days: 1, therapist: { name: 'Reception' }, staff: null },
          { id: 'r2', day_list: [], days: 1, therapist: null, staff: { name: 'Ravi' } },
          { id: 'r3', day_list: [], days: 1, therapist: null, staff: null },
        ],
        error: null,
      });
    sb.from = () => chain;
    const rows = await leaveService.listRange('c1', '2026-12-01', '2026-12-31');
    expect(String(calls.select[0])).toContain('therapist:therapists!leave_requests_therapist_id_fkey(name)');
    expect(rows.map((r) => r.personName)).toEqual(['Reception', 'Ravi', null]);
    expect(rows[0]).not.toHaveProperty('therapist');
  });
});

describe('leaveService.recount', () => {
  it('calls leave_recount with the days and the time the row was read', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await leaveService.recount('l1', input.days, 'u1');
    expect(rpc).toHaveBeenCalledWith('leave_recount', { p_request: 'l1', p_days: input.days, p_expected_updated_at: 'u1' });
  });

  it('throws the server message', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "Days already taken can't change." } });
    await expect(leaveService.recount('l1', input.days)).rejects.toThrow("Days already taken can't change.");
  });
});
