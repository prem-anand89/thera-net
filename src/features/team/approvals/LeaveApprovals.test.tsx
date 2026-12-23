// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { LeaveRequest } from '@/domain/leave';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';

const list = vi.fn();
const decide = vi.fn();
const balances = vi.fn();
const appointments = vi.fn();
const info = vi.fn();
const notifyError = vi.fn();
let isAdmin = true;

vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => appointments() }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('@/features/team/people/PersonLink', () => ({ PersonLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
vi.mock('@/lib/notify', () => ({ notify: { info: (...a: unknown[]) => info(...a), error: (...a: unknown[]) => notifyError(...a) } }));
vi.mock('@/lib/errors', () => ({ toFriendlyMessage: (e: Error) => e.message }));
vi.mock('@/services', () => ({ repos: { appointments: { listByClinic: vi.fn() } } }));
vi.mock('@/services/leaveService', () => ({
  leaveService: { list: (...a: unknown[]) => list(...a), decide: (...a: unknown[]) => decide(...a), balances: (...a: unknown[]) => balances(...a) },
}));

import { LeaveApprovals, shortWarning } from './LeaveApprovals';

const clinic = { id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', minTherapistsIn: 2 } as unknown as Clinic;
const mk = (id: string, label: string, userId: string | null = null): LeavePerson => ({
  key: `t:${id}`, label, therapistId: id, kind: 'therapist', color: '#468adb', userId, workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false,
});
const people = [mk('a', 'Asha'), mk('b', 'Ben'), mk('m', 'Mo', 'me')];
const req = (o: Partial<LeaveRequest> = {}): LeaveRequest => ({
  id: 'r1', clinicId: 'c1', therapistId: 'a', staffId: null, leaveType: 'casual', startDate: '2026-12-30', endDate: '2026-12-30', days: 1,
  dayList: [{ date: '2026-12-30', part: 'full' }], reason: 'Family function', status: 'pending', requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '', updatedAt: 'stamp', ...o,
});
const onCount = vi.fn();
const show = () => render(<LeaveApprovals clinic={clinic} people={people} onCount={onCount} />);

beforeEach(() => {
  isAdmin = true;
  for (const f of [list, decide, balances, appointments, info, notifyError, onCount]) f.mockReset();
  list.mockResolvedValue([req()]);
  decide.mockResolvedValue(undefined);
  balances.mockResolvedValue([]);
  appointments.mockReturnValue([]);
});
afterEach(cleanup);

describe('LeaveApprovals', () => {
  it('lists only what waits, soonest first, and says how many', async () => {
    list.mockResolvedValue([req({ id: 'r2', therapistId: 'b', startDate: '2027-01-05', endDate: '2027-01-05' }), req(), req({ id: 'r3', status: 'approved' })]);
    show();
    await waitFor(() => expect(onCount).toHaveBeenLastCalledWith(2));
    const items = within(screen.getByRole('region', { name: 'Leave requests' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([expect.stringContaining('Asha'), expect.stringContaining('Ben')]);
    expect(items[0].textContent).toContain('Family function');
  });

  it('Approve sends the request as it was loaded, tells the other screens, and says what is left to move', async () => {
    appointments.mockReturnValue([{ id: 'x', therapistId: 'a', status: 'confirmed', visitId: null, patientName: 'P', scheduledAt: '2026-12-30T05:00:00Z' }]);
    const heard = vi.fn();
    window.addEventListener('thera:leave-changed', heard);
    show();
    expect(await screen.findByText('1 appointment is booked on these days.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('r1', true, undefined, 'stamp'));
    await waitFor(() => expect(heard).toHaveBeenCalled());
    expect(info).toHaveBeenCalledWith(expect.stringContaining('1 appointment to move'));
    window.removeEventListener('thera:leave-changed', heard);
  });

  it('Decline asks for an optional note first', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    expect(decide).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/A note for Asha/), { target: { value: 'Short that week' } });
    fireEvent.click(screen.getByRole('button', { name: 'Decline leave' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('r1', false, 'Short that week', 'stamp'));
  });

  it('a refusal shows on that row', async () => {
    decide.mockRejectedValue(new Error('This request has changed.'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This request has changed.');
  });

  it('says why when someone else decided it first and the row is gone', async () => {
    list.mockResolvedValueOnce([req()]).mockResolvedValue([req({ status: 'rejected' })]);
    decide.mockRejectedValue(new Error('This request was already decided.'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(notifyError).toHaveBeenCalledWith('This request was already decided.'));
    expect(screen.queryByText('Asha')).toBeNull();
  });

  it('a list that cannot be read is reported as failed, not as nothing waiting', async () => {
    list.mockRejectedValue(new Error('No connection.'));
    show();
    expect(await screen.findByText('No connection.')).toBeTruthy();
    expect(onCount).toHaveBeenLastCalledWith('failed');
  });

  it('a manager cannot decide their own leave', async () => {
    isAdmin = false;
    list.mockResolvedValue([req({ therapistId: 'm' })]);
    show();
    expect(await screen.findByText('Another admin or manager decides this')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('warns when approving would leave too few therapists in, counting leave already approved', () => {
    const off = req({ id: 'r9', therapistId: 'b', status: 'approved' });
    expect(shortWarning(req(), [req(), off], people, 2)).toBe('Only 1 therapist would be in on Wed 30 Dec.');
    expect(shortWarning(req(), [req()], people, 2)).toBeNull();
    expect(shortWarning(req(), [req(), off], people, null)).toBeNull();
  });
});
