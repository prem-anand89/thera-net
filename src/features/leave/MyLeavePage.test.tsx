// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { leaveService } from '@/services/leaveService';
import type { LeaveRequest } from '@/domain/leave';

const usePeople = vi.fn();

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', phone: null }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ hrOn: true, isAdmin: false }) }));
vi.mock('@/domain/clinicRegion', () => ({ clinicCountryCode: () => '+91', clinicToday: () => '2026-12-18', clinicTimezone: () => 'UTC' }));
vi.mock('./useLeavePeople', () => ({ useLeavePeople: (...a: unknown[]) => usePeople(...a) }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: vi.fn().mockResolvedValue([]), withdraw: vi.fn(), balances: vi.fn().mockResolvedValue([]) } }));
vi.mock('@/services/compOffService', () => ({ compOffService: { mine: vi.fn().mockResolvedValue({ available: 0, expiringNext: null, credits: [], uses: [] }) } }));
vi.mock('./useTeamLeaveNav', () => ({ LEAVE_CHANGED_EVENT: 'thera:leave-changed' }));
vi.mock('./LeaveSheet', () => ({ LeaveSheet: ({ open, initial }: { open: boolean; initial?: { date: string } | null }) => (open ? <p>SHEET {initial?.date ?? 'no date'}</p> : null) }));

import { MyLeavePage } from './MyLeavePage';

afterEach(cleanup);

const request = (over: Partial<LeaveRequest>): LeaveRequest =>
  ({
    id: 'r1', clinicId: 'c1', therapistId: null, staffId: 's1', leaveType: 'casual', startDate: '2026-12-28', endDate: '2026-12-28', days: 1,
    dayList: [{ date: '2026-12-28', part: 'full' }], reason: null, status: 'approved', requestedBy: 'u1', decidedBy: null, decidedAt: null, createdAt: '2026-12-17T00:00:00Z',
    ...over,
  }) as unknown as LeaveRequest;

describe('MyLeavePage', () => {
  it('offers Withdraw and Change only on leave the person asked for, not leave a manager recorded', async () => {
    usePeople.mockReturnValue([{ key: 's:s1', label: 'Ramesh', staffId: 's1', userId: 'u1', workingOn: () => [], closedOn: () => false }]);
    vi.mocked(leaveService.list).mockResolvedValueOnce([
      request({ id: 'mine', status: 'pending', requestedBy: 'u1' }),
      request({ id: 'theirs', status: 'pending', requestedBy: 'manager-9', startDate: '2026-12-30', endDate: '2026-12-30' }),
    ]);
    render(<MyLeavePage />);
    await screen.findByText(/^Asked for you/);
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Change' })).toHaveLength(1);
  });

  it('lets a support-staff login ask for leave and asks for their own staff record', async () => {
    usePeople.mockReturnValue([{ key: 's:s1', label: 'Ramesh', staffId: 's1', userId: 'u1', workingOn: () => [], closedOn: () => false }]);
    render(<MyLeavePage />);
    expect(await screen.findByText('Ask for leave')).toBeTruthy();
    expect(screen.queryByText(/only for therapists/i)).toBeNull();
    expect(usePeople).toHaveBeenCalledWith(expect.anything(), false, { includeOwnStaff: true, pastHours: true });
  });

  it('explains when the login is on neither roster', async () => {
    usePeople.mockReturnValue([]);
    render(<MyLeavePage />);
    expect(await screen.findByText(/Ask an admin or manager to record leave for you/)).toBeTruthy();
  });

  const weekday = (d: string) => ![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
  const ramesh = { key: 's:s1', label: 'Ramesh', staffId: 's1', userId: 'u1', workingOn: (d: string) => (weekday(d) ? [{ start: 540, end: 1080 }] : []), closedOn: () => false };

  it('shows how far each request has got, with a declined one and its note until its dates pass', async () => {
    usePeople.mockReturnValue([ramesh]);
    vi.mocked(leaveService.list).mockResolvedValueOnce([
      request({ id: 'a', status: 'pending' }),
      request({ id: 'b', status: 'approved', startDate: '2026-12-21', endDate: '2026-12-21', dayList: [{ date: '2026-12-21', part: 'full' }], decidedAt: '2026-12-18T08:00:00Z' }),
      request({ id: 'c', status: 'rejected', startDate: '2026-12-24', endDate: '2026-12-24', dayList: [{ date: '2026-12-24', part: 'full' }], decidedAt: '2026-12-18T08:00:00Z', decisionNote: 'Two others are away' }),
      request({ id: 'd', status: 'approved', startDate: '2026-12-01', endDate: '2026-12-01', dayList: [{ date: '2026-12-01', part: 'full' }] }),
    ]);
    render(<MyLeavePage />);
    const coming = within(await screen.findByRole('region', { name: 'Coming up' }));
    expect(coming.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['21 Dec, 1 day', '24 Dec, 1 day', '28 Dec, 1 day']);
    expect(coming.getByText('Waiting for your manager')).toBeTruthy();
    expect(coming.getByText('Approved 18 Dec')).toBeTruthy();
    expect(coming.getByText('Not approved 18 Dec')).toBeTruthy();
    expect(coming.getByText(/Two others are away/)).toBeTruthy();
    expect(coming.getByText('In 3 days')).toBeTruthy();
    expect(coming.getByText(/back Tue 22 Dec|back Tue, 22 Dec/)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Earlier' })).getByText(/1 Dec/)).toBeTruthy();
  });

  it('the calendar marks leave, and a free working day opens Ask for leave on that date', async () => {
    usePeople.mockReturnValue([ramesh]);
    vi.mocked(leaveService.list).mockResolvedValueOnce([request({ status: 'pending' })]);
    render(<MyLeavePage />);
    expect(await screen.findByRole('img', { name: /^28 December, Casual leave \(CL\), waiting for approval$/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^20 December/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '30 December, ask for leave' }));
    expect(screen.getByText('SHEET 2026-12-30')).toBeTruthy();
  });

  it('shows what is left of each tracked type, with used and waiting days', async () => {
    usePeople.mockReturnValue([ramesh]);
    vi.mocked(leaveService.balances).mockResolvedValueOnce([{ therapistId: null, staffId: 's1', leaveType: 'casual', entitled: 12, used: 1, pending: 2 }]);
    render(<MyLeavePage />);
    const left = await screen.findByRole('list', { name: 'Leave left this year' });
    expect(left.textContent).toContain('9 of 12 days left');
    expect(left.textContent).toContain('1 used, 2 waiting');
  });

  it('does not say there is no leave when it could not be read', async () => {
    usePeople.mockReturnValue([ramesh]);
    vi.mocked(leaveService.list).mockRejectedValueOnce(new Error('nope'));
    render(<MyLeavePage />);
    await screen.findByRole('region', { name: 'Coming up' });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('No leave coming up.')).toBeNull();
  });
});
