// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { LeaveRequest } from '@/domain/leave';

const list = vi.fn();
const decide = vi.fn();
const appointments = vi.fn();

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => appointments() }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', phone: null }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'admin-user' } } }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canManageHr: true, isAdmin: true }) }));
vi.mock('@/domain/clinicRegion', () => ({ clinicCountryCode: () => '+91', clinicToday: () => '2026-12-17' }));
vi.mock('./useLeavePeople', () => ({
  useLeavePeople: () => [
    { key: 't:t1', label: 'Asha', therapistId: 't1', userId: 'u1', workingOn: () => [], closedOn: () => false },
    { key: 't:t2', label: 'Ben', therapistId: 't2', userId: 'u2', workingOn: () => [], closedOn: () => false },
  ],
}));
vi.mock('@/services', () => ({ repos: { appointments: { listByClinic: vi.fn() } } }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => list(...a), decide: (...a: unknown[]) => decide(...a), cancel: vi.fn(), shorten: vi.fn() } }));
vi.mock('./LeaveSheet', () => ({ LeaveSheet: () => null }));

import { TeamLeavePage } from './TeamLeavePage';

const base: LeaveRequest = {
  id: 'r1', clinicId: 'c1', therapistId: 't1', staffId: null, leaveType: 'casual', startDate: '2026-12-21', endDate: '2026-12-21',
  days: 1, dayList: [{ date: '2026-12-21', part: 'full' }], reason: 'Sick', status: 'pending', requestedBy: 'u1', decidedBy: null, decidedAt: null, createdAt: '2026-12-17T00:00:00Z',
};

beforeEach(() => {
  list.mockReset();
  decide.mockReset();
  decide.mockResolvedValue(undefined);
  appointments.mockReset();
  appointments.mockReturnValue([]);
});
afterEach(cleanup);

describe('TeamLeavePage', () => {
  it('hides the waiting section when nothing waits and says nobody is away', async () => {
    list.mockResolvedValue([]);
    render(<TeamLeavePage />);
    await screen.findByText('Nobody is away today');
    expect(screen.queryByText(/Waiting for approval/)).toBeNull();
  });

  it('shows the type and the reason on separate lines', async () => {
    list.mockResolvedValue([base]);
    render(<TeamLeavePage />);
    await screen.findByText('Casual leave (CL)');
    expect(screen.getByText('Reason: Sick')).toBeTruthy();
  });

  it('declines with an optional note', async () => {
    list.mockResolvedValue([base]);
    render(<TeamLeavePage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    fireEvent.change(screen.getByLabelText(/A note for Asha/), { target: { value: 'Clinic is short that week' } });
    fireEvent.click(screen.getByRole('button', { name: 'Decline leave' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('r1', false, 'Clinic is short that week'));
  });

  it('warns when someone else is already away on those days', async () => {
    list.mockResolvedValue([base, { ...base, id: 'r2', therapistId: 't2', status: 'approved', reason: null }]);
    render(<TeamLeavePage />);
    await screen.findByText(/Also away on these days: Ben/);
  });

  it('counts the booked appointments to move on an approved leave', async () => {
    list.mockResolvedValue([{ ...base, status: 'approved' }]);
    appointments.mockReturnValue([{ id: 'a1', therapistId: 't1', status: 'confirmed', visitId: null, patientName: 'Pat', patientPhone: null, scheduledAt: '2026-12-21T10:00:00+05:30' }]);
    render(<TeamLeavePage />);
    fireEvent.click(await screen.findByRole('button', { name: '1 to move' }));
    expect(screen.getByText(/These stay booked until you move them/)).toBeTruthy();
  });
});
