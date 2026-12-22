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
    rpc.mockResolvedValueOnce({ data: [{ kind: 'therapist', person_id: 't1', tracked: false, explicit: false, firstSessionDay: null }, { kind: 'staff', person_id: 's2', tracked: true, explicit: false, first_session_day: '2026-12-14' }, { kind: 'x', person_id: 'z' }], error: null });
    expect(await attendanceService.tracking('c1')).toEqual([
      { kind: 'therapist', personId: 't1', tracked: false, explicit: false, firstSessionDay: null },
      { kind: 'staff', personId: 's2', tracked: true, explicit: false, firstSessionDay: '2026-12-14' },
    ]);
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

  it('reads mismatches as camel case and skips an unknown kind', async () => {
    rpc.mockResolvedValue({
      data: [
        { kind: 'clocked_no_visit', therapist_id: 't1', name: 'Sama', day: '2026-12-20', detail: { session_id: 's1', started_at: 'a', ended_at: 'b', hours: 7.5 } },
        { kind: 'appt_outside_clock', therapist_id: 't2', name: 'Kiran', day: '2026-12-19', detail: { appointments: 2, first_at: 'x' } },
        { kind: 'nope', therapist_id: 't3', name: 'X', day: '2026-12-19', detail: {} },
      ],
      error: null,
    });
    const out = await attendanceService.mismatches('c1');
    expect(rpc).toHaveBeenCalledWith('attendance_mismatches', { p_clinic: 'c1', p_from: null, p_to: null });
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ kind: 'clocked_no_visit', therapistId: 't1', day: '2026-12-20', detail: { sessionId: 's1', startedAt: 'a', endedAt: 'b', hours: 7.5, visits: null } });
    expect(out[1].detail).toMatchObject({ appointments: 2, firstAt: 'x' });
    await attendanceService.mismatches('c1', '2026-12-01', '2026-12-05');
    expect(rpc).toHaveBeenLastCalledWith('attendance_mismatches', { p_clinic: 'c1', p_from: '2026-12-01', p_to: '2026-12-05' });
  });

  it('dismisses a mismatch with a trimmed note, or none', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await attendanceService.dismissMismatch('c1', { kind: 'visit_no_clock', therapistId: 't1', day: '2026-12-20', note: '  on a camp  ' });
    expect(rpc).toHaveBeenLastCalledWith('attendance_dismiss_mismatch', { p_clinic: 'c1', p_kind: 'visit_no_clock', p_therapist: 't1', p_day: '2026-12-20', p_note: 'on a camp' });
    await attendanceService.dismissMismatch('c1', { kind: 'visit_no_clock', therapistId: 't1', day: '2026-12-20' });
    expect(rpc).toHaveBeenLastCalledWith('attendance_dismiss_mismatch', expect.objectContaining({ p_note: null }));
  });

  it('mismatch calls need a connection and pass the server message through', async () => {
    online = false;
    await expect(attendanceService.mismatches('c1')).rejects.toThrow('Attendance needs a connection.');
    await expect(attendanceService.dismissMismatch('c1', { kind: 'visit_no_clock', therapistId: 't1', day: 'd' })).rejects.toThrow('Dismissing needs a connection.');
    online = true;
    rpc.mockResolvedValue({ data: null, error: { message: 'That day has not happened yet.' } });
    await expect(attendanceService.dismissMismatch('c1', { kind: 'visit_no_clock', therapistId: 't1', day: 'd' })).rejects.toThrow('That day has not happened yet.');
  });
});
