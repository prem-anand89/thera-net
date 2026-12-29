// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ShiftSheet } from './ShiftSheet';
import type { Appointment, Clinic, ShiftTemplate, Therapist, TherapistShiftAssignment } from '@/domain/types';

const assignShift = vi.fn();
const assignCustomHours = vi.fn();
let therapists: Therapist[];
let templates: ShiftTemplate[];
let assignments: TherapistShiftAssignment[];
let appointments: Appointment[];
const clinic = { id: 'c1', name: 'Clinic', bookingStartHour: 9, bookingEndHour: 18, closedWeekdays: [0] } as Clinic;

vi.mock('@/lib/errors', () => ({ toFriendlyMessage: (e: Error) => e.message }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
const perms = vi.fn();
const leaveList = vi.fn();
const leaveRecount = vi.fn();
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms() }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => leaveList(...a), recount: (...a: unknown[]) => leaveRecount(...a) } }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (query: () => unknown) => query() }));
vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => therapists },
    shiftTemplates: { list: () => templates },
    therapistShiftAssignments: { listByClinic: () => assignments },
    appointments: { listByClinic: () => appointments },
    clinicClosedDates: { listByClinic: async () => [] },
  },
  bookingService: {
    assignShift: (...a: unknown[]) => assignShift(...a),
    assignCustomHours: (...a: unknown[]) => assignCustomHours(...a),
  },
}));

const morning: ShiftTemplate = {
  id: 't1', clinicId: 'c1', name: 'Morning', startMinute: 540, endMinute: 840,
  breakDurationMinutes: 30, defaultBreakStartMinute: 660, active: true, updatedAt: '',
};
const evening: ShiftTemplate = {
  id: 't2', clinicId: 'c1', name: 'Evening', startMinute: 840, endMinute: 1140,
  breakDurationMinutes: 0, defaultBreakStartMinute: null, active: true, updatedAt: '',
};

function approvedRow(weekdays: number[], templateId = 't1'): TherapistShiftAssignment {
  return {
    id: 'a1', clinicId: 'c1', therapistId: 'th1', shiftTemplateId: templateId, customHours: null, weekdays,
    breakStartMinute: null, status: 'approved', createdAt: '2026-10-01', updatedAt: '2026-10-01',
  } as TherapistShiftAssignment;
}

