// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { LeaveRequest } from '@/domain/leave';

const list = vi.fn();
const recount = vi.fn();
const decide = vi.fn();
const shorten = vi.fn();
const balances = vi.fn();
const setLimits = vi.fn();
const download = vi.fn();
vi.mock('@/features/team/attendance/csv', async (orig) => ({ ...(await orig<typeof import('@/features/team/attendance/csv')>()), downloadCsv: (...a: unknown[]) => download(...a) }));
const section = (name: string) => screen.findByRole('region', { name });
const appointments = vi.fn();

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => appointments() }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', phone: null }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'admin-user' } } }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canManageHr: true, isAdmin: admin }) }));
vi.mock('@/domain/clinicRegion', () => ({ clinicCountryCode: () => '+91', clinicToday: () => '2026-12-17', clinicTimezone: () => 'Asia/Kolkata' }));
vi.mock('./useLeavePeople', () => ({
  useLeavePeople: () => [
    { key: 't:t1', label: 'Asha', therapistId: 't1', userId: 'u1', workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false },
    { key: 't:t2', label: 'Ben', therapistId: 't2', userId: 'u2', workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false },
  ],
}));
vi.mock('@/services', () => ({ repos: { appointments: { listByClinic: vi.fn() } } }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => list(...a), decide: (...a: unknown[]) => decide(...a), cancel: vi.fn(), balances: (...a: unknown[]) => balances(...a), setLimits: (...a: unknown[]) => setLimits(...a), limits: vi.fn().mockResolvedValue({ casual: 12, sick: 6, earned: 0 }), shorten: (...a: unknown[]) => shorten(...a), recount: (...a: unknown[]) => recount(...a) } }));
let phone = false;
let admin = true;
vi.mock('@/features/schedule/useIsPhone', () => ({ useIsPhone: () => phone }));
vi.mock('./LeaveSheet', () => ({ LeaveSheet: () => null }));
vi.mock('./calendar/LeaveCalendar', () => ({
  LeaveCalendar: ({ layout, actions }: { layout: string; actions: React.ReactNode }) => (
    <div>
      <p>CALENDAR {layout}</p>
      {actions}
    </div>
  ),
}));

import { TeamLeavePage } from './TeamLeavePage';

const base: LeaveRequest = {
  id: 'r1', clinicId: 'c1', therapistId: 't1', staffId: null, leaveType: 'casual', startDate: '2026-12-21', endDate: '2026-12-21',
  days: 1, dayList: [{ date: '2026-12-21', part: 'full' }], reason: 'Sick', status: 'pending', requestedBy: 'u1', decidedBy: null, decidedAt: null, createdAt: '2026-12-17T00:00:00Z', updatedAt: '2026-12-17T01:02:03.456789+00:00',
};

beforeEach(() => {
  // Most checks are on the phone's list; the calendar has its own tests.
  phone = true;
  list.mockReset();
  decide.mockReset();
  decide.mockResolvedValue(undefined);
  window.localStorage.clear();
  recount.mockReset();
  recount.mockResolvedValue(undefined);
  admin = true;
  balances.mockReset();
  balances.mockResolvedValue([]);
  setLimits.mockReset();
  setLimits.mockResolvedValue(undefined);
  download.mockReset();
  shorten.mockReset();
  shorten.mockResolvedValue(undefined);
  appointments.mockReset();
  appointments.mockReturnValue([]);
});
afterEach(cleanup);

