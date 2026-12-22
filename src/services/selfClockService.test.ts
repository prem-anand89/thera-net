// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));

import { selfClockService } from './selfClockService';
import { DeskError } from './deskService';

let online = true;
beforeEach(() => {
  rpc.mockReset();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});
afterEach(() => vi.restoreAllMocks());

describe('selfClockService', () => {
  it('maps the status', async () => {
    rpc.mockResolvedValue({
      data: {
        eligible: true,
        desk_pin_only: true,
        open: { session_id: 's1', source: 'self', started_at: 'a', scheduled_end_at: 'b', snoozed_until: null, off_day: true },
        last_today: { started_at: 'x', ended_at: 'y', end_kind: 'manual' },
      },
      error: null,
    });
    const s = await selfClockService.status('c1');
    expect(rpc).toHaveBeenCalledWith('self_attendance', { p_clinic: 'c1' });
    expect(s).toEqual({
      eligible: true,
      deskPinOnly: true,
      open: { sessionId: 's1', source: 'self', startedAt: 'a', scheduledEndAt: 'b', snoozedUntil: null, offDay: true },
      lastToday: { startedAt: 'x', endedAt: 'y', endKind: 'manual' },
    });
  });

  it('treats an empty status as not eligible', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await selfClockService.status('c1')).toEqual({ eligible: false, deskPinOnly: false, open: null, lastToday: null });
  });

  it('clocks in with the shift', async () => {
    rpc.mockResolvedValue({ data: { session_id: 's1' }, error: null });
    expect(await selfClockService.clockIn('c1', { start: 'a', end: 'b' })).toBe('s1');
    expect(rpc).toHaveBeenCalledWith('self_clock_in', { p_clinic: 'c1', p_scheduled_start: 'a', p_scheduled_end: 'b' });
  });

  it('turns an {error} into a DeskError', async () => {
    rpc.mockResolvedValue({ data: { error: 'Already clocked in.' }, error: null });
    await expect(selfClockService.clockIn('c1', { start: null, end: null })).rejects.toBeInstanceOf(DeskError);
    await expect(selfClockService.clockOut('c1', 'now')).rejects.toThrow('Already clocked in.');
  });

  it('clocks out, snoozes and sets desk PIN only', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await selfClockService.clockOut('c1', 'scheduled_end');
    expect(rpc).toHaveBeenLastCalledWith('self_clock_out', { p_clinic: 'c1', p_at: 'scheduled_end' });
    await selfClockService.stillHere('c1');
    expect(rpc).toHaveBeenLastCalledWith('self_still_here', { p_clinic: 'c1' });
    await selfClockService.setDeskPinOnly('c1', { staffId: 'st1' }, true);
    expect(rpc).toHaveBeenLastCalledWith('set_desk_pin_only', { p_clinic: 'c1', p_therapist: null, p_staff: 'st1', p_on: true });
  });

  it('refuses offline without calling the server', async () => {
    online = false;
    await expect(selfClockService.clockIn('c1', { start: null, end: null })).rejects.toThrow('Clocking in needs a connection.');
    await expect(selfClockService.clockOut('c1', 'now')).rejects.toBeInstanceOf(DeskError);
    await expect(selfClockService.stillHere('c1')).rejects.toBeInstanceOf(DeskError);
    expect(rpc).not.toHaveBeenCalled();
  });
});
