// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));

import { myAttendanceService } from './myAttendanceService';
import { DeskError } from './deskService';

let online = true;
beforeEach(() => {
  rpc.mockReset();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});
afterEach(() => vi.restoreAllMocks());

describe('myAttendanceService', () => {
  it('lists my sessions with the exact args', async () => {
    rpc.mockResolvedValue({
      data: [
        { session_id: 's1', source: 'login', started_at: 'a', ended_at: null, end_kind: null, needs_check: true, off_day: false,
          scheduled_start_at: null, scheduled_end_at: 'e', edited: true, pending_request: 'q1' },
      ],
      error: null,
    });
    const out = await myAttendanceService.list('c1', 'f', 't');
    expect(rpc).toHaveBeenCalledWith('my_attendance', { p_clinic: 'c1', p_from: 'f', p_to: 't' });
    expect(out).toEqual([
      { sessionId: 's1', source: 'login', startedAt: 'a', endedAt: null, endKind: null, needsCheck: true, offDay: false,
        scheduledStartAt: null, scheduledEndAt: 'e', edited: true, pendingRequest: 'q1' },
    ]);
  });

  it('maps requests', async () => {
    rpc.mockResolvedValue({
      data: [{ request_id: 'q1', session_id: null, started_at: 'a', ended_at: 'b', reason: 'r', status: 'declined', decision_note: 'no', decided_at: 'd', created_at: 'c' }],
      error: null,
    });
    const out = await myAttendanceService.requests('c1');
    expect(rpc).toHaveBeenCalledWith('my_fix_requests', { p_clinic: 'c1' });
    expect(out[0]).toMatchObject({ requestId: 'q1', sessionId: null, status: 'declined', decisionNote: 'no' });
  });

  it('sends the fix request args', async () => {
    rpc.mockResolvedValue({ data: { request_id: 'q' }, error: null });
    await myAttendanceService.requestFix('c1', { sessionId: 's1', startedAt: 'a', endedAt: 'b', reason: 'forgot' });
    expect(rpc).toHaveBeenCalledWith('self_request_fix', {
      p_clinic: 'c1', p_session: 's1', p_started_at: 'a', p_ended_at: 'b', p_reason: 'forgot', p_scheduled_start: null, p_scheduled_end: null,
    });
  });

  it('withdraws and reads edits', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await myAttendanceService.withdraw('q1');
    expect(rpc).toHaveBeenCalledWith('self_withdraw_fix', { p_request: 'q1' });
    rpc.mockResolvedValue({ data: [{ kind: 'fix', edited_at: 'x', edited_by_name: 'Ann', new_started_at: 'n', reason: 'r' }], error: null });
    const e = await myAttendanceService.edits('s1');
    expect(rpc).toHaveBeenLastCalledWith('attendance_session_edits', { p_session: 's1' });
    expect(e[0]).toMatchObject({ kind: 'fix', editedByName: 'Ann', oldStartedAt: null });
  });

  it('undoes a clock out and throws the server error verbatim', async () => {
    rpc.mockResolvedValue({ data: { session_id: 's1' }, error: null });
    await expect(myAttendanceService.undoClockOut('c1')).resolves.toBe('s1');
    expect(rpc).toHaveBeenCalledWith('self_undo_clock_out', { p_clinic: 'c1' });
    rpc.mockResolvedValue({ data: { error: 'Too late to undo. Clock in again.' }, error: null });
    await expect(myAttendanceService.undoClockOut('c1')).rejects.toBeInstanceOf(DeskError);
    await expect(myAttendanceService.undoClockOut('c1')).rejects.toThrow('Too late to undo. Clock in again.');
  });

  it('undoes at the desk', async () => {
    rpc.mockResolvedValue({ data: { session_id: 's9' }, error: null });
    await myAttendanceService.deskUndoClockOut('s9');
    expect(rpc).toHaveBeenCalledWith('desk_undo_clock_out', { p_session: 's9' });
  });

  it('needs a connection', async () => {
    online = false;
    await expect(myAttendanceService.list('c1', 'f', 't')).rejects.toThrow('My attendance needs a connection.');
    expect(rpc).not.toHaveBeenCalled();
  });
});
