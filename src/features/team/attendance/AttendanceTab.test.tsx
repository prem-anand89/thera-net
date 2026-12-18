// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AttendanceSession, FixRequest, TrackingEntry } from '@/services/attendanceService';

const perms = vi.fn();
const day = vi.fn();
const tracking = vi.fn();
const requestsOpen = vi.fn();
const decide = vi.fn();
const fixSession = vi.fn();
const leaveList = vi.fn();

const clinic = { id: 'c1', name: 'Clinic', timezone: 'Asia/Kolkata', bookingStartHour: 9, bookingEndHour: 17 };
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms() }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('@/features/team/people/PersonLink', () => ({ PersonLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
vi.mock('./FixTimesSheet', () => ({ FixTimesSheet: ({ target }: { target: { mode: string } | null }) => (target ? <p>FIX SHEET {target.mode}</p> : null) }));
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
    requestsOpen: (...a: unknown[]) => requestsOpen(...a),
    decide: (...a: unknown[]) => decide(...a),
    fixSession: (...a: unknown[]) => fixSession(...a),
  },
}));

import { AttendanceTab } from './AttendanceTab';

const sess = (o: Partial<AttendanceSession> & { personId: string; startedAt: string }): AttendanceSession => ({
  sessionId: `s-${o.personId}`, kind: 'therapist', name: o.personId, source: 'login', atDesk: false, endedAt: null, endKind: null,
  needsCheck: false, offDay: false, scheduledStartAt: null, scheduledEndAt: null, clockedByName: null, endedByName: null,
  edited: false, pendingRequest: null, ...o,
});
const request = (o: Partial<FixRequest> = {}): FixRequest => ({
  requestId: 'q1', sessionId: 's-a', kind: 'therapist', personId: 'a', name: 'Sama', requestedAt: '2026-12-21T04:00:00Z',
  startedAt: '2026-12-21T03:00:00Z', endedAt: '2026-12-21T11:30:00Z', reason: 'Bus broke down', currentStartedAt: '2026-12-21T03:30:00Z', currentEndedAt: '2026-12-21T11:30:00Z', ...o,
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
  requestsOpen.mockReset();
  requestsOpen.mockResolvedValue([]);
  decide.mockReset();
  decide.mockResolvedValue(undefined);
  fixSession.mockReset();
  fixSession.mockResolvedValue(undefined);
  leaveList.mockReset();
  leaveList.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('AttendanceTab', () => {
  it('shows the count chips and the table, and the chips filter the list', async () => {
    render(<AttendanceTab />);
    expect(await screen.findByRole('button', { name: '1 in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '3 not in yet' })).toBeTruthy();
    expect(screen.getAllByText('Sama').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Month register/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '1 in' }));
    expect(screen.getByRole('button', { name: '1 in' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryAllByText('Kiran')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '1 in' }));
    expect(screen.getAllByText('Kiran').length).toBeGreaterThan(0);
  });

  it('lists untracked people in a collapsed row, never as not in yet', async () => {
    tracking.mockResolvedValue([{ kind: 'therapist', personId: 'z', tracked: false, explicit: true }]);
    render(<AttendanceTab />);
    const toggle = await screen.findByRole('button', { name: 'Not tracked (1)' });
    expect(screen.queryAllByText('Zed')).toHaveLength(0);
    expect(screen.getByRole('button', { name: '2 not in yet' })).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.getByText('Zed')).toBeTruthy();
  });

  it('Needs a check: Confirm saves the same times, Fix times opens the sheet', async () => {
    day.mockResolvedValue([
      sess({ personId: 'a', name: 'Sama', startedAt: '2026-12-19T03:30:00Z', endedAt: '2026-12-19T11:30:00Z', needsCheck: true, endKind: 'auto' }),
    ]);
    render(<AttendanceTab />);
    const card = (await screen.findByRole('region', { name: 'Needs a check' })) as HTMLElement;
    expect(within(card).getByText('Auto-closed at 5:00 PM, please check')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(fixSession).toHaveBeenCalledWith('s-a', '2026-12-19T03:30:00Z', '2026-12-19T11:30:00Z', ''));
    fireEvent.click(within(card).getByRole('button', { name: 'Fix times' }));
    expect(screen.getByText('FIX SHEET fix')).toBeTruthy();
  });

  it('Requests waiting: Accept answers yes, Decline asks for a note', async () => {
    requestsOpen.mockResolvedValue([request()]);
    render(<AttendanceTab />);
    const box = (await screen.findByRole('region', { name: 'Requests waiting' })) as HTMLElement;
    expect(within(box).getByText('Requests waiting (1)')).toBeTruthy();
    expect(within(box).getByText(/Bus broke down/)).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('q1', true));
    fireEvent.click(within(box).getByRole('button', { name: 'Decline' }));
    fireEvent.change(await screen.findByLabelText(/Note for them/), { target: { value: 'Not that day' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Decline' }).at(-1) as HTMLElement);
    await waitFor(() => expect(decide).toHaveBeenCalledWith('q1', false, 'Not that day'));
  });

  it('a manager cannot fix their own row: the pills are disabled and say Ask an admin', async () => {
    perms.mockReturnValue({ isAdmin: false, canManageHr: true });
    day.mockResolvedValue([sess({ personId: 'm', name: 'Manager Mo', startedAt: '2026-12-21T03:30:00Z' })]);
    requestsOpen.mockResolvedValue([request({ requestId: 'q2', personId: 'm', name: 'Manager Mo' })]);
    render(<AttendanceTab />);
    await screen.findByRole('region', { name: 'Requests waiting' });
    const box = screen.getByRole('region', { name: 'Requests waiting' });
    expect((within(box).getByRole('button', { name: 'Accept' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(box).getByText('Ask an admin')).toBeTruthy();
    const fixes = screen.getAllByRole('button', { name: 'Fix times' }) as HTMLButtonElement[];
    expect(fixes.length).toBeGreaterThan(0);
    expect(fixes.every((b) => b.disabled)).toBe(true);
    // Someone else's row stays open to them.
    expect((screen.getAllByRole('button', { name: 'Add session' }) as HTMLButtonElement[]).some((b) => !b.disabled)).toBe(true);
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
    tracking.mockResolvedValue(['a', 'b', 'm', 'z'].map((id) => ({ kind: 'therapist', personId: id, tracked: false, explicit: true })));
    render(<AttendanceTab />);
    expect(await screen.findByText('Nobody is scheduled today.')).toBeTruthy();
  });

  it('shows a refused read as an error', async () => {
    day.mockRejectedValue(new Error('Not authorized.'));
    render(<AttendanceTab />);
    expect(await screen.findByText('Not authorized.')).toBeTruthy();
  });
});
