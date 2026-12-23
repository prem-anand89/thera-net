// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CompOffCandidate } from '@/services/compOffService';
import type { AttendanceMismatch, AttendanceSession, FixRequest, TrackingEntry } from '@/services/attendanceService';

const perms = vi.fn();
const day = vi.fn();
const tracking = vi.fn();
const requestsOpen = vi.fn();
const decide = vi.fn();
const fixSession = vi.fn();
const leaveList = vi.fn();
const mismatches = vi.fn();
const dismissMismatch = vi.fn();
const needsCheck = vi.fn();
const compCandidates = vi.fn();
const compReviewList = vi.fn();
const compKeep = vi.fn();
const compRevoke = vi.fn();
const compDecide = vi.fn();

const clinic = { id: 'c1', name: 'Clinic', timezone: 'Asia/Kolkata', bookingStartHour: 9, bookingEndHour: 17 };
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
vi.mock('@/services/compOffService', () => ({
  compOffService: {
    candidates: (...a: unknown[]) => compCandidates(...a),
    decide: (...a: unknown[]) => compDecide(...a),
    reviewList: (...a: unknown[]) => compReviewList(...a),
    keep: (...a: unknown[]) => compKeep(...a),
    revoke: (...a: unknown[]) => compRevoke(...a),
  },
}));
vi.mock('@/services/attendanceService', () => ({
  attendanceService: {
    day: (...a: unknown[]) => day(...a),
    tracking: (...a: unknown[]) => tracking(...a),
    requestsOpen: (...a: unknown[]) => requestsOpen(...a),
    decide: (...a: unknown[]) => decide(...a),
    fixSession: (...a: unknown[]) => fixSession(...a),
    mismatches: (...a: unknown[]) => mismatches(...a),
    dismissMismatch: (...a: unknown[]) => dismissMismatch(...a),
    needsCheck: (...a: unknown[]) => needsCheck(...a),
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

const none = { visits: null, appointments: null, firstAt: null, sessionId: null, startedAt: null, endedAt: null, hours: null };
const mm = (o: Partial<AttendanceMismatch> & Pick<AttendanceMismatch, 'kind'>, d: Partial<AttendanceMismatch['detail']> = {}): AttendanceMismatch => ({
  therapistId: 'a', name: 'Sama', day: '2026-12-20', ...o, detail: { ...none, ...d },
});
const cards = () => screen.findByRole('region', { name: "Visits and clock-ins don't match" }) as Promise<HTMLElement>;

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
  mismatches.mockReset();
  mismatches.mockResolvedValue([]);
  compReviewList.mockReset();
  compReviewList.mockResolvedValue([]);
  compKeep.mockReset();
  compKeep.mockResolvedValue(undefined);
  compRevoke.mockReset();
  compRevoke.mockResolvedValue(undefined);
  compCandidates.mockReset();
  compCandidates.mockResolvedValue([]);
  compDecide.mockReset();
  compDecide.mockResolvedValue({ creditId: 'k', status: 'approved', expiresOn: null });
  needsCheck.mockReset();
  needsCheck.mockResolvedValue([]);
  dismissMismatch.mockReset();
  dismissMismatch.mockResolvedValue(undefined);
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

  it('puts today first, then everything waiting in one Needs you box that folds, with a chip that opens it', async () => {
    requestsOpen.mockResolvedValue([request()]);
    needsCheck.mockResolvedValue([sess({ sessionId: 'old', personId: 'b', name: 'Kiran', startedAt: '2026-12-15T03:30:00Z', endedAt: '2026-12-15T13:30:00Z', needsCheck: true })]);
    render(<AttendanceTab />);
    const box = (await screen.findByRole('region', { name: 'Needs you' })) as HTMLElement;
    const head = within(box).getByRole('button', { name: /Needs you \(2\)/ });
    const table = screen.getByRole('table');
    expect(table.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(box).getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Requests waiting', 'Needs a check']);
    fireEvent.click(head);
    expect(within(box).queryByRole('region')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2 need you' }));
    expect(within(box).getAllByRole('region')).toHaveLength(2);
  });

  it('shows no Needs you box when nothing is waiting', async () => {
    render(<AttendanceTab />);
    await screen.findByRole('table');
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull();
    expect(screen.queryByRole('button', { name: /need(s)? you$/ })).toBeNull();
  });

  it('shows a refused answer inside the Needs you box', async () => {
    requestsOpen.mockResolvedValue([request()]);
    decide.mockRejectedValue(new Error('This request was already answered.'));
    render(<AttendanceTab />);
    const box = (await screen.findByRole('region', { name: 'Needs you' })) as HTMLElement;
    fireEvent.click(within(box).getByRole('button', { name: 'Accept' }));
    expect(await within(box).findByText('This request was already answered.')).toBeTruthy();
  });

  it('lists untracked people in a collapsed row, never as not in yet', async () => {
    tracking.mockResolvedValue([{ kind: 'therapist', personId: 'z', tracked: false, explicit: true, firstSessionDay: null }]);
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
    expect(screen.getByText('FIX SHEET fix s-a')).toBeTruthy();
  });

  it('Needs a check also lists a session older than the 7-day read (the 60-day list), and falls back to the 7-day read when that list cannot be read', async () => {
    const old = sess({ personId: 'a', name: 'Sama', sessionId: 's-old', startedAt: '2026-11-10T03:30:00Z', endedAt: '2026-11-10T11:30:00Z', needsCheck: true, endKind: 'auto' });
    needsCheck.mockResolvedValue([old]);
    const { unmount } = render(<AttendanceTab />);
    const card = (await screen.findByRole('region', { name: 'Needs a check' })) as HTMLElement;
    expect(within(card).getAllByRole('button', { name: 'Confirm' })).toHaveLength(1);
    expect(needsCheck).toHaveBeenCalledWith('c1');
    unmount();
    needsCheck.mockRejectedValue(new Error('offline'));
    day.mockResolvedValue([sess({ personId: 'a', name: 'Sama', sessionId: 's-new', startedAt: '2026-12-19T03:30:00Z', endedAt: '2026-12-19T11:30:00Z', needsCheck: true, endKind: 'auto' })]);
    render(<AttendanceTab />);
    const again = (await screen.findAllByRole('region', { name: 'Needs a check' }))[0] as HTMLElement;
    expect(within(again).getAllByRole('button', { name: 'Confirm' })).toHaveLength(1);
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
    tracking.mockResolvedValue(['a', 'b', 'm', 'z'].map((id) => ({ kind: 'therapist', personId: id, tracked: false, explicit: true, firstSessionDay: null })));
    render(<AttendanceTab />);
    expect(await screen.findByText('Nobody is scheduled today.')).toBeTruthy();
  });

  it('shows a refused read as an error', async () => {
    day.mockRejectedValue(new Error('Not authorized.'));
    render(<AttendanceTab />);
    expect(await screen.findByText('Not authorized.')).toBeTruthy();
  });

  describe('visit and clock-in mismatches', () => {
    const three = [
      mm({ kind: 'visit_no_clock', day: '2026-12-20' }, { visits: 3 }),
      mm({ kind: 'appt_outside_clock', therapistId: 'b', name: 'Kiran', day: '2026-12-19' }, { appointments: 1, firstAt: '2026-12-19T04:45:00Z' }),
      mm({ kind: 'clocked_no_visit', day: '2026-12-18' }, { sessionId: 's-a', startedAt: '2026-12-18T03:30:00Z', endedAt: '2026-12-18T11:00:00Z', hours: 7.5 }),
    ];

    it('shows the three kinds, newest day first, with their pills', async () => {
      mismatches.mockResolvedValue([three[2], three[0], three[1]]);
      render(<AttendanceTab />);
      const box = await cards();
      expect(within(box).getByText("Visits and clock-ins don't match (3)")).toBeTruthy();
      const items = within(box).getAllByRole('listitem').map((li) => li.textContent ?? '');
      expect(items[0]).toContain('Sun 20 Dec');
      expect(items[0]).toContain('3 visits logged, no clock-in.');
      expect(items[1]).toContain('1 appointment attended outside clocked-in time (first at 10:15 AM).');
      expect(items[2]).toContain('Clocked in 7h 30m (9:00 AM-4:30 PM), no visits logged.');
      expect(within(box).getAllByRole('button', { name: 'Add a missing session' })).toHaveLength(2);
      expect(within(box).getAllByRole('button', { name: 'Fix times' })).toHaveLength(1);
      expect(within(box).getAllByRole('button', { name: 'Dismiss' })).toHaveLength(3);
    });

    it('leaves out a card for someone no longer on the roster (Add would be refused)', async () => {
      mismatches.mockResolvedValue([mm({ kind: 'visit_no_clock', therapistId: 'gone', name: 'Dheeraj' }, { visits: 2 }), mm({ kind: 'visit_no_clock' }, { visits: 3 })]);
      render(<AttendanceTab />);
      const box = await cards();
      expect(within(box).getByText("Visits and clock-ins don't match (1)")).toBeTruthy();
      expect(within(box).queryByText('Dheeraj')).toBeNull();
    });

    it('Fix times opens on that session; Add a missing session opens the add variant for that day', async () => {
      mismatches.mockResolvedValue(three);
      day.mockResolvedValue([sess({ personId: 'a', name: 'Sama', sessionId: 's-a', startedAt: '2026-12-18T03:30:00Z', endedAt: '2026-12-18T11:00:00Z' })]);
      render(<AttendanceTab />);
      const box = await cards();
      fireEvent.click(within(box).getByRole('button', { name: 'Fix times' }));
      expect(screen.getByText('FIX SHEET fix s-a')).toBeTruthy();
      fireEvent.click(within(box).getAllByRole('button', { name: 'Add a missing session' })[0]);
      expect(screen.getByText('FIX SHEET add a 2026-12-20')).toBeTruthy();
    });

    it('Dismiss sends the exact args with the note and removes the card', async () => {
      mismatches.mockResolvedValue([three[0]]);
      render(<AttendanceTab />);
      const box = await cards();
      fireEvent.click(within(box).getByRole('button', { name: 'Dismiss' }));
      fireEvent.change(await screen.findByLabelText(/Note \(optional\)/), { target: { value: 'On a camp' } });
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dismiss' }));
      await waitFor(() => expect(dismissMismatch).toHaveBeenCalledWith('c1', { kind: 'visit_no_clock', therapistId: 'a', day: '2026-12-20', note: 'On a camp' }));
      await waitFor(() => expect(screen.queryByRole('region', { name: "Visits and clock-ins don't match" })).toBeNull());
    });

    it('shows the server message when a dismissal fails and keeps the card', async () => {
      mismatches.mockResolvedValue([three[0]]);
      dismissMismatch.mockRejectedValue(new Error('That day has not happened yet.'));
      render(<AttendanceTab />);
      const box = await cards();
      fireEvent.click(within(box).getByRole('button', { name: 'Dismiss' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dismiss' }));
      expect(await screen.findByText('That day has not happened yet.')).toBeTruthy();
      expect(within(box).getByText('3 visits logged, no clock-in.')).toBeTruthy();
    });

    it('dismissing one card leaves the others', async () => {
      mismatches.mockResolvedValue(three);
      render(<AttendanceTab />);
      const box = await cards();
      fireEvent.click(within(box).getAllByRole('button', { name: 'Dismiss' })[0]);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dismiss' }));
      await waitFor(() => expect(within(box).queryByText('3 visits logged, no clock-in.')).toBeNull());
      expect(within(box).getByText(/1 appointment attended/)).toBeTruthy();
      expect(within(box).getByText(/Clocked in 7h 30m/)).toBeTruthy();
    });

    it('an older load resolving after a dismiss does not bring the card back', async () => {
      let slow: (v: AttendanceMismatch[]) => void = () => undefined;
      mismatches.mockReturnValueOnce(new Promise((r) => (slow = r)));
      mismatches.mockResolvedValue([three[0], three[1]]);
      render(<AttendanceTab />);
      // A refresh (focus) starts a newer load that resolves first.
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
      const box = await cards();
      fireEvent.click(within(box).getAllByRole('button', { name: 'Dismiss' })[0]);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dismiss' }));
      await waitFor(() => expect(dismissMismatch).toHaveBeenCalled());
      // The very first (older) load now answers with everything, dismissed card included.
      await act(async () => slow(three));
      expect(screen.queryByText('3 visits logged, no clock-in.')).toBeNull();
      expect(screen.queryByText(/Clocked in 7h 30m/)).toBeNull();
      expect(screen.getByText(/1 appointment attended/)).toBeTruthy();
    });

    it('Fix times still opens when the session is older than the loaded week', async () => {
      mismatches.mockResolvedValue([three[2]]);
      render(<AttendanceTab />);
      const box = await cards();
      fireEvent.click(within(box).getByRole('button', { name: 'Fix times' }));
      expect(screen.getByText('FIX SHEET fix s-a')).toBeTruthy();
    });

    it('is hidden when there is nothing to check', async () => {
      render(<AttendanceTab />);
      await screen.findByRole('button', { name: '1 in' });
      expect(screen.queryByRole('region', { name: "Visits and clock-ins don't match" })).toBeNull();
      expect(screen.queryByText("Couldn't load checks.")).toBeNull();
    });

    it('a failed load leaves the rest of the tab alone', async () => {
      mismatches.mockRejectedValue(new Error('boom'));
      requestsOpen.mockResolvedValue([request()]);
      render(<AttendanceTab />);
      expect(await screen.findByRole('region', { name: 'Requests waiting' })).toBeTruthy();
      expect(screen.getByRole('button', { name: '1 in' })).toBeTruthy();
      expect(await screen.findByText("Couldn't load checks.")).toBeTruthy();
    });

    it('a manager sees Fix times, Add and Dismiss disabled on their own row (the server refuses a check about yourself)', async () => {
      perms.mockReturnValue({ isAdmin: false, canManageHr: true });
      mismatches.mockResolvedValue([mm({ kind: 'visit_no_clock', therapistId: 'm', name: 'Manager Mo' }, { visits: 1 })]);
      render(<AttendanceTab />);
      const box = await cards();
      expect((within(box).getByRole('button', { name: 'Add a missing session' }) as HTMLButtonElement).disabled).toBe(true);
      expect((within(box).getByRole('button', { name: 'Dismiss' }) as HTMLButtonElement).disabled).toBe(true);
      expect(within(box).getByText('Ask an admin')).toBeTruthy();
    });
  });

  describe('comp-off to review', () => {
    const review = (o = {}) => ({ creditId: 'k1', kind: 'therapist' as const, personId: 'a', name: 'Sama', workDate: '2026-12-20', amount: 1, remaining: 1, startedAt: '2026-12-20T03:30:00Z', endedAt: '2026-12-20T09:30:00Z', ...o });
    const box = () => screen.findByRole('region', { name: 'Comp-off to review' }) as Promise<HTMLElement>;

    it('lists a credit whose day was changed, and Keep / Revoke send its id and remove the card', async () => {
      compReviewList.mockResolvedValue([review(), review({ creditId: 'k2', name: 'Kiran', personId: 'b' })]);
      render(<AttendanceTab />);
      const b = await box();
      expect(within(b).getByText('Comp-off to review (2)')).toBeTruthy();
      fireEvent.click(within(b).getAllByRole('button', { name: 'Keep' })[0]);
      await waitFor(() => expect(compKeep).toHaveBeenCalledWith('k1'));
      await waitFor(() => expect(within(b).getByText('Comp-off to review (1)')).toBeTruthy());
      fireEvent.click(within(b).getByRole('button', { name: 'Revoke' }));
      await waitFor(() => expect(compRevoke).toHaveBeenCalledWith('k2'));
    });

    it('Revoke is off once part of the credit is used on leave, and a refusal shows on the card', async () => {
      compReviewList.mockResolvedValue([review({ remaining: 0.5 })]);
      render(<AttendanceTab />);
      const b = await box();
      expect((within(b).getByRole('button', { name: 'Revoke' }) as HTMLButtonElement).disabled).toBe(true);
      expect(within(b).getByText(/already used on leave/)).toBeTruthy();
    });

    it('shows the server message when Keep is refused', async () => {
      compReviewList.mockResolvedValue([review()]);
      compKeep.mockRejectedValue(new Error('Ask an admin to change your own comp-off.'));
      render(<AttendanceTab />);
      fireEvent.click(within(await box()).getByRole('button', { name: 'Keep' }));
      expect(await screen.findByText('Ask an admin to change your own comp-off.')).toBeTruthy();
    });
  });

  describe('comp-off waiting', () => {
    const cand = (o: Partial<CompOffCandidate> = {}): CompOffCandidate => ({
      sessionId: 'cs-a', kind: 'therapist', personId: 'a', name: 'Sama', workDate: '2026-12-20', hours: 5 + 10 / 60,
      startedAt: '2026-12-20T03:30:00Z', endedAt: '2026-12-20T08:40:00Z', ...o,
    });
    const box = () => screen.findByRole('region', { name: 'Comp-off waiting' }) as Promise<HTMLElement>;

    it('shows the day, hours and times, and is hidden when empty', async () => {
      render(<AttendanceTab />);
      await screen.findByRole('button', { name: '1 in' });
      expect(screen.queryByRole('region', { name: 'Comp-off waiting' })).toBeNull();
      expect(screen.queryByText("Couldn't load comp-off.")).toBeNull();
      cleanup();
      compCandidates.mockResolvedValue([cand()]);
      render(<AttendanceTab />);
      const b = await box();
      expect(within(b).getByText('Comp-off waiting (1)')).toBeTruthy();
      const li = within(b).getAllByRole('listitem')[0].textContent ?? '';
      expect(li).toContain('Sun 20 Dec');
      expect(li).toContain('5h 10m');
      expect(li).toContain('9:00 AM-2:10 PM');
    });

    it('Half day and Full day send the exact args and remove only that card', async () => {
      compCandidates.mockResolvedValue([cand(), cand({ sessionId: 'cs-b', personId: 'b', name: 'Kiran' })]);
      render(<AttendanceTab />);
      let b = await box();
      const first = within(b).getAllByRole('listitem')[0];
      fireEvent.click(within(first).getByRole('button', { name: 'Half day' }));
      await waitFor(() => expect(compDecide).toHaveBeenCalledWith('cs-a', true, 0.5, ''));
      await waitFor(() => expect(within(b).getAllByRole('listitem')).toHaveLength(1));
      expect(within(b).getByText('Kiran')).toBeTruthy();
      fireEvent.click(within(b).getByRole('button', { name: 'Full day' }));
      await waitFor(() => expect(compDecide).toHaveBeenLastCalledWith('cs-b', true, 1, ''));
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Comp-off waiting' })).toBeNull());
      b = document.body;
      expect(b.textContent).not.toContain('Comp-off waiting');
    });

    it('Decline asks for a note and sends it with a null amount', async () => {
      compCandidates.mockResolvedValue([cand()]);
      render(<AttendanceTab />);
      const b = await box();
      fireEvent.click(within(b).getByRole('button', { name: 'Decline' }));
      fireEvent.change(await screen.findByLabelText('Note (optional)'), { target: { value: 'Was not asked to come in' } });
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline' }));
      await waitFor(() => expect(compDecide).toHaveBeenCalledWith('cs-a', false, null, 'Was not asked to come in'));
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Comp-off waiting' })).toBeNull());
    });

    it('a server refusal shows on that card and keeps it', async () => {
      compCandidates.mockResolvedValue([cand()]);
      compDecide.mockRejectedValue(new Error('Choose half a day or a full day.'));
      render(<AttendanceTab />);
      const b = await box();
      fireEvent.click(within(b).getByRole('button', { name: 'Full day' }));
      expect(await within(b).findByText('Choose half a day or a full day.')).toBeTruthy();
      expect(within(b).getAllByRole('listitem')).toHaveLength(1);
    });

    it('"already decided" drops that card and reads again', async () => {
      compCandidates.mockResolvedValueOnce([cand(), cand({ sessionId: 'cs-b', personId: 'b', name: 'Kiran' })]).mockResolvedValue([cand({ sessionId: 'cs-b', personId: 'b', name: 'Kiran' })]);
      compDecide.mockRejectedValue(new Error('This day has already been decided.'));
      render(<AttendanceTab />);
      const b = await box();
      fireEvent.click(within(within(b).getAllByRole('listitem')[0]).getByRole('button', { name: 'Full day' }));
      await waitFor(() => expect(within(b).getAllByRole('listitem')).toHaveLength(1));
      expect(within(b).getByText('Kiran')).toBeTruthy();
      expect(within(b).queryByText('This day has already been decided.')).toBeNull();
      await waitFor(() => expect(compCandidates.mock.calls.length).toBeGreaterThan(1));
    });

    it('a slow older response arriving after a decision does not bring the card back', async () => {
      compCandidates.mockResolvedValueOnce([cand()]);
      render(<AttendanceTab />);
      const b = await box();
      let release: (v: CompOffCandidate[]) => void = () => {};
      compCandidates.mockReturnValueOnce(new Promise<CompOffCandidate[]>((r) => (release = r)));
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await waitFor(() => expect(compCandidates).toHaveBeenCalledTimes(2));
      fireEvent.click(within(b).getByRole('button', { name: 'Half day' }));
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Comp-off waiting' })).toBeNull());
      await act(async () => {
        release([cand()]);
      });
      expect(screen.queryByRole('region', { name: 'Comp-off waiting' })).toBeNull();
    });

    it('an admin keeps the pills enabled on their own row', async () => {
      compCandidates.mockResolvedValue([cand({ sessionId: 'cs-m', personId: 'm', name: 'Manager Mo' })]);
      render(<AttendanceTab />);
      const b = await box();
      for (const n of ['Half day', 'Full day', 'Decline']) expect((within(b).getByRole('button', { name: n }) as HTMLButtonElement).disabled).toBe(false);
      expect(within(b).queryByText('Ask an admin')).toBeNull();
    });

    it('a manager sees the pills disabled on their own row', async () => {
      perms.mockReturnValue({ isAdmin: false, canManageHr: true });
      compCandidates.mockResolvedValue([cand({ sessionId: 'cs-m', personId: 'm', name: 'Manager Mo' })]);
      render(<AttendanceTab />);
      const b = await box();
      for (const n of ['Half day', 'Full day', 'Decline']) expect((within(b).getByRole('button', { name: n }) as HTMLButtonElement).disabled).toBe(true);
      expect(within(b).getByText('Ask an admin')).toBeTruthy();
    });

    it('a failed load says so and leaves the rest of the tab alone', async () => {
      compCandidates.mockRejectedValue(new Error('boom'));
      requestsOpen.mockResolvedValue([request()]);
      render(<AttendanceTab />);
      expect(await screen.findByRole('region', { name: 'Requests waiting' })).toBeTruthy();
      expect(await screen.findByText("Couldn't load comp-off.")).toBeTruthy();
      expect(screen.getByRole('button', { name: '1 in' })).toBeTruthy();
    });
  });
});
