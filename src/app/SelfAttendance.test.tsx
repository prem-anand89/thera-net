// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

const perms = { isSharedDesk: false, hrOn: true };
let session: { user: { id: string } } | null = { user: { id: 'u1' } };
const clinic = { id: 'c1', timezone: 'Asia/Kolkata' };
let off = false;
const me = {
  key: 't:1',
  label: 'A',
  userId: 'u1',
  workingOn: () => (off ? [] : [{ start: 9 * 60, end: 17 * 60 }]),
  closedOn: (d: string) => d === closedDate,
};
let closedDate = '';
let peopleList: unknown[] | undefined = [me];
const leavePeople = vi.fn((..._a: unknown[]) => peopleList);
vi.mock('./usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('./clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('./useSession', () => ({ useSession: () => ({ session }) }));
vi.mock('@/features/leave/useLeavePeople', () => ({ useLeavePeople: (...a: unknown[]) => leavePeople(...a) }));
const status = vi.fn();
const clockIn = vi.fn();
const clockOut = vi.fn();
const stillHere = vi.fn();
vi.mock('@/services/selfClockService', () => ({
  selfClockService: {
    status: (...a: unknown[]) => status(...a),
    clockIn: (...a: unknown[]) => clockIn(...a),
    clockOut: (...a: unknown[]) => clockOut(...a),
    stillHere: (...a: unknown[]) => stillHere(...a),
  },
}));

import { DeskError } from '@/services/deskService';
import { SelfAttendanceProvider, useSelfAttendance } from './SelfAttendance';

let api: ReturnType<typeof useSelfAttendance>;
function Probe() {
  api = useSelfAttendance();
  return <div>{api.eligible ? `eligible:${api.open?.sessionId ?? 'none'}` : 'not'}{api.error ? `|${api.error}` : ''}</div>;
}
const ui = () => (
  <SelfAttendanceProvider>
    <Probe />
  </SelfAttendanceProvider>
);
const st = (sessionId: string | null) => ({
  eligible: true,
  deskPinOnly: false,
  open: sessionId ? { sessionId, source: 'self', startedAt: 'a', scheduledEndAt: null, snoozedUntil: null, offDay: false } : null,
  lastToday: null,
});

beforeEach(() => {
  perms.isSharedDesk = false;
  perms.hrOn = true;
  session = { user: { id: 'u1' } };
  off = false;
  closedDate = '';
  peopleList = [me];
  status.mockReset().mockResolvedValue(st(null));
  clockIn.mockReset().mockResolvedValue('s1');
  clockOut.mockReset().mockResolvedValue(undefined);
  stillHere.mockReset().mockResolvedValue(undefined);
  leavePeople.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('shiftToday', () => {
  it('is today\'s start and end as ISO instants on a working day, null on a day off', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T06:00:00Z'));
    render(ui());
    await act(async () => {});
    expect(api.shiftToday).toEqual({ start: '2026-12-18T03:30:00.000Z', end: '2026-12-18T11:30:00.000Z' });
    cleanup();
    off = true;
    render(ui());
    await act(async () => {});
    expect(api.shiftToday).toBeNull();
  });
});

describe('dayOff', () => {
  it('is true with no intervals today', async () => {
    off = true;
    render(ui());
    await act(async () => {});
    expect(api.dayOff).toBe(true);
  });
  it('is true on a closed day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T06:00:00Z'));
    closedDate = '2026-12-18';
    render(ui());
    await act(async () => {});
    expect(api.dayOff).toBe(true);
  });
  it('is false on a working day', async () => {
    render(ui());
    await act(async () => {});
    expect(api.dayOff).toBe(false);
  });
  it('is false while people are not loaded', async () => {
    peopleList = undefined;
    render(ui());
    await act(async () => {});
    expect(api.dayOff).toBe(false);
  });
  it('rolls over at midnight in the clinic zone', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T18:29:30Z'));
    closedDate = '2026-12-19';
    render(ui());
    await act(async () => {});
    expect(api.dayOff).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    expect(api.dayOff).toBe(true);
  });
});

describe('undo of a clock out', () => {
  it('is offered for two minutes after a plain clock out, with the time, and never held in storage', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T11:32:00Z'));
    status.mockResolvedValue(st('s1'));
    render(ui());
    await act(async () => {});
    expect(api.undo).toBeNull();
    await act(async () => {
      await api.clockOut();
    });
    expect(clockOut).toHaveBeenCalledWith('c1', 'now');
    expect(api.undo).toEqual({ endedAt: '2026-12-18T11:32:00.000Z' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(119_000);
    });
    expect(api.undo).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(api.undo).toBeNull();
  });

  it('is not offered after leaving at the scheduled end, or when the clock out fails', async () => {
    status.mockResolvedValue(st('s1'));
    render(ui());
    await act(async () => {});
    await act(async () => {
      await api.clockOut('scheduled_end');
    });
    expect(api.undo).toBeNull();
    clockOut.mockRejectedValue(new DeskError('No.'));
    await act(async () => {
      await api.clockOut();
    });
    expect(api.undo).toBeNull();
  });

  it('can be cleared', async () => {
    status.mockResolvedValue(st('s1'));
    render(ui());
    await act(async () => {});
    await act(async () => {
      await api.clockOut();
    });
    act(() => api.clearUndo());
    expect(api.undo).toBeNull();
  });
});

