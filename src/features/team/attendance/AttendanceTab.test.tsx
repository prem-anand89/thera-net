// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AttendanceSession, TrackingEntry } from '@/services/attendanceService';

const perms = vi.fn();
const day = vi.fn();
const tracking = vi.fn();
const leaveList = vi.fn();
const setTrack = vi.fn();

const clinic = { id: 'c1', name: 'Clinic', timezone: 'Asia/Kolkata', bookingStartHour: 9, bookingEndHour: 17 };
/** Opens the ⋯ menu on someone's row. */
const openMenu = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Change times for ${name}` }));
const group = (name: string) => screen.findByRole('region', { name }) as Promise<HTMLElement>;
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms() }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('@/features/team/people/PersonLink', () => ({ PersonLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
vi.mock('./FixTimesSheet', () => ({
  FixTimesSheet: ({ target }: { target: { mode: string; session?: { sessionId: string }; who?: { therapistId: string }; day?: string } | null }) =>
    target ? <p>FIX SHEET {target.mode} {target.session?.sessionId ?? `${target.who?.therapistId} ${target.day}`}</p> : null,
}));
vi.mock('@/features/leave/useLeavePeople', () => {
  const mk = (id: string, name: string, userId: string | null) => ({
    key: `t:${id}`, label: name, therapistId: id, userId, workingOn: () => [{ start: 9 * 60, end: 17 * 60 }], closedOn: () => false,
  });
  const people = [mk('a', 'Sama', 'u-a'), mk('b', 'Kiran', 'u-b'), mk('m', 'Manager Mo', 'me'), mk('z', 'Zed', null)];
  return { useLeavePeople: () => people };
});
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => leaveList(...a) } }));
vi.mock('@/services/attendanceService', () => ({
  attendanceService: {
    day: (...a: unknown[]) => day(...a),
    tracking: (...a: unknown[]) => tracking(...a),
    setTrack: (...a: unknown[]) => setTrack(...a),
  },
}));

import { AttendanceTab } from './AttendanceTab';

const sess = (o: Partial<AttendanceSession> & { personId: string; startedAt: string }): AttendanceSession => ({
  sessionId: `s-${o.personId}`, kind: 'therapist', name: o.personId, source: 'login', atDesk: false, endedAt: null, endKind: null,
  needsCheck: false, offDay: false, scheduledStartAt: null, scheduledEndAt: null, clockedByName: null, endedByName: null,
  edited: false, pendingRequest: null, ...o,
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-21T05:00:00Z')); // 10:30 in the clinic
  perms.mockReset();
  perms.mockReturnValue({ isAdmin: true, canManageHr: true });
  day.mockReset();
  day.mockResolvedValue([sess({ personId: 'a', startedAt: '2026-12-21T03:30:00Z', name: 'Sama' })]);
  tracking.mockReset();
  tracking.mockResolvedValue([] as TrackingEntry[]);
  setTrack.mockReset();
  setTrack.mockResolvedValue(undefined);
  leaveList.mockReset();
  leaveList.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('AttendanceTab', () => {
  it('groups today by where people are, leaving out empty groups, with no counts', async () => {
    render(<AttendanceTab />);
    expect(within(await group('Here now')).getByText('Sama')).toBeTruthy();
    const missing = await group('Not in yet');
    expect(within(missing).getAllByRole('listitem')).toHaveLength(3);
    expect(within(missing).getAllByText('Due at 9:00 AM')).toHaveLength(3);
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Monday 21 December', 'Not in yet', 'Here now']);
  });

  it('someone whose shift has not started is still to come, not missing', async () => {
    vi.setSystemTime(new Date('2026-12-21T03:00:00Z')); // 8:30 in the clinic
    day.mockResolvedValue([]);
    render(<AttendanceTab />);
    expect(within(await group('Still to come')).getAllByText('Starts at 9:00 AM')).toHaveLength(4);
    expect(screen.queryByRole('region', { name: 'Not in yet' })).toBeNull();
  });

  it('says how late someone came, and keeps it after they leave', async () => {
    day.mockResolvedValue([sess({ personId: 'a', name: 'Sama', startedAt: '2026-12-21T03:55:00Z', endedAt: '2026-12-21T04:30:00Z' })]);
    render(<AttendanceTab />);
    expect((await group('Left')).textContent).toContain('9:25 AM to 10:00 AM, 25 min late');
  });

  it('a morning and an afternoon off asked for separately are a day of leave', async () => {
    day.mockResolvedValue([]);
    const half = (part: string) => ({ id: part, status: 'approved', therapistId: 'a', staffId: null, leaveType: 'casual', dayList: [{ date: '2026-12-21', part }] });
    leaveList.mockResolvedValue([half('am'), half('pm')]);
    render(<AttendanceTab />);
    expect(within(await group('Not working today')).getByText('Sama')).toBeTruthy();
  });

  it('the ⋯ menu closes on Escape', async () => {
    render(<AttendanceTab />);
    await group('Here now');
    openMenu('Sama');
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the ⋯ menu fixes the latest session or adds one', async () => {
    render(<AttendanceTab />);
    await group('Here now');
    openMenu('Sama');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Fix times' }));
    expect(screen.getByText('FIX SHEET fix s-a')).toBeTruthy();
    openMenu('Kiran');
    expect(screen.queryByRole('menuitem', { name: 'Fix times' })).toBeNull();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add session' }));
    expect(screen.getByText(/FIX SHEET add b/)).toBeTruthy();
  });

  it('reads again when something was answered in Approvals', async () => {
    render(<AttendanceTab />);
    await group('Here now');
    const before = day.mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new Event('thera:leave-changed'));
    });
    await waitFor(() => expect(day.mock.calls.length).toBe(before + 1));
  });

  it('lists untracked people in a collapsed row, never as not in yet', async () => {
    tracking.mockResolvedValue([{ kind: 'therapist', personId: 'z', tracked: false, explicit: true, firstSessionDay: null }]);
    render(<AttendanceTab />);
    const toggle = await screen.findByRole('button', { name: 'Not tracked (1)' });
    expect(screen.queryAllByText('Zed')).toHaveLength(0);
    expect(within(await group('Not in yet')).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(toggle);
    expect(screen.getByText('Zed')).toBeTruthy();
  });

  it('an admin can start tracking someone from that row; a manager is not offered it', async () => {
    tracking.mockResolvedValue([{ kind: 'therapist', personId: 'z', tracked: false, explicit: true, firstSessionDay: null }]);
    const first = render(<AttendanceTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Not tracked (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start tracking Zed' }));
    await waitFor(() => expect(setTrack).toHaveBeenCalledWith('c1', { therapistId: 'z' }, true));
    first.unmount();
    perms.mockReturnValue({ isAdmin: false, canManageHr: true });
    render(<AttendanceTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Not tracked (1)' }));
    expect(screen.getByText('Zed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Start tracking/ })).toBeNull();
  });

  it('a manager cannot change their own times: the menu is off and says Ask an admin', async () => {
    perms.mockReturnValue({ isAdmin: false, canManageHr: true });
    render(<AttendanceTab />);
    await group('Here now');
    const own = screen.getByRole('button', { name: 'Change times for Manager Mo' }) as HTMLButtonElement;
    expect(own.disabled).toBe(true);
    expect(own.title).toBe('Ask an admin');
    expect((screen.getByRole('button', { name: 'Change times for Sama' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('says so when nobody has clocked in, with a way to the Staff list', async () => {
    day.mockResolvedValue([]);
    const open = vi.fn();
    render(<AttendanceTab onOpenStaff={open} />);
    expect(await screen.findByText('Nobody has clocked in yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Staff' }));
    expect(open).toHaveBeenCalled();
  });

  it('says so when nobody is scheduled today', async () => {
    day.mockResolvedValue([]);
    tracking.mockResolvedValue(['a', 'b', 'm', 'z'].map((id) => ({ kind: 'therapist', personId: id, tracked: false, explicit: true, firstSessionDay: null })));
    render(<AttendanceTab />);
    expect(await screen.findByText('Nobody is scheduled today.')).toBeTruthy();
  });

  it('shows a refused read as an error', async () => {
    day.mockRejectedValue(new Error('Not authorized.'));
    render(<AttendanceTab />);
    expect(await screen.findByText('Not authorized.')).toBeTruthy();
  });

  it('the week’s shifts are under today’s people, not in the month, and still show when attendance cannot be read', async () => {
    const { unmount } = render(<AttendanceTab shifts={<p>WEEKLY SHIFTS</p>} />);
    const here = await group('Here now');
    expect(here.compareDocumentPosition(screen.getByText('WEEKLY SHIFTS')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    day.mockRejectedValue(new Error('offline'));
    render(<AttendanceTab shifts={<p>WEEKLY SHIFTS</p>} />);
    expect(await screen.findByText('WEEKLY SHIFTS')).toBeTruthy();
  });
});
