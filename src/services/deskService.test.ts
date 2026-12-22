import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));

import { deskService, DeskError } from './deskService';

beforeEach(() => {
  rpc.mockReset();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});
afterEach(() => vi.restoreAllMocks());

describe('deskService', () => {
  it('signIn returns the session id and passes exactly one person', async () => {
    rpc.mockResolvedValue({ data: { session_id: 's1' }, error: null });
    const id = await deskService.signIn('c1', { staffId: 'st1' }, '1234', { start: 'a', end: 'b' });
    expect(id).toBe('s1');
    expect(rpc).toHaveBeenCalledWith('desk_sign_in', {
      p_clinic: 'c1',
      p_therapist: null,
      p_staff: 'st1',
      p_pin: '1234',
      p_scheduled_start: 'a',
      p_scheduled_end: 'b',
    });
  });

  it('turns a returned {error} into a DeskError (wrong PIN is returned, not raised)', async () => {
    rpc.mockResolvedValue({ data: { error: 'That PIN is not right.' }, error: null });
    await expect(deskService.signIn('c1', { therapistId: 't1' }, '0000', { start: null, end: null })).rejects.toMatchObject({
      name: 'DeskError',
      message: 'That PIN is not right.',
    });
    await expect(deskService.setPin('c1', { staffId: 's' }, '1', '2')).rejects.toBeInstanceOf(DeskError);
  });

  it('throws a connection error before calling when offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    await expect(deskService.signIn('c1', { staffId: 's' }, '1', { start: null, end: null })).rejects.toThrow('Clocking in needs a connection.');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects with the server message on an rpc error', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Not authorized.' } });
    await expect(deskService.people('c1')).rejects.toThrow('Not authorized.');
  });

  it('current maps the single row and returns null when none', async () => {
    rpc.mockResolvedValueOnce({
      data: [{ session_id: 's', staff_id: 'st', name: 'Ravi', started_at: 'x', scheduled_end_at: null, snoozed_until: null }],
      error: null,
    });
    expect(await deskService.current('c1')).toEqual({ sessionId: 's', staffId: 'st', name: 'Ravi', startedAt: 'x', scheduledEndAt: null, snoozedUntil: null });
    rpc.mockResolvedValueOnce({ data: [], error: null });
    expect(await deskService.current('c1')).toBeNull();
  });

  it('clockOut passes the pin and startPin returns the code', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true }, error: null });
    await deskService.clockOut('s1', 'now', '1234');
    expect(rpc).toHaveBeenCalledWith('desk_clock_out', { p_session: 's1', p_at: 'now', p_pin: '1234' });
    rpc.mockResolvedValueOnce({ data: '123456', error: null });
    expect(await deskService.startPin('c1', { staffId: 's' })).toBe('123456');
  });
});
