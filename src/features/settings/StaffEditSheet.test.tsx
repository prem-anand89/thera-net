// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Clinic, ShiftTemplate, Therapist } from '@/domain/types';
import type { ClinicStaff } from '@/domain/clinicStaff';

const mockClinic = {
  id: 'c1',
  name: 'Physio Clinic',
  invoicePrefix: 'BM',
  bookingStartHour: 9,
  bookingEndHour: 17,
  closedWeekdays: [0],
  hrEnabled: true,
} as Clinic;

let mockPerms = { isAdmin: true, canManageHr: true };
let mockStaffList: ClinicStaff[] = [];
const mockTherapists: Therapist[] = [
  { id: 't1', clinicId: 'c1', name: 'Dr. Kiran Balla', active: true, updatedAt: '' },
];
const mockTemplates: ShiftTemplate[] = [
  {
    id: 'tpl-morn',
    clinicId: 'c1',
    name: 'Morning',
    startMinute: 9 * 60,
    endMinute: 14 * 60,
    breakDurationMinutes: 0,
    defaultBreakStartMinute: null,
    active: true,
    updatedAt: '',
  },
];

const saveStaff = vi.fn();
const updateShifts = vi.fn();
const removeStaff = vi.fn();

vi.mock('@/app/clinicContext', () => ({ useClinic: () => mockClinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => mockPerms }));
const leaveList = vi.fn();
const leaveRecount = vi.fn();
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => leaveList(...a), recount: (...a: unknown[]) => leaveRecount(...a) } }));
vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: (query: () => unknown) => query(),
}));
vi.mock('@/lib/notify', () => ({
  askConfirm: vi.fn().mockResolvedValue(true),
  notify: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => mockTherapists },
    clinicClosedDates: { listByClinic: async () => [] },
    shiftTemplates: { list: () => mockTemplates },
    therapistShiftAssignments: { listByClinic: () => [] },
    appointments: { listByClinic: () => [] },
  },
  clinicStaffService: {
    list: vi.fn(async () => mockStaffList),
    save: (...args: unknown[]) => saveStaff(...args),
    updateShifts: (...args: unknown[]) => updateShifts(...args),
    remove: (...args: unknown[]) => removeStaff(...args),
  },
}));

import { StaffEditSheet } from './StaffEditSheet';
import { StaffShiftsCard } from './StaffShiftsCard';

afterEach(cleanup);

beforeEach(() => {
  mockPerms = { isAdmin: true, canManageHr: true };
  mockStaffList = [
    {
      id: 's1',
      clinicId: 'c1',
      userId: null,
      name: 'Ramesh',
      roleKind: 'housekeeping',
      phone: '9876543210',
      joinedDate: '2026-06-01',
      shiftSchedule: { mon: { kind: 'template', templateId: 'tpl-morn' } },
      active: true,
      deleted: false,
      updatedAt: '2026-12-14T00:00:00Z',
    },
  ];
  leaveList.mockReset().mockResolvedValue([]);
  leaveRecount.mockReset().mockResolvedValue(undefined);
  saveStaff.mockReset().mockResolvedValue(undefined);
  updateShifts.mockReset().mockResolvedValue(undefined);
  removeStaff.mockReset().mockResolvedValue(undefined);
});

describe('StaffEditSheet & StaffShiftsCard', () => {
  it('warns when a new staff name matches an active therapist, and saves a new member', async () => {
    const onSaved = vi.fn();
    render(<StaffEditSheet editing="new" onClose={() => {}} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Dr. Kiran Balla' } });
    expect(screen.getByTestId('staff-therapist-clash')).toHaveTextContent(/paid in Numbers/i);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Meena' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'front_desk' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save staff' }));

    await waitFor(() => expect(saveStaff).toHaveBeenCalledTimes(1));
    expect(saveStaff).toHaveBeenCalledWith('c1', expect.objectContaining({ name: 'Meena', roleKind: 'front_desk' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ removed: false }));
  });

  it('edits an existing member and keeps their shifts and login when a manager saves', async () => {
    mockPerms = { isAdmin: false, canManageHr: true };
    const staff = { ...mockStaffList[0], userId: 'u9' };
    render(<StaffEditSheet editing={staff} onClose={() => {}} onSaved={() => {}} />);
    expect(screen.queryByLabelText('Linked clinic login (optional)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save staff' }));
    await waitFor(() => expect(saveStaff).toHaveBeenCalledTimes(1));
    expect(saveStaff).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ id: 's1', userId: 'u9', shiftSchedule: staff.shiftSchedule })
    );
  });

  it('the shifts card on a staff page shows that person only', async () => {
    mockStaffList = [...mockStaffList, { ...mockStaffList[0], id: 's2', name: 'Meena', shiftSchedule: {} }];
    render(<StaffShiftsCard templates={mockTemplates} clinic={mockClinic} staffId="s2" />);
    expect(await screen.findByRole('list', { name: "Meena's week" })).toBeInTheDocument();
    expect(screen.queryByText('Ramesh')).toBeNull();
  });

  it('changes a day in the same sheet therapists use, and leaves the other days alone', async () => {
    render(<StaffShiftsCard templates={mockTemplates} clinic={mockClinic} staffId="s1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change shifts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Morning' }));
    fireEvent.click(screen.getByRole('button', { name: /^Tuesday:/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateShifts).toHaveBeenCalledTimes(1));
    const morning = { kind: 'template', templateId: 'tpl-morn' };
    expect(updateShifts).toHaveBeenCalledWith('s1', { mon: morning, tue: morning });
  });

  it('Custom for support staff is a start and an end, with no break offered', async () => {
    render(<StaffShiftsCard templates={mockTemplates} clinic={mockClinic} staffId="s1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change shifts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    expect(screen.queryByRole('button', { name: /Add a break/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '07:00' } });
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '11:00' } });
    fireEvent.click(screen.getByRole('button', { name: /^Saturday:/ }));
    expect(screen.queryByTestId('turns-custom')).toBeNull(); // each of their days is stored by itself
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateShifts).toHaveBeenCalledWith('s1', { mon: { kind: 'template', templateId: 'tpl-morn' }, sat: { kind: 'custom', startMinute: 420, endMinute: 660 } }));
  });

  it('offers a recount when new staff shifts take a day out of leave already asked for', async () => {
    // 2027-06-08 is a Tuesday.
    leaveList.mockResolvedValue([
      { id: 'L2', clinicId: 'c1', therapistId: null, staffId: 's1', leaveType: 'sick', startDate: '2027-06-07', endDate: '2027-06-08', days: 2,
        dayList: [{ date: '2027-06-07', part: 'full' }, { date: '2027-06-08', part: 'full' }], reason: null, status: 'pending', requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '', updatedAt: 'u2' },
    ]);
    render(<StaffShiftsCard templates={mockTemplates} clinic={mockClinic} staffId="s1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change shifts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Off' }));
    fireEvent.click(screen.getByRole('button', { name: /^Tuesday:/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: "Recount Ramesh's leave" }));
    await waitFor(() => expect(leaveRecount).toHaveBeenCalledWith('L2', [{ date: '2027-06-07', part: 'full' }], 'u2'));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
