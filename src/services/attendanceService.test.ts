// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));

import { attendanceService } from './attendanceService';
import { DeskError } from './deskService';

let online = true;
beforeEach(() => {
  rpc.mockReset();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});
afterEach(() => vi.restoreAllMocks());

describe('attendanceService', () => {
  it('maps a day of sessions to camel case', async () => {
    rpc.mockResolvedValue({
      data: [
        {
          session_id: 's1', kind: 'staff', person_id: 'p1', name: 'Meena', source: 'desk_pin', at_desk: true,
          started_at: 'a', ended_at: null, end_kind: null, needs_check: true, off_day: false,
          scheduled_start_at: 'x', scheduled_end_at: null, clocked_by_name: 'Ann', ended_by_name: null, edited: true, pending_request: 'q1',
        },
      ],
      error: null,
    });
    const out = await attendanceService.day('c1', 'f', 't');
    expect(rpc).toHaveBeenCalledWith('attendance_day', { p_clinic: 'c1', p_from: 'f', p_to: 't' });
    expect(out[0]).toMatchObject({ sessionId: 's1', kind: 'staff', personId: 'p1', atDesk: true, endedAt: null, needsCheck: true, clockedByName: 'Ann', edited: true, pendingRequest: 'q1' });
  });

  it('reads tracking and sets it for one person', async () => {
    rpc.mockResolvedValueOnce({ data: [{ kind: 'therapist', person_id: 't1', tracked: false, explicit: false }, { kind: 'x', person_id: 'z' }], error: null });
    expect(await attendanceService.tracking('c1')).toEqual([{ kind: 'therapist', personId: 't1', tracked: false, explicit: false }]);
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await attendanceService.setTrack('c1', { staffId: 's1' }, true);
    expect(rpc).toHaveBeenLastCalledWith('set_track_attendance', { p_clinic: 'c1', p_therapist: null, p_staff: 's1', p_on: true });
  });

  it('fixes and adds sessions with the right arguments', async () => {
    rpc.mockResolvedValue({ data: 'new-id', error: null });
    await attendanceService.fixSession('s1', 'a', null, 'forgot');
    expect(rpc).toHaveBeenLastCalledWith('attendance_fix_session', { p_session: 's1', p_started_at: 'a', p_ended_at: null, p_reason: 'forgot' });
    expect(await attendanceService.addSession('c1', { therapistId: 't1' }, 'a', 'b', 'why')).toBe('new-id');
    expect(rpc).toHaveBeenLastCalledWith('attendance_add_session', {
      p_clinic: 'c1', p_therapist: 't1', p_staff: null, p_started_at: 'a', p_ended_at: 'b', p_reason: 'why', p_scheduled_start: null, p_scheduled_end: null,
    });
  });

  it('reads open requests and the edit log, and answers a request', async () => {
    rpc.mockResolvedValueOnce({
      data: [{ request_id: 'q1', session_id: 's1', kind: 'staff', person_id: 'p1', name: 'Meena', requested_at: 'r', started_at: 'a', ended_at: 'b', reason: 'late bus', current_started_at: 'c', current_ended_at: null }],
      error: null,
    });
    const reqs = await attendanceService.requestsOpen('c1');
    expect(reqs[0]).toMatchObject({ requestId: 'q1', reason: 'late bus', currentEndedAt: null });
    rpc.mockResolvedValueOnce({ data: [{ kind: 'fix', edited_at: 'e', edited_by_name: 'Ann', old_started_at: 'a', old_ended_at: 'b', new_started_at: 'c', new_ended_at: 'd', reason: 'r' }], error: null });
    expect((await attendanceService.sessionEdits('s1'))[0]).toMatchObject({ editedByName: 'Ann', newEndedAt: 'd' });
    rpc.mockResolvedValue({ data: null, error: null });
    await attendanceService.decide('q1', false, '  no  ');
    expect(rpc).toHaveBeenLastCalledWith('attendance_decide_fix', { p_request: 'q1', p_accept: false, p_note: 'no' });
    await attendanceService.decide('q1', true);
    expect(rpc).toHaveBeenLastCalledWith('attendance_decide_fix', { p_request: 'q1', p_accept: true, p_note: null });
  });

  it('shows the server message verbatim and refuses offline', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'The end must be after the start.' } });
    await expect(attendanceService.fixSession('s1', 'a', 'b', 'r')).rejects.toThrow('The end must be after the start.');
    online = false;
    await expect(attendanceService.day('c1', 'f', 't')).rejects.toBeInstanceOf(DeskError);
  });
});
