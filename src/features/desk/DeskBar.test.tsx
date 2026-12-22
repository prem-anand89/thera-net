// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DeskSession, OpenSession } from '@/services/deskService';

const presence: { session: DeskSession | null; openSessions: OpenSession[]; refresh: ReturnType<typeof vi.fn>; loading: boolean } = {
  session: null,
  openSessions: [],
  refresh: vi.fn().mockResolvedValue(undefined),
  loading: false,
};
const perms = { isSharedDesk: true, hrOn: true };
const clockOut = vi.fn().mockResolvedValue(undefined);
const stillHere = vi.fn().mockResolvedValue(undefined);

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', phone: null }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/app/DeskPresence', () => ({ useDeskPresence: () => presence }));
vi.mock('@/services/deskService', () => ({
  deskService: { clockOut: (...a: unknown[]) => clockOut(...a), stillHere: (...a: unknown[]) => stillHere(...a) },
  DeskError: class DeskError extends Error {},
}));
const deskUndo = vi.fn().mockResolvedValue('ses1');
vi.mock('@/services/myAttendanceService', () => ({ myAttendanceService: { deskUndoClockOut: (...a: unknown[]) => deskUndo(...a) } }));
vi.mock('./PinSheet', () => ({
  PinSheet: ({ open, frontDeskOnly }: { open: boolean; frontDeskOnly: boolean }) =>
    open ? <div>{frontDeskOnly ? 'sheet:front' : 'sheet:anyone'}</div> : null,
}));

import { DeskBar } from './DeskBar';

const session = (over: Partial<DeskSession> = {}): DeskSession => ({
  sessionId: 'ses1',
  staffId: 's1',
  name: 'Priya Nair',
  startedAt: '2026-12-18T03:32:00.000Z', // 9:02 AM Kolkata
  scheduledEndAt: null,
  snoozedUntil: null,
  ...over,
});
const open = (name: string, over: Partial<OpenSession> = {}): OpenSession => ({
  sessionId: `o-${name}`,
  kind: 'staff',
  personId: `p-${name}`,
  name,
  atDesk: false,
  source: 'desk',
  startedAt: '2026-12-18T04:00:00.000Z',
  clockedByName: null,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-18T05:00:00.000Z'));
  presence.session = null;
  presence.openSessions = [];
  presence.refresh = vi.fn().mockResolvedValue(undefined);
  perms.isSharedDesk = true;
  perms.hrOn = true;
  clockOut.mockClear();
  stillHere.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DeskBar', () => {
  it('renders nothing off the shared desk', () => {
    perms.isSharedDesk = false;
    const { container } = render(<DeskBar />);
    expect(container.textContent).toBe('');
  });

  it('shows the amber bar and opens the PIN sheet when nobody is signed in', () => {
    render(<DeskBar />);
    expect(screen.getByText(/Nobody has clocked in yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clock in with PIN' }));
    expect(screen.getByText('sheet:front')).toBeTruthy();
  });

  it('shows who is at the desk, since when, and who else is in', () => {
    presence.session = session();
    presence.openSessions = [open('Priya Nair', { personId: 's1', atDesk: true }), open('Anita Rao'), open('Dr Arjun Mehta', { kind: 'therapist' })];
    render(<DeskBar />);
    expect(screen.getByText('Priya at the desk')).toBeTruthy();
    expect(screen.getByText('since 9:02 AM · also in: Anita, Dr Arjun')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(screen.getByText('sheet:front')).toBeTruthy();
  });

  it('opens the sheet for anyone from Clock in / out', () => {
    presence.session = session();
    render(<DeskBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Clock in / out' }));
    expect(screen.getByText('sheet:anyone')).toBeTruthy();
  });

  it('clocks the desk person out in one tap, with no PIN, then refreshes', async () => {
    presence.session = session();
    render(<DeskBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Clock out' }));
    await waitFor(() => expect(presence.refresh).toHaveBeenCalled());
    expect(clockOut).toHaveBeenCalledWith('ses1', 'now');
  });

  it('offers Undo after a plain clock out, and calls the desk undo', async () => {
    presence.session = session();
    render(<DeskBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Clock out' }));
    expect(await screen.findByText('Priya clocked out.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(deskUndo).toHaveBeenCalledWith('ses1'));
    await waitFor(() => expect(screen.queryByText('Priya clocked out.')).toBeNull());
  });

  it('offers no Undo after Clock out at the scheduled end', async () => {
    vi.setSystemTime(new Date('2026-12-18T12:10:00.000Z'));
    presence.session = session({ scheduledEndAt: '2026-12-18T11:30:00.000Z' });
    render(<DeskBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Clock out at 5:00 PM' }));
    await waitFor(() => expect(clockOut).toHaveBeenCalledWith('ses1', 'scheduled_end'));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('asks about the ended shift once the buffer has passed', async () => {
    // Shift ended 5:00 PM Kolkata = 11:30Z; now is 12:10Z (past the 30 minute buffer).
    vi.setSystemTime(new Date('2026-12-18T12:10:00.000Z'));
    presence.session = session({ scheduledEndAt: '2026-12-18T11:30:00.000Z' });
    render(<DeskBar />);
    expect(screen.getByText('Priya, your shift ended at 5:00 PM')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Still here' }));
    await waitFor(() => expect(stillHere).toHaveBeenCalledWith('ses1'));
    fireEvent.click(screen.getByRole('button', { name: 'Clock out at 5:00 PM' }));
    await waitFor(() => expect(clockOut).toHaveBeenCalledWith('ses1', 'scheduled_end'));
    fireEvent.click(screen.getByRole('button', { name: 'Clock out now' }));
    await waitFor(() => expect(clockOut).toHaveBeenCalledWith('ses1', 'now'));
  });

  it('flips to the question on its 30 second tick', async () => {
    vi.setSystemTime(new Date('2026-12-18T12:00:00.000Z'));
    presence.session = session({ scheduledEndAt: '2026-12-18T11:30:00.000Z' });
    render(<DeskBar />);
    expect(screen.queryByText(/your shift ended/)).toBeNull();
    act(() => {
      vi.setSystemTime(new Date('2026-12-18T12:01:00.000Z'));
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByText(/your shift ended at 5:00 PM/)).toBeTruthy();
  });
});