describe('TeamLeavePage', () => {
  it('says so when there is no leave at all, and when none is coming up', async () => {
    list.mockResolvedValueOnce([]);
    const first = render(<TeamLeavePage />);
    await screen.findByText(/^No leave yet\./);
    first.unmount();
    list.mockResolvedValue([{ ...base, status: 'approved', startDate: '2026-12-01', endDate: '2026-12-01', dayList: [{ date: '2026-12-01', part: 'full' }] }]);
    render(<TeamLeavePage />);
    expect((await screen.findAllByText('No leave coming up.')).length).toBeGreaterThan(0);
    // Leave that is over is in the history card, in view without opening anything.
    expect(within(await section('December')).getByText('Asha')).toBeTruthy();
    expect(screen.queryByText('Earlier')).toBeNull();
    expect(screen.queryByText('To approve')).toBeNull();
  });

  it('shows the short type and the reason separately', async () => {
    list.mockResolvedValue([base]);
    render(<TeamLeavePage />);
    expect((await screen.findAllByText('Casual (CL)')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sick').length).toBeGreaterThan(0);
  });

  it('marks a request the shared desk asked for, so the approver sees where it came from', async () => {
    list.mockResolvedValue([{ ...base, askedAtDesk: true }]);
    render(<TeamLeavePage />);
    expect((await screen.findAllByText('Asked at the desk')).length).toBeGreaterThan(0);
  });

  it('shows nothing extra for a request made by the person', async () => {
    list.mockResolvedValue([base]);
    render(<TeamLeavePage />);
    await screen.findAllByText('Casual (CL)');
    expect(screen.queryByText('Asked at the desk')).toBeNull();
  });

  it('puts a waiting request first, then who is away today, then later leave', async () => {
    list.mockResolvedValue([
      { ...base, id: 'later', therapistId: 't2', status: 'approved', startDate: '2026-12-28', endDate: '2026-12-28', dayList: [{ date: '2026-12-28', part: 'full' }] },
      { ...base, id: 'today', therapistId: 't2', status: 'approved', startDate: '2026-12-17', endDate: '2026-12-17', dayList: [{ date: '2026-12-17', part: 'full' }] },
      { ...base, id: 'wait', startDate: '2027-01-12', endDate: '2027-01-12', dayList: [{ date: '2027-01-12', part: 'full' }] },
    ]);
    render(<TeamLeavePage />);
    await section('Away today');
    const groups = screen.getAllByRole('region').filter((g) => g.getAttribute('aria-label') !== 'Leave balances').map((g) => [g.getAttribute('aria-label'), g.querySelectorAll('li').length]);
    expect(groups).toEqual([['To approve', 1], ['Away today', 1], ['Coming up', 1]]);
  });

  it('declines with an optional note', async () => {
    list.mockResolvedValue([base]);
    render(<TeamLeavePage />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Decline' }))[0]);
    fireEvent.change(screen.getAllByLabelText(/A note for Asha/)[0], { target: { value: 'Clinic is short that week' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Decline leave' })[0]);
    await waitFor(() => expect(decide).toHaveBeenCalledWith('r1', false, 'Clinic is short that week', '2026-12-17T01:02:03.456789+00:00'));
  });

  it('warns when someone else is already away on those days', async () => {
    list.mockResolvedValue([base, { ...base, id: 'r2', therapistId: 't2', status: 'approved', reason: null }]);
    render(<TeamLeavePage />);
    expect((await screen.findAllByText(/Also away: Ben/)).length).toBeGreaterThan(0);
  });

  it('counts the booked appointments to move on an approved leave', async () => {
    list.mockResolvedValue([{ ...base, status: 'approved' }]);
    appointments.mockReturnValue([{ id: 'a1', therapistId: 't1', status: 'confirmed', visitId: null, patientName: 'Pat', patientPhone: null, scheduledAt: '2026-12-21T10:00:00+05:30' }]);
    render(<TeamLeavePage />);
    fireEvent.click((await screen.findAllByRole('button', { name: '1 to move' }))[0]);
    expect(screen.getAllByText(/These stay booked until you move them/).length).toBeGreaterThan(0);
  });

  it('a half day lists only the appointments in that half, read in the clinic\'s zone', async () => {
    const appt = (id: string, at: string) => ({ id, therapistId: 't1', status: 'confirmed', visitId: null, patientName: id, patientPhone: null, scheduledAt: at });
    appointments.mockReturnValue([
      appt('morning', '2026-12-21T10:00:00+05:30'),
      appt('afternoon', '2026-12-21T15:00:00+05:30'),
      appt('other-day', '2026-12-22T10:00:00+05:30'),
      // 00:30 on the 21st in the clinic is still the 20th in UTC: the clinic day decides, not the device's
      appt('clinic-midnight', '2026-12-20T19:00:00Z'),
    ]);
    list.mockResolvedValue([{ ...base, status: 'approved', dayList: [{ date: '2026-12-21', part: 'am' }] }]);
    const { unmount } = render(<TeamLeavePage />);
    fireEvent.click((await screen.findAllByRole('button', { name: '2 to move' }))[0]); // morning + 00:30
    expect(screen.getAllByText(/morning/).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/afternoon/)).toHaveLength(0);
    unmount();
    list.mockResolvedValue([{ ...base, status: 'approved', dayList: [{ date: '2026-12-21', part: 'pm' }] }]);
    render(<TeamLeavePage />);
    fireEvent.click((await screen.findAllByRole('button', { name: '1 to move' }))[0]);
    expect(screen.getAllByText(/afternoon/).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/morning/)).toHaveLength(0);
  });

  it('opens the row menu as a floating list with Shorten and Cancel', async () => {
    list.mockResolvedValue([{ ...base, status: 'approved', endDate: '2026-12-22', dayList: [{ date: '2026-12-21', part: 'full' }, { date: '2026-12-22', part: 'full' }] }]);
    render(<TeamLeavePage />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'More actions' }))[0]);
    const menu = screen.getByRole('menu');
    expect(menu.className).toContain('fixed');
    expect(screen.getByRole('menuitem', { name: 'Shorten leave' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Cancel leave' })).toBeTruthy();
  });

  it('approving sends the request as it was loaded, so a stale approval is refused by the server', async () => {
    list.mockResolvedValue([base]);
    render(<TeamLeavePage />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Approve' }))[0]);
    await waitFor(() => expect(decide).toHaveBeenCalledWith('r1', true, undefined, '2026-12-17T01:02:03.456789+00:00'));
  });

  it('leave that has started is ended early with a date (no Cancel), from yesterday at the earliest', async () => {
    list.mockResolvedValue([{ ...base, status: 'approved', startDate: '2026-12-15', endDate: '2026-12-20', dayList: [{ date: '2026-12-15', part: 'full' }, { date: '2026-12-20', part: 'full' }] }]);
    render(<TeamLeavePage />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'More actions' }))[0]);
    expect(screen.queryByRole('menuitem', { name: 'Cancel leave' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Shorten leave' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'End leave early' }));
    const input = screen.getAllByLabelText(/Last day of leave for Asha/)[0] as HTMLInputElement;
    expect(input.min).toBe('2026-12-16');
    expect(input.max).toBe('2026-12-19');
    fireEvent.change(input, { target: { value: '2026-12-16' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'End leave' })[0]);
    await waitFor(() => expect(shorten).toHaveBeenCalledWith('r1', '2026-12-16'));
  });

  it('leave that has not started can still be shortened or cancelled', async () => {
    list.mockResolvedValue([{ ...base, status: 'approved', startDate: '2026-12-18', endDate: '2026-12-19', dayList: [{ date: '2026-12-18', part: 'full' }, { date: '2026-12-19', part: 'full' }] }]);
    render(<TeamLeavePage />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'More actions' }))[0]);
    expect(screen.getByRole('menuitem', { name: 'Cancel leave' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'End leave early' })).toBeNull();
  });
});

describe('Month and By person, and the phone’s list', () => {
  it('starts on Month, switches to People, and remembers the choice on this device', () => {
    phone = false;
    list.mockResolvedValue([]);
    const { unmount } = render(<TeamLeavePage />);
    expect(screen.getByText('CALENDAR month')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Leave view' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Month', 'By person']);
    fireEvent.click(screen.getByRole('button', { name: 'By person' }));
    expect(screen.getByText('CALENDAR person')).toBeTruthy();
    expect(window.localStorage.getItem('thera.leave.view')).toBe('people');
    unmount();
    render(<TeamLeavePage />);
    expect(screen.getByRole('button', { name: 'By person', pressed: true })).toBeTruthy();
  });
  it('the older saved choices "list" and "calendar" open Month', () => {
    phone = false;
    list.mockResolvedValue([]);
    for (const old of ['list', 'calendar']) {
      window.localStorage.setItem('thera.leave.view', old);
      const { unmount } = render(<TeamLeavePage />);
      expect(screen.getByText('CALENDAR month')).toBeTruthy();
      unmount();
    }
  });
  it('Leave history lists what is over or was not approved by month, latest first, and labels only what was not approved', async () => {
    phone = false;
    const one = (id: string, date: string, o: Partial<LeaveRequest>) => ({ ...base, id, startDate: date, endDate: date, dayList: [{ date, part: 'full' as const }], ...o });
    list.mockResolvedValue([
      one('old', '2026-11-03', { status: 'approved', reason: 'Wedding' }),
      one('no', '2026-12-29', { status: 'rejected', reason: 'Trip', decisionNote: 'Two others are away', therapistId: 't2' }),
      one('next', '2026-12-30', { status: 'approved', reason: 'Still to come' }),
    ]);
    render(<TeamLeavePage />);
    await section('December');
    const items = screen.getAllByRole('list', { name: /^Leave in/ }).flatMap((l) => within(l).getAllByRole('listitem'));
    expect(items).toHaveLength(2);
    expect(screen.getAllByRole('list', { name: /^Leave in/ }).map((l) => l.getAttribute('aria-label'))).toEqual(['Leave in December', 'Leave in November']);
    expect(items[0].textContent).toContain('Not approved');
    expect(items[1].textContent).not.toContain('Approved');
    expect(items[0].textContent).toContain('Ben');
    expect(items[0].textContent).toContain('Note: Two others are away');
    expect(items[1].textContent).toContain('Wedding');
    // Nothing is in a ⋯ menu any more; Export has all leave, not only what is listed.
    expect(screen.queryByRole('button', { name: /More/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(download.mock.calls[0][1]).toContain('Still to come');
  });
  it('history shows six, then more, and names the year of an older month', async () => {
    phone = false;
    list.mockResolvedValue(Array.from({ length: 9 }, (_, i) => ({ ...base, id: `p${i}`, status: 'approved', startDate: `2025-11-1${i}`, endDate: `2025-11-1${i}`, dayList: [{ date: `2025-11-1${i}`, part: 'full' }] })));
    render(<TeamLeavePage />);
    const past = await screen.findByRole('list', { name: 'Leave in November 2025' });
    expect(within(past).getAllByRole('listitem')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(within(past).getAllByRole('listitem')).toHaveLength(9);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });
  it('leave that cannot be read is never shown as no past leave', async () => {
    phone = false;
    list.mockRejectedValue(new Error('offline'));
    render(<TeamLeavePage />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('No past leave yet.')).toBeNull();
    expect(screen.getByText(/Balances couldn’t be read/)).toBeTruthy();
  });
  it('Leave balances shows what each person has left, and an admin sets the yearly days there', async () => {
    phone = false;
    balances.mockResolvedValue([{ therapistId: 't1', staffId: null, leaveType: 'casual', entitled: 12, used: 3, pending: 1 }]);
    list.mockResolvedValue([]);
    const first = render(<TeamLeavePage />);
    const cards = within(await screen.findByRole('list', { name: 'Days left' })).getAllByRole('button');
    // Ben has nothing tracked, so has no card; types nobody has are left out.
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toContain('Asha');
    expect(cards[0].textContent).toContain('8 of 12 Casual');
    expect(cards[0].textContent).toContain('1 casual day to approve');
    expect(cards[0].textContent).not.toContain('Sick');
    fireEvent.click(screen.getByRole('button', { name: 'Yearly days' }));
    fireEvent.change(await screen.findByLabelText(/Casual/), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save yearly days' }));
    await waitFor(() => expect(setLimits).toHaveBeenCalledWith('c1', { casual: 10, sick: 6, earned: 0 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(balances).toHaveBeenCalledTimes(2);
    first.unmount();
    admin = false;
    render(<TeamLeavePage />);
    await screen.findByRole('list', { name: 'Days left' });
    expect(screen.queryByRole('button', { name: 'Yearly days' })).toBeNull();
  });
  it('pressing a balance card shows only that person’s leave with their total for the year, and Export follows it', async () => {
    phone = false;
    balances.mockResolvedValue(['t1', 't2'].map((therapistId) => ({ therapistId, staffId: null, leaveType: 'casual', entitled: 12, used: 1.5, pending: 0 })));
    const one = (id: string, date: string, o: Partial<LeaveRequest>) => ({ ...base, id, status: 'approved' as const, startDate: date, endDate: date, dayList: [{ date, part: 'full' as const }], ...o });
    list.mockResolvedValue([
      one('a', '2026-11-03', { reason: 'Wedding' }),
      one('half', '2026-12-28', { reason: 'Booked', days: 0.5, dayList: [{ date: '2026-12-28', part: 'am' }] }),
      one('lastYear', '2025-11-03', { reason: 'Long ago' }),
      one('no', '2026-10-06', { status: 'rejected', reason: 'Refused' }),
      one('b', '2026-11-04', { therapistId: 't2', reason: 'Exam' }),
      one('gone', '2026-09-04', { therapistId: 'x', personName: 'Reception' }),
    ]);
    render(<TeamLeavePage />);
    const card = within(await screen.findByRole('list', { name: 'Days left' })).getByRole('button', { name: /Asha/ });
    fireEvent.click(card);
    expect(card.getAttribute('aria-pressed')).toBe('true');
    // 1 taken + ½ booked; last year's and the refused one are listed but not counted.
    expect(screen.getByText(/taken or booked in 2026/).textContent).toBe('Asha, taken or booked in 2026: casual 1½');
    expect(screen.getByText(/Long ago/)).toBeTruthy();
    expect(screen.queryByText(/Exam/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(download.mock.calls[0][1]).toContain('Booked');
    expect(download.mock.calls[0][1]).not.toContain('Exam');
    // The same choice from the history's own list, which also has people no longer on the roster.
    const who = screen.getByLabelText('Whose leave') as HTMLSelectElement;
    expect(who.value).toBe('t:t1');
    expect([...who.options].map((o) => o.text)).toEqual(['Everyone', 'Asha', 'Ben', 'Reception']);
    fireEvent.change(who, { target: { value: 't:t2' } });
    expect(card.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText(/Exam/)).toBeTruthy();
    fireEvent.click(card);
    fireEvent.click(card);
    expect(who.value).toBe('');
    expect(screen.getByText(/Exam/)).toBeTruthy();
  });
  it('balances that could not be read say so, not that nothing is tracked', async () => {
    phone = false;
    list.mockResolvedValue([]);
    balances.mockRejectedValue(new Error('offline'));
    render(<TeamLeavePage />);
    expect(await screen.findByText(/Balances couldn’t be read/)).toBeTruthy();
    expect(screen.queryByText(/nothing is tracked/)).toBeNull();
  });
  it('a phone always shows the list, with no switch, and keeps the saved choice', async () => {
    window.localStorage.setItem('thera.leave.view', 'month');
    list.mockResolvedValue([base]);
    render(<TeamLeavePage />);
    expect((await screen.findAllByText('Asha')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/CALENDAR/)).toBeNull();
    expect(screen.queryByRole('group', { name: 'Leave view' })).toBeNull();
    expect(window.localStorage.getItem('thera.leave.view')).toBe('month');
  });
  it('a phone has the same balances and history under its list, with Export in the history', async () => {
    list.mockResolvedValue([{ ...base, status: 'approved' }]);
    render(<TeamLeavePage />);
    await screen.findAllByText('Asha');
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(download).toHaveBeenCalled();
    expect(screen.getByText('Leave history')).toBeTruthy();
    expect(screen.getByText('Leave balances')).toBeTruthy();
  });
  it('leave of someone no longer on the roster shows their name', async () => {
    list.mockResolvedValue([{ ...base, therapistId: 'gone', personName: 'Reception', status: 'approved' }]);
    render(<TeamLeavePage />);
    expect((await screen.findAllByText('Reception')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Someone')).toBeNull();
  });
  it('leave that no longer matches the shift says so, and Recount saves the days the current hours give', async () => {
    // Asked for Mon 21 – Wed 23 Dec when Tuesday was a day off; Asha now works every day.
    list.mockResolvedValue([{ ...base, status: 'approved', endDate: '2026-12-23', days: 2, dayList: [{ date: '2026-12-21', part: 'full' }, { date: '2026-12-23', part: 'full' }] }]);
    render(<TeamLeavePage />);
    expect((await screen.findAllByText('No longer matches the shift')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Recount' })[0]);
    await waitFor(() =>
      expect(recount).toHaveBeenCalledWith('r1', [{ date: '2026-12-21', part: 'full' }, { date: '2026-12-22', part: 'full' }, { date: '2026-12-23', part: 'full' }], base.updatedAt)
    );
  });
  it('a leave that matches the shift has no note', async () => {
    list.mockResolvedValue([{ ...base, status: 'approved' }]);
    render(<TeamLeavePage />);
    await screen.findAllByText('Asha');
    expect(screen.queryByText('No longer matches the shift')).toBeNull();
  });
});
