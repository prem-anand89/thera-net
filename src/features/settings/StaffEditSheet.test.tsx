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
  useLiveQuery: () => mockTherapists,
}));
vi.mock('@/lib/notify', () => ({
  askConfirm: vi.fn().mockResolvedValue(true),
  notify: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => mockTherapists },
    clinicClosedDates: { listByClinic: async () => [] },
  },
  clinicStaffService: {
    list: vi.fn(async () => mockStaffList),
    save: (...args: unknown[]) => saveStaff(...args),
    updateShifts: (...args: unknown[]) => updateShifts(...args),
    remove: (...args: unknown[]) => removeStaff(...args),
  },
}));

import { StaffEditSheet } from './StaffEditSheet';
import { SupportStaffShiftsCard } from './SupportStaffShiftsCard';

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

describe('StaffEditSheet & SupportStaffShiftsCard', () => {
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

  it('shows only the asked person when the shifts card is given a staff id', async () => {
    mockStaffList = [...mockStaffList, { ...mockStaffList[0], id: 's2', name: 'Meena' }];
    render(<SupportStaffShiftsCard templates={mockTemplates} clinic={mockClinic} onlyStaffId="s2" />);
    expect(await screen.findByText('Shifts')).toBeInTheDocument();
    expect(screen.getAllByText('Meena').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Ramesh')).toBeNull();
  });

  it('renders Support & front-desk shifts in Working hours and saves template assignment', async () => {
    render(<SupportStaffShiftsCard templates={mockTemplates} clinic={mockClinic} />);
    expect(await screen.findByText('Support & front-desk shifts')).toBeInTheDocument();
    expect(screen.getAllByText('Ramesh').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Morning').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getAllByRole('button', { name: /Edit Ramesh's schedule/i })[0]);
    fireEvent.change(screen.getByLabelText('Tuesday shift'), { target: { value: 'template:tpl-morn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save shifts' }));

    await waitFor(() => expect(updateShifts).toHaveBeenCalledTimes(1));
    expect(updateShifts).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({
        mon: { kind: 'template', templateId: 'tpl-morn' },
        tue: { kind: 'template', templateId: 'tpl-morn' },
      })
    );
  });

  it('offers a recount when new staff shifts take a day out of leave already asked for', async () => {
    // 2027-06-08 is a Tuesday.
    leaveList.mockResolvedValue([
      { id: 'L2', clinicId: 'c1', therapistId: null, staffId: 's1', leaveType: 'sick', startDate: '2027-06-07', endDate: '2027-06-08', days: 2,
        dayList: [{ date: '2027-06-07', part: 'full' }, { date: '2027-06-08', part: 'full' }], reason: null, status: 'pending', requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '', updatedAt: 'u2' },
    ]);
    render(<SupportStaffShiftsCard templates={mockTemplates} clinic={mockClinic} />);
    fireEvent.click((await screen.findAllByRole('button', { name: /Edit Ramesh's schedule/i }))[0]);
    fireEvent.change(screen.getByLabelText('Tuesday shift'), { target: { value: 'off' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save shifts' }));
    fireEvent.click(await screen.findByRole('button', { name: "Recount Ramesh's leave" }));
    await waitFor(() => expect(leaveRecount).toHaveBeenCalledWith('L2', [{ date: '2027-06-07', part: 'full' }], 'u2'));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

