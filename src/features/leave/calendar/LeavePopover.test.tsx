// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { LeaveRequest } from '@/domain/leave';
import type { CalendarItem } from '@/domain/leaveCalendar';
import type { Appointment, Clinic } from '@/domain/types';
import type { LeavePerson } from '../useLeavePeople';
import type { LeaveCalendarData } from './useLeaveCalendarData';

// CI has no Supabase settings; without this the error helper always says "not connected".
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
const decide = vi.fn();
const recount = vi.fn();
const cancel = vi.fn();
const shorten = vi.fn();
const confirm = vi.fn();
vi.mock('@/lib/notify', () => ({ askConfirm: (...a: unknown[]) => confirm(...a), notify: { info: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/leaveService', () => ({ leaveService: { decide: (...a: unknown[]) => decide(...a), recount: (...a: unknown[]) => recount(...a), cancel: (...a: unknown[]) => cancel(...a), shorten: (...a: unknown[]) => shorten(...a) } }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, search, children, className }: { to: string; search?: Record<string, string>; children: ReactNode; className?: string }) => (
    <a href={`${to}?${new URLSearchParams(search ?? {}).toString()}`} className={className}>{children}</a>
  ),
}));

import { LeavePopover } from './LeavePopover';

const clinic = { id: 'c1', name: 'C', timezone: 'Asia/Kolkata' } as unknown as Clinic;
const naveen: LeavePerson = { key: 't:n', label: 'Dr Naveen', therapistId: 'n', kind: 'therapist', color: '#eda100', userId: null, workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false };
const sama: LeavePerson = { ...naveen, key: 't:s', label: 'Sama', therapistId: 's' };
const ravi: LeavePerson = { key: 's:9', label: 'Ravi', staffId: '9', kind: 'staff', color: 'var(--slate)', userId: null, workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false };
const pending = {
  id: 'p1', clinicId: 'c1', therapistId: 'n', staffId: null, leaveType: 'casual', startDate: '2026-12-23', endDate: '2026-12-24', days: 2,
  dayList: [{ date: '2026-12-23', part: 'full' }, { date: '2026-12-24', part: 'full' }], reason: null, status: 'pending', requestedBy: null, decidedBy: null,
  decidedAt: null, createdAt: '', updatedAt: '2026-12-20T10:00:00Z',
} as LeaveRequest;
const samaOff = { ...pending, id: 'a1', therapistId: 's', status: 'approved', dayList: [{ date: '2026-12-23', part: 'full' }] } as LeaveRequest;
const item: CalendarItem = { id: 'p1', personKey: 't:n', kind: 'leave', request: pending, start: '2026-12-23', end: '2026-12-24', part: 'full', waiting: true };
const reload = vi.fn(async () => {});
const data = (o: Partial<LeaveCalendarData> = {}): LeaveCalendarData => ({
  status: 'ready', error: null, people: [naveen, sama, ravi], rows: [pending, samaOff], items: [item], absences: [],
  cover: [{ date: '2026-12-23', inNow: 3, ifApproved: 2 }, { date: '2026-12-24', inNow: 4, ifApproved: 3 }], short: ['2026-12-23'],
  balances: [{ therapistId: 'n', staffId: null, leaveType: 'casual', entitled: 12, used: 2, pending: 2 }], stale: [], reload, ...o,
});
const appts = [
  { id: 'a', therapistId: 'n', status: 'confirmed', scheduledAt: '2026-12-23T05:00:00Z', patientName: 'A' },
  { id: 'b', therapistId: 'n', status: 'confirmed', scheduledAt: '2026-12-24T05:00:00Z', patientName: 'B' },
] as unknown as Appointment[];
const anchor = () => document.body.appendChild(document.createElement('button'));
const props = { clinic, india: true, onClose: vi.fn(), onRecordLeave: vi.fn(), today: '2026-12-22' };