beforeEach(() => {
  therapists = [
    { id: 'th1', clinicId: 'c1', name: 'Dr Prem', active: true, updatedAt: '' } as Therapist,
    { id: 'th2', clinicId: 'c1', name: 'Dr Kiran', active: true, updatedAt: '' } as Therapist,
  ];
  templates = [morning, evening];
  assignments = [];
  appointments = [];
  assignShift.mockResolvedValue('new');
  perms.mockReturnValue({ canManageHr: true, isAdmin: true });
  leaveList.mockResolvedValue([]);
  leaveRecount.mockResolvedValue(undefined);
  assignCustomHours.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

// 2027-06-04 is a Friday, 05 a Saturday, 07 a Monday.
const leaveRow = (o: Record<string, unknown> = {}) => ({
  id: 'L1', clinicId: 'c1', therapistId: 'th1', staffId: null, leaveType: 'casual', startDate: '2027-06-04', endDate: '2027-06-07', days: 3,
  dayList: ['2027-06-04', '2027-06-05', '2027-06-07'].map((date) => ({ date, part: 'full' })), reason: null, status: 'approved',
  requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '', updatedAt: 'u1', personName: 'Dr Prem', ...o,
});

describe('ShiftSheet — leave that no longer matches', () => {
  const dropSaturday = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Saturday' }));
    save();
  };
  beforeEach(() => {
    assignments = [approvedRow([1, 2, 3, 4, 5, 6])];
  });

  it('offers a recount after saving, and closes only when that is answered', async () => {
    leaveList.mockResolvedValue([leaveRow()]);
    const onClose = vi.fn();
    const onSaved = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} onSaved={onSaved} />);
    dropSaturday();
    const box = await screen.findByRole('dialog', { name: 'Leave to recount' });
    expect(assignShift).toHaveBeenCalledTimes(1);
    expect(within(box).getByText('Counted 3 days; with the new hours it is 2 days.')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(box).getByRole('button', { name: "Recount Dr Prem's leave" }));
    await within(box).findByText('Recounted');
    expect(leaveRecount).toHaveBeenCalledWith('L1', [{ date: '2027-06-04', part: 'full' }, { date: '2027-06-07', part: 'full' }], 'u1');
    fireEvent.click(within(box).getByRole('button', { name: 'Done' }));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Leave as is changes nothing; a refusal shows on that leave', async () => {
    leaveList.mockResolvedValue([leaveRow()]);
    leaveRecount.mockRejectedValue(new Error('This request was changed after you opened it.'));
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    dropSaturday();
    fireEvent.click(await screen.findByRole('button', { name: "Recount Dr Prem's leave" }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This request was changed after you opened it.');
    fireEvent.click(screen.getByRole('button', { name: 'Leave as is' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leave with no working days left cannot be recounted, only cancelled in Leave', async () => {
    leaveList.mockResolvedValue([leaveRow({ startDate: '2027-06-05', endDate: '2027-06-05', dayList: [{ date: '2027-06-05', part: 'full' }], days: 1 })]);
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    dropSaturday();
    expect(await screen.findByText('No working days are left in it. Cancel it from the Leave tab.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Recount/ })).toBeNull();
  });

  it.each([
    ['the leave still matches', () => leaveList.mockResolvedValue([leaveRow({ startDate: '2027-06-07', endDate: '2027-06-07', dayList: [{ date: '2027-06-07', part: 'full' }], days: 1 })])],
    ['the leave cannot be read (the hours are saved either way)', () => leaveList.mockRejectedValue(new Error('offline'))],
  ])('just closes when %s', async (_name, arrange) => {
    arrange();
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    dropSaturday();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog', { name: 'Leave to recount' })).toBeNull();
  });

  it('never reads leave when HR is off or the person cannot manage it', async () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: true });
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    dropSaturday();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(leaveList).not.toHaveBeenCalled();
  });

  it("does not offer a manager their own leave (the server refuses it)", async () => {
    therapists[0] = { ...therapists[0], userId: 'me' };
    perms.mockReturnValue({ canManageHr: true, isAdmin: false });
    leaveList.mockResolvedValue([leaveRow()]);
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    dropSaturday();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe('ShiftSheet — one person', () => {
  it('is a sheet with Shift type | Own hours | Clinic hours, starting on what the person is on now', () => {
    assignments = [approvedRow([1, 2, 3, 4, 5, 6])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Working hours · Dr Prem' })).toBeInTheDocument();
    const how = screen.getByRole('radiogroup', { name: 'How hours are set' });
    expect(within(how).getByRole('radio', { name: 'Shift type' })).toHaveAttribute('aria-checked', 'true');
    expect(within(how).getByRole('radio', { name: 'Own hours' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Morning/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Saturday' })).toHaveAttribute('aria-pressed', 'true');
    // Nothing changed yet: Save waits for a change.
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('says which days change, and saves the shift on the picked days', async () => {
    assignments = [approvedRow([1, 2, 3, 4, 5, 6])];
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Saturday' }));
    expect(screen.getByTestId('days-change')).toHaveTextContent('Removes Sat');
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(assignShift).toHaveBeenCalledWith({ therapistId: 'th1', shiftTemplateId: 't1', weekdays: [1, 2, 3, 4, 5], breakStartMinute: null, replacesId: 'a1' });
  });

  it('quick chips set the days', () => {
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Shift type' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Mon–Fri' }));
    expect(screen.getByRole('button', { name: 'Friday' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Saturday' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('own hours are edited inside the same sheet (no second dialog) and saved as custom hours', async () => {
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Own hours' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Saturday' }));
    save();
    await waitFor(() => expect(assignCustomHours).toHaveBeenCalled());
    const [id, hours] = assignCustomHours.mock.calls[0];
    expect(id).toBe('th1');
    expect(hours['6']).toBeUndefined();
    expect(hours['1']).toEqual([[540, 1080]]);
  });

  it('clinic hours resets the person', async () => {
    assignments = [approvedRow([1, 2])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Clinic hours' }));
    save();
    await waitFor(() => expect(assignCustomHours).toHaveBeenCalledWith('th1', null));
  });

  it('asks before saving when upcoming appointments fall outside; Cancel saves nothing, Save anyway saves', async () => {
    const monday = new Date();
    monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7));
    monday.setHours(16, 0, 0, 0);
    appointments = [{
      id: 'ap', clinicId: 'c1', patientId: null, patientName: 'P', patientPhone: '', therapistId: 'th1',
      scheduledAt: monday.toISOString(), durationMinutes: 30, status: 'confirmed', requestId: null, visitId: null,
      rescheduleCount: 0, previousScheduledAt: null, createdAt: '', updatedAt: '',
    } as Appointment];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Shift type' })); // Morning 9–2 on open days
    save();
    expect(screen.getByText(/1 upcoming appointment falls outside these hours/)).toBeInTheDocument();
    const confirm = screen.getByText(/falls outside these hours/).closest('[role="dialog"], [role="alertdialog"]') as HTMLElement;
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(assignShift).not.toHaveBeenCalled();
    save();
    fireEvent.click(screen.getByRole('button', { name: 'Save anyway' }));
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(1));
  });

  it('change lunch time checks that it fits the shift', () => {
    assignments = [approvedRow([1])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change lunch time' }));
    fireEvent.change(screen.getByLabelText(/Lunch starts at/), { target: { value: '13:45' } });
    expect(screen.getByText(/Lunch must fit inside/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('ShiftSheet — replacing what the person is on', () => {
  const row = (id: string, weekdays: number[], templateId = 't1') => ({ ...approvedRow(weekdays, templateId), id });

  it('a new assignment replaces nothing', async () => {
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Shift type' }));
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(1));
    expect(assignShift.mock.calls[0][0].replacesId).toBeNull();
  });

  it('two rows of the same type: both are replaced, so no removed day survives', async () => {
    assignments = [row('r1', [1, 2, 3]), row('r2', [4, 5])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Friday' }));
    expect(screen.getByTestId('days-change')).toHaveTextContent('Removes Fri');
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(2));
    expect(assignShift.mock.calls.map((c) => c[0].replacesId)).toEqual(['r1', 'r2']);
    expect(assignShift.mock.calls.every((c) => c[0].weekdays.join() === '1,2,3,4')).toBe(true);
  });

  it('switching to a type they are not on replaces the rows the sheet opened on', async () => {
    assignments = [row('r1', [1, 2, 3])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: /Evening/ }));
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(1));
    expect(assignShift.mock.calls[0][0]).toMatchObject({ shiftTemplateId: 't2', replacesId: 'r1', weekdays: [1, 2, 3] });
  });

  it('picking a second type they are already on loads its days and touches only that type', async () => {
    assignments = [row('r1', [1, 2, 3]), row('r2', [4, 5], 't2')];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: /Evening/ }));
    expect(screen.getByRole('button', { name: 'Thursday' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Friday' }));
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(1));
    expect(assignShift.mock.calls[0][0]).toMatchObject({ shiftTemplateId: 't2', replacesId: 'r2', weekdays: [4] });
  });

  it('assigning to several people: their rows of the same type are replaced, so a day left out goes off', async () => {
    assignments = [row('r1', [1, 2, 3, 4, 5, 6])];
    render(<ShiftSheet open therapistId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Dr Prem/ }));
    fireEvent.click(screen.getByRole('button', { name: /Dr Kiran/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mon–Fri' }));
    expect(screen.queryByTestId('stays-on-note')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Assign to 2 people' }));
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(2));
    expect(assignShift.mock.calls.map((c) => c[0].replacesId)).toEqual(['r1', null]);
  });

  it('assigning to several people: another type is only trimmed, and the days left on it are said first', async () => {
    assignments = [row('r1', [1, 2, 3, 6])];
    render(<ShiftSheet open therapistId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Dr Prem/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Evening/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mon–Fri' }));
    expect(screen.getByTestId('stays-on-note')).toHaveTextContent('Dr Prem stays on Morning on Sat.');
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(1));
    expect(assignShift.mock.calls[0][0].replacesId).toBeNull();
  });

  it('an inactive therapist still gets their own sheet, but is not offered in the picker', () => {
    therapists = [{ ...therapists[0], active: false }, therapists[1]];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Working hours · Dr Prem' })).toBeInTheDocument();
    cleanup();
    render(<ShiftSheet open therapistId={null} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Dr Prem/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Dr Kiran/ })).toBeInTheDocument();
  });

  it('someone on a hidden type: nothing is picked, a note says why, picking one replaces the hidden rows', async () => {
    templates = [{ ...morning, active: false }, evening];
    assignments = [row('r1', [1, 2])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    expect(screen.getByTestId('hidden-type-note')).toHaveTextContent('On Morning, which is inactive');
    expect(screen.getByRole('radio', { name: /Evening/ })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Evening/ }));
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(1));
    expect(assignShift.mock.calls[0][0]).toMatchObject({ shiftTemplateId: 't2', replacesId: 'r1', weekdays: [1, 2] });
  });
});

describe('ShiftSheet — assign to several', () => {
  it('picks people, offers no Own hours, and assigns each', async () => {
    render(<ShiftSheet open therapistId={null} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Assign a shift' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Own hours' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Dr Prem/ }));
    fireEvent.click(screen.getByRole('button', { name: /Dr Kiran/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Evening/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Assign to 2 people' }));
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(2));
    expect(assignShift.mock.calls.map((c) => c[0].shiftTemplateId)).toEqual(['t2', 't2']);
  });

  it('with no shift types, only clinic hours is offered', () => {
    templates = [];
    render(<ShiftSheet open therapistId={null} onClose={vi.fn()} />);
    expect(screen.queryByRole('radiogroup', { name: 'How hours are set' })).toBeNull();
    expect(screen.getByText(/Uses the clinic's opening hours/)).toBeInTheDocument();
  });
});
