// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { LeaveRequest } from '@/domain/leave';

const list = vi.fn();
const recount = vi.fn();
const decide = vi.fn();
const shorten = vi.fn();
const appointments = vi.fn();

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => appointments() }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', phone: null }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'admin-user' } } }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canManageHr: true, isAdmin: true }) }));
vi.mock('@/domain/clinicRegion', () => ({ clinicCountryCode: () => '+91', clinicToday: () => '2026-12-17', clinicTimezone: () => 'Asia/Kolkata' }));
vi.mock('./useLeavePeople', () => ({
  useLeavePeople: () => [
    { key: 't:t1', label: 'Asha', therapistId: 't1', userId: 'u1', workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false },
    { key: 't:t2', label: 'Ben', therapistId: 't2', userId: 'u2', workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false },
  ],
}));
vi.mock('@/services', () => ({ repos: { appointments: { listByClinic: vi.fn() } } }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => list(...a), decide: (...a: unknown[]) => decide(...a), cancel: vi.fn(), balances: vi.fn().mockResolvedValue([]), limits: vi.fn().mockResolvedValue({ casual: 12, sick: 6, earned: 0 }), shorten: (...a: unknown[]) => shorten(...a), recount: (...a: unknown[]) => recount(...a) } }));
let phone = false;
vi.mock('@/features/schedule/useIsPhone', () => ({ useIsPhone: () => phone }));
vi.mock('./LeaveSheet', () => ({ LeaveSheet: () => null }));
vi.mock('./calendar/LeaveCalendar', () => ({
  LeaveCalendar: ({ layout, actions }: { layout: string; actions: (menu: { label: string; onSelect: () => void }[]) => React.ReactNode }) => (
    <div>
      <p>CALENDAR {layout}</p>
      {actions([{ label: 'Show therapists only', onSelect: () => undefined }])}
    </div>
  ),
}));

import { TeamLeavePage } from './TeamLeavePage';

const base: LeaveRequest = {
  id: 'r1', clinicId: 'c1', therapistId: 't1', staffId: null, leaveType: 'casual', startDate: '2026-12-21', endDate: '2026-12-21',
  days: 1, dayList: [{ date: '2026-12-21', part: 'full' }], reason: 'Sick', status: 'pending', requestedBy: 'u1', decidedBy: null, decidedAt: null, createdAt: '2026-12-17T00:00:00Z', updatedAt: '2026-12-17T01:02:03.456789+00:00',
};

beforeEach(() => {
  phone = false;
  list.mockReset();
  decide.mockReset();
  decide.mockResolvedValue(undefined);
  // Most checks are on the List view (Month is the first-time default).
  window.localStorage.setItem('thera.leave.view', 'list');
  recount.mockReset();
  recount.mockResolvedValue(undefined);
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
    // Earlier leave is a group of the same table, in view without opening anything.
    expect(within(screen.getByRole('table')).getByText('Earlier')).toBeTruthy();
    expect(within(screen.getByRole('table')).getByText('Approved')).toBeTruthy();
    expect(screen.queryByText('To approve')).toBeNull();
  });

  it('shows the short type and the reason separately', async () => {
    list.mockResolvedValue([base]);
    render(<TeamLeavePage />);
    // Table (tablet up) and card (phone) both render in tests.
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
    await screen.findAllByText('Away today');
    const table = screen.getByRole('table');
    const groups = [...table.querySelectorAll('tbody')].map((g) => [g.querySelector('th')?.textContent, g.querySelectorAll('tr[id]').length]);
    expect(groups).toEqual([['To approve', 1], ['Away today', 1], ['Coming up', 1]]);
  });

  it('with Approvals open beside, a waiting request is answered there: its row only says so', async () => {
    list.mockResolvedValue([base]);
    render(<TeamLeavePage approvalsBeside />);
    await screen.findAllByText('Casual (CL)');
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.getAllByText('To approve').length).toBeGreaterThan(2);
  });

  it('earlier leave shows eight, then all', async () => {
    list.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({ ...base, id: `p${i}`, status: 'approved', startDate: `2026-11-${10 + i}`, endDate: `2026-11-${10 + i}`, dayList: [{ date: `2026-11-${10 + i}`, part: 'full' }] })));
    render(<TeamLeavePage />);
    const table = await screen.findByRole('table');
    expect(table.querySelectorAll('tr[id]')).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 10' }));
    expect(table.querySelectorAll('tr[id]')).toHaveLength(10);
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

  it('opens the row menu as a floating list (not clipped by the table) with Shorten and Cancel', async () => {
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

describe('Month, People and List', () => {
  it('starts on Month, switches, and remembers the choice on this device', async () => {
    window.localStorage.removeItem('thera.leave.view');
    list.mockResolvedValue([]);
    const { unmount } = render(<TeamLeavePage />);
    expect(screen.getByText('CALENDAR month')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Month', pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'People' }));
    expect(screen.getByText('CALENDAR person')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.queryByText(/CALENDAR/)).toBeNull();
    expect(window.localStorage.getItem('thera.leave.view')).toBe('list');
    unmount();
    render(<TeamLeavePage />);
    expect(screen.getByRole('button', { name: 'List', pressed: true })).toBeTruthy();
    await screen.findByText(/^No leave yet\./);
  });
  it('the older saved choice "calendar" opens Month', () => {
    window.localStorage.setItem('thera.leave.view', 'calendar');
    list.mockResolvedValue([]);
    render(<TeamLeavePage />);
    expect(screen.getByText('CALENDAR month')).toBeTruthy();
  });
  it('a phone always shows the list, with no switch, and keeps the saved choice', async () => {
    phone = true;
    window.localStorage.setItem('thera.leave.view', 'month');
    list.mockResolvedValue([base]);
    render(<TeamLeavePage />);
    expect((await screen.findAllByText('Asha')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/CALENDAR/)).toBeNull();
    expect(screen.queryByRole('group', { name: 'Leave view' })).toBeNull();
    expect(window.localStorage.getItem('thera.leave.view')).toBe('month');
  });
  it('a calendar view adds its own choices to the one ⋯ menu', async () => {
    window.localStorage.setItem('thera.leave.view', 'month');
    list.mockResolvedValue([]);
    render(<TeamLeavePage />);
    fireEvent.click(screen.getByRole('button', { name: 'More leave actions' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Show therapists only', 'Balances']);
  });
  it('Export leave and Balances sit in the menu beside Record leave', async () => {
    list.mockResolvedValue([{ ...base, status: 'approved' }]);
    render(<TeamLeavePage />);
    await screen.findAllByText('Asha');
    expect(screen.queryByRole('button', { name: 'Export leave' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More leave actions' }));
    expect(screen.getByRole('menuitem', { name: 'Export leave' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Balances' })).toBeTruthy();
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
