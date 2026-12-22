// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { leaveService } from '@/services/leaveService';
import type { LeaveRequest } from '@/domain/leave';

const usePeople = vi.fn();

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', phone: null }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ hrOn: true }) }));
vi.mock('@/domain/clinicRegion', () => ({ clinicCountryCode: () => '+91', clinicToday: () => '2026-12-18' }));
vi.mock('./useLeavePeople', () => ({ useLeavePeople: (...a: unknown[]) => usePeople(...a) }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: vi.fn().mockResolvedValue([]), withdraw: vi.fn(), balances: vi.fn().mockResolvedValue([]) } }));
vi.mock('./LeaveSheet', () => ({ LeaveSheet: () => null }));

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
    await screen.findByText('Recorded for you by your manager');
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Change' })).toHaveLength(1);
  });

  it('lets a support-staff login ask for leave and asks for their own staff record', async () => {
    usePeople.mockReturnValue([{ key: 's:s1', label: 'Ramesh', staffId: 's1', userId: 'u1', workingOn: () => [], closedOn: () => false }]);
    render(<MyLeavePage />);
    expect(await screen.findByText('Ask for leave')).toBeTruthy();
    expect(screen.queryByText(/only for therapists/i)).toBeNull();
    expect(usePeople).toHaveBeenCalledWith(expect.anything(), false, { includeOwnStaff: true });
  });

  it('explains when the login is on neither roster', async () => {
    usePeople.mockReturnValue([]);
    render(<MyLeavePage />);
    expect(await screen.findByText(/Ask an admin or manager to record leave for you/)).toBeTruthy();
  });
});
