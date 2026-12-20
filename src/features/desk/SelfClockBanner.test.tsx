// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

type Open = { sessionId: string; source: string; startedAt: string; scheduledEndAt: string | null; snoozedUntil: string | null; offDay: boolean };
const sa = {
  eligible: true,
  deskPinOnly: false,
  open: null as Open | null,
  dayOff: false,
  shiftToday: { start: '2026-12-18T03:30:00.000Z', end: '2026-12-18T11:30:00.000Z' } as { start: string; end: string } | null, // 9:00 AM to 5:00 PM Kolkata
  lastToday: null as unknown,
  busy: false,
  error: null as string | null,
  clockIn: vi.fn(),
  clockOut: vi.fn(),
  stillHere: vi.fn(),
};
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', timezone: 'Asia/Kolkata', country: 'IN' }) }));
vi.mock('@/app/SelfAttendance', () => ({ useSelfAttendance: () => sa }));

import { SelfClockBanner } from './SelfClockBanner';

const at = (iso: string) => {
  vi.setSystemTime(new Date(iso));
};
const sess = (over: Partial<Open> = {}): Open => ({
  sessionId: 's1',
  source: 'login',
  startedAt: '2026-12-18T03:32:00.000Z',
  scheduledEndAt: '2026-12-18T11:30:00.000Z',
  snoozedUntil: null,
  offDay: false,
  ...over,
});
const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  sa.eligible = true;
  sa.deskPinOnly = false;
  sa.open = null;
  sa.dayOff = false;
  sa.shiftToday = { start: '2026-12-18T03:30:00.000Z', end: '2026-12-18T11:30:00.000Z' };
  sa.lastToday = null;
  sa.busy = false;
  sa.error = null;
  sa.clockIn.mockReset();
  sa.clockOut.mockReset();
  sa.stillHere.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('clock in', () => {
  it('appears 30 minutes before the shift and says it starts', () => {
    at('2026-12-18T02:55:00.000Z');
    render(<SelfClockBanner />);
    expect(screen.queryByText(/Your shift/)).toBeNull();
    tick(30_000 * 10); // 03:00 exactly
    expect(screen.getByText('Your shift starts at 9:00 AM')).toBeTruthy();
    tick(30 * 60_000 + 30_000);
    expect(screen.getByText('Your shift started at 9:00 AM')).toBeTruthy();
  });
  it('disappears at the shift end', () => {
    at('2026-12-18T11:29:00.000Z');
    render(<SelfClockBanner />);
    expect(screen.getByText('Your shift started at 9:00 AM')).toBeTruthy();
    tick(60_000);
    expect(screen.queryByText(/Your shift/)).toBeNull();
  });
  it('calls clockIn once', () => {
    at('2026-12-18T03:35:00.000Z');
    render(<SelfClockBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(sa.clockIn).toHaveBeenCalledTimes(1);
  });
  it('is hidden on a day off, after clocking out, and with no shift', () => {
    at('2026-12-18T03:35:00.000Z');
    sa.dayOff = true;
    const { unmount } = render(<SelfClockBanner />);
    expect(screen.queryByText(/Your shift/)).toBeNull();
    unmount();
    sa.dayOff = false;
    sa.lastToday = { startedAt: 'x', endedAt: 'y', endKind: 'now' };
    const r2 = render(<SelfClockBanner />);
    expect(screen.queryByText(/Your shift/)).toBeNull();
    r2.unmount();
    sa.lastToday = null;
    sa.shiftToday = null;
    render(<SelfClockBanner />);
    expect(screen.queryByText(/Your shift/)).toBeNull();
  });
  it('disables the pill while busy and shows the error', () => {
    at('2026-12-18T03:35:00.000Z');
    sa.busy = true;
    sa.error = 'Still loading your schedule. Try again in a moment.';
    render(<SelfClockBanner />);
    expect((screen.getByRole('button', { name: 'Clock in' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Still loading your schedule. Try again in a moment.')).toBeTruthy();
  });
});

describe('shift ended', () => {
  it('asks once the end plus the 30 minute buffer has passed', () => {
    sa.open = sess();
    at('2026-12-18T11:59:00.000Z');
    render(<SelfClockBanner />);
    expect(screen.queryByText(/Still working/)).toBeNull();
    tick(3 * 30_000);
    expect(screen.getByText('Your shift ended at 5:00 PM. Still working?')).toBeTruthy();
  });
  it('Still here, Clock out at the shift end and Clock out now each call the provider once', () => {
    sa.open = sess();
    at('2026-12-18T12:05:00.000Z');
    render(<SelfClockBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Still here' }));
    expect(sa.stillHere).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Clock out at 5:00 PM' }));
    expect(sa.clockOut).toHaveBeenCalledTimes(1);
    expect(sa.clockOut).toHaveBeenLastCalledWith('scheduled_end');
    fireEvent.click(screen.getByRole('button', { name: 'Clock out now' }));
    expect(sa.clockOut).toHaveBeenCalledTimes(2);
    expect(sa.clockOut).toHaveBeenLastCalledWith('now');
  });
  it('is hidden while snoozed and returns when the snooze ends', () => {
    sa.open = sess({ snoozedUntil: '2026-12-18T12:35:00.000Z' });
    at('2026-12-18T12:05:00.000Z');
    render(<SelfClockBanner />);
    expect(screen.queryByText(/Still working/)).toBeNull();
    tick(31 * 60_000);
    expect(screen.getByText(/Still working/)).toBeTruthy();
  });
});

describe('off day too long', () => {
  const offOpen = () => sess({ scheduledEndAt: null, offDay: true, startedAt: '2026-12-18T03:00:00.000Z' });
  it('asks after 9 hours and clocks out now', () => {
    sa.open = offOpen();
    at('2026-12-18T11:59:00.000Z');
    render(<SelfClockBanner />);
    expect(screen.queryByText(/9 hours/)).toBeNull();
    tick(60_000);
    expect(screen.getByText('You have been clocked in for 9 hours. Still working?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clock out' }));
    expect(sa.clockOut).toHaveBeenCalledWith('now');
    fireEvent.click(screen.getByRole('button', { name: 'Still here' }));
    expect(sa.stillHere).toHaveBeenCalledTimes(1);
  });
  it('waits for the snooze', () => {
    sa.open = { ...offOpen(), snoozedUntil: '2026-12-18T12:45:00.000Z' };
    at('2026-12-18T12:30:00.000Z');
    render(<SelfClockBanner />);
    expect(screen.queryByText(/9 hours/)).toBeNull();
    tick(16 * 60_000);
    expect(screen.getByText(/9 hours/)).toBeTruthy();
  });
});

describe('PIN-only person who is clocked in', () => {
  it('is asked when the shift has ended and can clock out', () => {
    at('2026-12-18T12:05:00.000Z');
    sa.deskPinOnly = true;
    sa.open = sess();
    render(<SelfClockBanner />);
    expect(screen.getByText(/Your shift ended at 5:00 PM/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clock out at 5:00 PM' }));
    expect(sa.clockOut).toHaveBeenCalledWith('scheduled_end');
  });

  it('is asked after 9 hours on an off day', () => {
    at('2026-12-18T12:40:00.000Z');
    sa.deskPinOnly = true;
    sa.open = sess({ scheduledEndAt: null, offDay: true });
    render(<SelfClockBanner />);
    expect(screen.getByText(/9 hours/)).toBeTruthy();
  });

  it('is never offered Clock in, even near the shift start', () => {
    at('2026-12-18T03:35:00.000Z');
    sa.deskPinOnly = true;
    render(<SelfClockBanner />);
    expect(screen.queryByRole('button', { name: 'Clock in' })).toBeNull();
  });
});

describe('not shown', () => {
  it('when not eligible or desk-PIN only', () => {
    at('2026-12-18T12:05:00.000Z');
    sa.open = sess();
    sa.eligible = false;
    const { unmount } = render(<SelfClockBanner />);
    expect(screen.queryByText(/Still working/)).toBeNull();
    unmount();
    sa.eligible = true;
    sa.deskPinOnly = true;
    sa.open = null;
    render(<SelfClockBanner />);
    expect(screen.queryByText(/Still working/)).toBeNull();
  });
});