describe('SelfAttendanceProvider', () => {
  it('fetches and exposes the status', async () => {
    status.mockResolvedValue(st('s9'));
    render(ui());
    await act(async () => {});
    expect(screen.getByText('eligible:s9')).toBeTruthy();
  });

  it.each([
    ['HR is off', () => { perms.hrOn = false; }],
    ['on the shared desk', () => { perms.isSharedDesk = true; }],
    ['no session user', () => { session = null; }],
  ])('calls nothing when %s', async (_n, setup) => {
    setup();
    render(ui());
    await act(async () => {});
    expect(screen.getByText('not')).toBeTruthy();
    await act(async () => {
      await api.clockIn();
    });
    expect(status).not.toHaveBeenCalled();
    expect(clockIn).not.toHaveBeenCalled();
  });

  it('stays not eligible when the server says so', async () => {
    status.mockResolvedValue({ ...st(null), eligible: false });
    render(ui());
    await act(async () => {});
    expect(screen.getByText('not')).toBeTruthy();
  });

  it('clocks in with the computed shift, then refreshes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T05:00:00Z'));
    render(ui());
    await act(async () => {});
    status.mockClear();
    await act(async () => {
      await api.clockIn();
    });
    const shift = clockIn.mock.calls[0][1];
    expect(clockIn.mock.calls[0][0]).toBe('c1');
    expect(shift).toEqual({ start: '2026-12-18T03:30:00.000Z', end: '2026-12-18T11:30:00.000Z' });
    expect(leavePeople).toHaveBeenCalledWith(clinic, false, { includeOwnStaff: true });
    expect(status).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it.each([
    ['people are still loading', undefined],
    ['the person has no row', [{ ...me, userId: 'other' }]],
  ])('does not call the server when %s', async (_n, list) => {
    peopleList = list as unknown[] | undefined;
    render(ui());
    await act(async () => {});
    await act(async () => {
      await api.clockIn();
    });
    expect(clockIn).not.toHaveBeenCalled();
    expect(screen.getByText(/Still loading your schedule\. Try again in a moment\./)).toBeTruthy();
  });

  it('drops the previous clinic\'s state when the clinic changes', async () => {
    status.mockResolvedValueOnce(st('open1'));
    const { rerender } = render(ui());
    await act(async () => {});
    expect(screen.getByText('eligible:open1')).toBeTruthy();
    status.mockReturnValue(new Promise(() => {}));
    clinic.id = 'c2';
    rerender(ui());
    await act(async () => {});
    expect(screen.getByText('not')).toBeTruthy();
    clinic.id = 'c1';
  });

  it('sends nothing for a person who is not eligible', async () => {
    status.mockResolvedValue({ ...st(null), eligible: false });
    render(ui());
    await act(async () => {});
    await act(async () => {
      await api.clockIn();
      await api.clockOut();
      await api.stillHere();
    });
    expect(clockIn).not.toHaveBeenCalled();
    expect(clockOut).not.toHaveBeenCalled();
    expect(stillHere).not.toHaveBeenCalled();
  });

  it('passes null/null on a day off', async () => {
    off = true;
    render(ui());
    await act(async () => {});
    await act(async () => {
      await api.clockIn();
    });
    expect(clockIn).toHaveBeenCalledWith('c1', { start: null, end: null });
  });

  it('ignores a second tap while one is in flight', async () => {
    let done!: () => void;
    clockOut.mockImplementation(() => new Promise<void>((r) => { done = r; }));
    render(ui());
    await act(async () => {});
    let p1!: Promise<void>;
    await act(async () => {
      p1 = api.clockOut('scheduled_end');
      void api.clockOut();
    });
    expect(api.busy).toBe(true);
    expect(clockOut).toHaveBeenCalledTimes(1);
    expect(clockOut).toHaveBeenCalledWith('c1', 'scheduled_end');
    await act(async () => {
      done();
      await p1;
    });
    expect(api.busy).toBe(false);
  });

  it('shows a DeskError message verbatim and clears it on the next action', async () => {
    clockIn.mockRejectedValueOnce(new DeskError('Not today.'));
    render(ui());
    await act(async () => {});
    await act(async () => {
      await api.clockIn();
    });
    expect(screen.getByText(/Not today\./)).toBeTruthy();
    await act(async () => {
      await api.stillHere();
    });
    expect(screen.queryByText(/Not today\./)).toBeNull();
    expect(stillHere).toHaveBeenCalledWith('c1');
  });

  it('ignores a stale response that resolves after a newer one', async () => {
    let first!: (v: unknown) => void;
    status.mockReset();
    status.mockImplementationOnce(() => new Promise((r) => { first = r; }));
    status.mockResolvedValue(st('newer'));
    render(ui());
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(screen.getByText('eligible:newer')).toBeTruthy();
    await act(async () => {
      first(st('older'));
    });
    expect(screen.getByText('eligible:newer')).toBeTruthy();
  });
});