beforeEach(() => {
  decide.mockReset().mockResolvedValue(undefined);
  recount.mockReset().mockResolvedValue(undefined);
  cancel.mockReset().mockResolvedValue(undefined);
  shorten.mockReset().mockResolvedValue(undefined);
  confirm.mockReset().mockResolvedValue(true);
  reload.mockClear();
  props.onClose.mockReset();
  props.onRecordLeave.mockReset();
});
afterEach(cleanup);

describe('LeavePopover', () => {
  it('a waiting request shows its cost: balance, appointments, clashes and the minimum', () => {
    render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data()} appointments={appts} min={3} canDecide />);
    expect(screen.getByText('To approve')).toBeInTheDocument();
    expect(screen.getByText('8 of 12 days left this year')).toBeInTheDocument();
    expect(screen.getByText('2 appointments to move')).toBeInTheDocument();
    expect(screen.getByText('Also away: Sama')).toBeInTheDocument();
    expect(screen.getByText(/Leaves 2 therapists in on Wed 23 Dec/)).toHaveTextContent('Leaves 2 therapists in on Wed 23 Dec (minimum 3)');
  });
  it('no minimum, no minimum line', () => {
    render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data()} appointments={appts} min={null} canDecide />);
    expect(screen.queryByText(/Leaves .* therapists in/)).toBeNull();
  });
  it('Approve decides with the version loaded and tells the page', async () => {
    const changed = vi.fn();
    window.addEventListener('thera:leave-changed', changed);
    render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data()} appointments={[]} min={3} canDecide />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('p1', true, undefined, '2026-12-20T10:00:00Z'));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(props.onClose).toHaveBeenCalled();
    window.removeEventListener('thera:leave-changed', changed);
  });
  it('Decline takes an optional note', async () => {
    render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data()} appointments={appts} min={3} canDecide />);
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    fireEvent.change(screen.getByLabelText('A note for Dr Naveen (optional)'), { target: { value: 'Busy week' } });
    fireEvent.click(screen.getByRole('button', { name: 'Decline leave' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('p1', false, 'Busy week', '2026-12-20T10:00:00Z'));
  });
  it('a refused decision stays open, shows why, and reloads', async () => {
    decide.mockRejectedValue(new Error('This request changed since you opened it.'));
    render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data()} appointments={appts} min={3} canDecide />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('This request changed since you opened it.')).toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });
  it('your own request: someone else decides', () => {
    render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data()} appointments={appts} min={3} canDecide={false} />);
    expect(screen.getByText('Another admin or manager decides this')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
  it('an absence offers Record leave and Add the time', () => {
    const absent: CalendarItem = { id: 'absent:s:9:2026-12-17', personKey: 's:9', kind: 'absent', start: '2026-12-17', end: '2026-12-17', part: 'full', waiting: false };
    render(<LeavePopover {...props} item={absent} anchor={anchor()} person={ravi} data={data()} appointments={appts} min={3} canDecide />);
    expect(screen.getByText('Absent, no leave')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record leave' }));
    expect(props.onRecordLeave).toHaveBeenCalledWith('s:9', '2026-12-17');
    expect(screen.getByRole('link', { name: 'Add the time' })).toHaveAttribute('href', '/team?tab=attendance');
  });
  const approved = (o: Partial<LeaveRequest> = {}): CalendarItem => {
    const request = { ...pending, status: 'approved', ...o } as LeaveRequest;
    return { ...item, request, start: request.startDate, end: request.endDate, waiting: false };
  };
  it('approved leave that has not started can be shortened or cancelled, after asking', async () => {
    render(<LeavePopover {...props} item={approved()} anchor={anchor()} person={naveen} data={data()} appointments={[]} min={3} canDecide />);
    expect(screen.queryByRole('button', { name: 'End leave early' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Shorten leave' }));
    await waitFor(() => expect(shorten).toHaveBeenCalledWith('p1', '2026-12-23'));
    confirm.mockResolvedValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel leave' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(cancel).not.toHaveBeenCalled();
    confirm.mockResolvedValue(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel leave' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel leave' }));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('p1'));
  });
  it('leave that has started is ended early with a date; leave that is over has nothing to change', async () => {
    const running = approved({ startDate: '2026-12-21', endDate: '2026-12-24' });
    const { unmount } = render(<LeavePopover {...props} item={running} anchor={anchor()} person={naveen} data={data()} appointments={[]} min={3} canDecide />);
    expect(screen.queryByRole('button', { name: 'Cancel leave' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'End leave early' }));
    const input = screen.getByLabelText('Last day of leave for Dr Naveen') as HTMLInputElement;
    expect([input.min, input.max]).toEqual(['2026-12-21', '2026-12-23']);
    fireEvent.change(input, { target: { value: '2026-12-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'End leave' }));
    await waitFor(() => expect(shorten).toHaveBeenCalledWith('p1', '2026-12-22'));
    unmount();
    render(<LeavePopover {...props} item={approved({ startDate: '2026-12-14', endDate: '2026-12-15' })} anchor={anchor()} person={naveen} data={data()} appointments={[]} min={3} canDecide />);
    expect(screen.queryByRole('button', { name: /End leave|Shorten|Cancel leave/ })).toBeNull();
  });
  it('someone who cannot decide this leave cannot change it either', () => {
    render(<LeavePopover {...props} item={approved()} anchor={anchor()} person={naveen} data={data()} appointments={[]} min={3} canDecide={false} />);
    expect(screen.queryByRole('button', { name: /Shorten|Cancel leave/ })).toBeNull();
  });
  it('approved leave opens its booked appointments, each with Move', () => {
    render(<LeavePopover {...props} item={approved()} anchor={anchor()} person={naveen} data={data()} appointments={appts} min={3} canDecide />);
    fireEvent.click(screen.getByRole('button', { name: '2 appointments to move' }));
    expect(screen.getAllByRole('link', { name: 'Move' })[0]).toHaveAttribute('href', '/schedule?date=2026-12-23&appointment=a');
  });
  it('approving leave with appointments booked stays open on them', async () => {
    const { rerender } = render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data()} appointments={appts} min={3} canDecide />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(decide).toHaveBeenCalled());
    rerender(<LeavePopover {...props} item={approved()} anchor={anchor()} person={naveen} data={data()} appointments={appts} min={3} canDecide />);
    expect(await screen.findAllByRole('link', { name: 'Move' })).toHaveLength(2);
    expect(props.onClose).not.toHaveBeenCalled();
  });
  it('Escape closes it', () => {
    render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data()} appointments={appts} min={3} canDecide />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalled();
  });
  it('a leave that no longer matches the shift offers Recount, which saves the new days and tells the page', async () => {
    const days = [{ date: '2026-12-23', part: 'full' as const }];
    const changed = vi.fn();
    window.addEventListener('thera:leave-changed', changed);
    render(
      <LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data({ stale: [{ request: pending, days, before: 2, after: 1 }] })}
        appointments={appts} min={null} canDecide />
    );
    expect(screen.getByText('Counted 2 days; with the current shift it is 1 day.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Recount' }));
    await waitFor(() => expect(recount).toHaveBeenCalledWith('p1', days, '2026-12-20T10:00:00Z'));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    window.removeEventListener('thera:leave-changed', changed);
  });
  it('Leave as is closes; no recount without the right to decide', () => {
    const stale = [{ request: pending, days: [{ date: '2026-12-23', part: 'full' as const }], before: 2, after: 1 }];
    render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data({ stale })} appointments={appts} min={null} canDecide />);
    fireEvent.click(screen.getByRole('button', { name: 'Leave as is' }));
    expect(props.onClose).toHaveBeenCalled();
    cleanup();
    render(<LeavePopover {...props} item={item} anchor={anchor()} person={naveen} data={data({ stale })} appointments={appts} min={null} canDecide={false} />);
    expect(screen.queryByRole('button', { name: 'Recount' })).toBeNull();
  });
});
