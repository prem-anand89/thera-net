// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ShiftSheet } from './ShiftSheet';
import type { ClinicStaff } from '@/domain/clinicStaff';
import type { Appointment, Clinic, ShiftTemplate, Therapist, TherapistShiftAssignment, WorkingHours } from '@/domain/types';

const assignShift = vi.fn();
const assignCustomHours = vi.fn();
const updateShifts = vi.fn();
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
const setStart = vi.fn();
vi.mock('@/services/hoursHistoryService', () => ({ hoursHistoryService: { setStart: (...a: unknown[]) => setStart(...a) } }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (query: () => unknown) => query() }));
vi.mock('@/services', () => ({
  clinicStaffService: { updateShifts: (...a: unknown[]) => updateShifts(...a) },
  repos: {
    therapists: { list: () => therapists },
    shiftTemplates: { list: () => templates },
    therapistShiftAssignments: { listByClinic: () => assignments },
    appointments: { listByClinic: () => appointments },
    clinicClosedDates: { listByClinic: async () => [] },
  },
  bookingService: { readBack: async () => undefined,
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
  setStart.mockResolvedValue(true);
  perms.mockReturnValue({ canManageHr: true, isAdmin: true });
  leaveList.mockResolvedValue([]);
  leaveRecount.mockResolvedValue(undefined);
  assignCustomHours.mockResolvedValue(null);
  updateShifts.mockResolvedValue(undefined);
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
    fireEvent.click(screen.getByRole('button', { name: 'Off' }));
    fireEvent.click(screen.getByRole('button', { name: /^Saturday/ }));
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

const row = (id: string, weekdays: number[], templateId = 't1') => ({ ...approvedRow(weekdays, templateId), id });
const pick = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const day = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}:`) });
const tap = (...names: string[]) => names.forEach((n) => fireEvent.click(day(n)));

describe('ShiftSheet — one person', () => {
  it('opens on their week as it is; Save waits for a change', () => {
    assignments = [approvedRow([1, 2, 3, 4, 5, 6])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Shifts · Dr Prem' })).toBeInTheDocument();
    expect(day('Saturday')).toHaveAccessibleName('Saturday: Morning, 9–11 & 11:30–2');
    for (const name of ['Morning', 'Evening', 'Custom', 'Off', 'Clinic hours']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('tapping a day before picking says to pick first, and changes nothing', () => {
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    tap('Monday');
    expect(screen.getByText(/Pick a shift above first/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('Off on Saturday: says what changes and saves the other days in place of the row', async () => {
    assignments = [approvedRow([1, 2, 3, 4, 5, 6])];
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    pick('Off');
    tap('Saturday');
    expect(screen.getByTestId('what-changes')).toHaveTextContent('Sat: Morning 9–11 & 11:30–2 to off');
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(assignShift).toHaveBeenCalledTimes(1);
    expect(assignShift).toHaveBeenCalledWith({ therapistId: 'th1', shiftTemplateId: 't1', weekdays: [1, 2, 3, 4, 5], breakStartMinute: null, replacesId: 'a1' });
    expect(assignCustomHours).not.toHaveBeenCalled();
  });

  it('a second tap puts the day back, and Undo clears everything', () => {
    assignments = [approvedRow([1, 2, 3])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Off');
    tap('Monday', 'Monday');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    tap('Monday', 'Tuesday');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    pick('Undo changes');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.queryByTestId('what-changes')).toBeNull();
  });

  it('two shift types in one week: only the type that changes is saved', async () => {
    assignments = [row('r1', [1, 2, 3]), row('r2', [4, 5], 't2')];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Evening');
    tap('Saturday');
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(1));
    expect(assignShift.mock.calls[0][0]).toMatchObject({ shiftTemplateId: 't2', weekdays: [4, 5, 6] });
  });

  it('two rows of the same type: both are replaced, so no removed day survives', async () => {
    assignments = [row('r1', [1, 2, 3]), row('r2', [4, 5])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Off');
    tap('Monday', 'Friday');
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(2));
    expect(assignShift.mock.calls.map((c) => c[0].replacesId).sort()).toEqual(['r1', 'r2']);
    expect(assignShift.mock.calls.every((c) => c[0].weekdays.join() === '2,3,4')).toBe(true);
  });

  it('Custom with a break on one day of a shift week: saves the same times, and which day is on the shift', async () => {
    assignments = [approvedRow([1])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Custom');
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '10:00' } });
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '15:00' } });
    pick('+ Add a break');
    fireEvent.change(screen.getByLabelText('Break starts'), { target: { value: '12:00' } });
    fireEvent.change(screen.getByLabelText('Break ends'), { target: { value: '12:30' } });
    tap('Saturday');
    save();
    await waitFor(() => expect(assignCustomHours).toHaveBeenCalledWith('th1', { '1': [[540, 660], [690, 840]], '6': [[600, 720], [750, 900]] }, { '1': { templateId: 't1', breakStartMinute: null } }));
    expect(assignShift).not.toHaveBeenCalled();
  });

  it('someone who fits no shift: Custom on every open day', async () => {
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Custom');
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '13:00' } });
    pick('All open days');
    save();
    await waitFor(() => expect(assignCustomHours).toHaveBeenCalledTimes(1));
    expect(assignCustomHours.mock.calls[0][1]).toEqual(Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [String(d), [[540, 780]]])));
  });

  it('changing the Custom times after tapping says the days still have the earlier ones', () => {
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Custom');
    tap('Monday');
    // Same times as clinic hours are still a choice of their own.
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '15:00' } });
    expect(screen.getByTestId('other-times')).toHaveTextContent('Mon keeps its own times');
    pick('Use 9–3 for Mon too');
    expect(screen.queryByTestId('other-times')).toBeNull();
    expect(day('Monday')).toHaveAccessibleName('Monday: Custom, 9–3');
  });

  it('refuses Custom times that end before they start', () => {
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Custom');
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '08:00' } });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(day('Monday')).toBeDisabled();
  });

  it('clinic hours on every open day resets the person', async () => {
    assignments = [approvedRow([1, 2])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Clinic hours');
    pick('All open days');
    save();
    await waitFor(() => expect(assignCustomHours).toHaveBeenCalledWith('th1', null));
  });

  it('says how many bookings fall outside before saving, and the button says so too', async () => {
    const monday = new Date();
    monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7));
    monday.setHours(16, 0, 0, 0);
    appointments = [{
      id: 'ap', clinicId: 'c1', patientId: null, patientName: 'P', patientPhone: '', therapistId: 'th1',
      scheduledAt: monday.toISOString(), durationMinutes: 30, status: 'confirmed', requestId: null, visitId: null,
      rescheduleCount: 0, previousScheduledAt: null, createdAt: '', updatedAt: '',
    } as Appointment];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Morning');
    pick('All open days');
    expect(screen.getByTestId('outside-note')).toHaveTextContent('1 upcoming appointment falls outside these hours');
    expect(assignShift).not.toHaveBeenCalled();
    pick('Save anyway');
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(1));
    expect(assignShift.mock.calls[0][0]).toMatchObject({ weekdays: [1, 2, 3, 4, 5, 6], replacesId: null });
  });

  it('lunch time must fit the shift, and one that fits is saved with it', async () => {
    assignments = [approvedRow([1])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Morning');
    pick('Change lunch time');
    fireEvent.change(screen.getByLabelText(/Lunch starts at/), { target: { value: '13:45' } });
    expect(screen.getByText(/Lunch must fit inside/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Lunch starts at/), { target: { value: '12:00' } });
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledWith(expect.objectContaining({ weekdays: [1], breakStartMinute: 720, replacesId: 'a1' })));
  });

  it('says when a change they asked for is still waiting', () => {
    assignments = [approvedRow([1, 2]), { ...approvedRow([3]), id: 'p', status: 'pending' }];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    expect(screen.queryByText(/still waiting/)).toBeNull();
    pick('Off');
    tap('Monday');
    expect(screen.getByText('A change they asked for is still waiting. Saving closes it.')).toBeInTheDocument();
  });

  it('someone on an inactive type keeps those days until something else is picked for them', async () => {
    templates = [{ ...morning, active: false }, evening];
    assignments = [row('r1', [1, 2])];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    expect(screen.getByTestId('hidden-type-note')).toHaveTextContent('Morning is inactive');
    expect(screen.queryByRole('button', { name: 'Morning' })).toBeNull();
    pick('Evening');
    tap('Monday', 'Tuesday');
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledTimes(1));
    expect(assignShift.mock.calls[0][0]).toMatchObject({ shiftTemplateId: 't2', replacesId: 'r1', weekdays: [1, 2] });
  });

  it('a week saved as times alone can be made to follow its shift types without changing a day', async () => {
    assignments = [{ id: 'c', clinicId: 'c1', therapistId: 'th1', shiftTemplateId: null, customHours: { '1': [[evening.startMinute, evening.endMinute]], '6': [[600, 700]] }, weekdays: null, breakStartMinute: null, status: 'approved' } as unknown as TherapistShiftAssignment];
    therapists = therapists.map((t) => (t.id === 'th1' ? { ...t, workingHours: { '1': [[evening.startMinute, evening.endMinute]], '6': [[600, 700]] } as WorkingHours } : t));
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    pick('Make them follow');
    save();
    await waitFor(() => expect(assignCustomHours).toHaveBeenCalledWith('th1', { '1': [[evening.startMinute, evening.endMinute]], '6': [[600, 700]] }, { '1': { templateId: evening.id, breakStartMinute: null } }));
  });

  it('two different Custom times on two days are both saved, and a day with its own times opens ready to change', async () => {
    therapists[0] = { ...therapists[0], workingHours: { '1': [[540, 780]], '2': [[600, 900]] } } as Therapist;
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    tap('Tuesday');
    expect(screen.getByLabelText('Starts')).toHaveValue('10:00');
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '16:00' } });
    tap('Tuesday');
    pick('Load 9–1');
    tap('Friday');
    save();
    await waitFor(() => expect(assignCustomHours).toHaveBeenCalledWith('th1', { '1': [[540, 780]], '2': [[600, 960]], '5': [[540, 780]] }, {}));
  });

  it('someone on clinic hours given a shift on some days: says the rest stay, and can set them off in one tap', async () => {
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Morning');
    tap('Monday', 'Tuesday', 'Wednesday');
    expect(screen.getByTestId('still-clinic')).toHaveTextContent('Thu–Sat stay on clinic hours.');
    pick('Set them off');
    expect(screen.queryByTestId('still-clinic')).toBeNull();
    save();
    await waitFor(() => expect(assignShift).toHaveBeenCalledWith(expect.objectContaining({ shiftTemplateId: 't1', weekdays: [1, 2, 3] })));
    expect(assignCustomHours).not.toHaveBeenCalled();
  });

  it('a save that stops half way says part of it is in, not that nothing was saved', async () => {
    assignments = [approvedRow([1, 2]), { ...approvedRow([4, 5], 't2'), id: 'a2' }];
    assignShift.mockResolvedValueOnce('x').mockRejectedValueOnce(new Error('offline'));
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Off');
    tap('Tuesday', 'Friday');
    save();
    expect(await screen.findByText(/Only part of this was saved/)).toBeInTheDocument();
  });

  it('a refusal is shown and the sheet stays open', async () => {
    assignShift.mockRejectedValue(new Error('Not allowed.'));
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    pick('Morning');
    pick('All open days');
    save();
    expect(await screen.findByText('Not saved: Not allowed.')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('ShiftSheet — several people', () => {
  const ramesh = { id: 's1', clinicId: 'c1', userId: null, name: 'Ramesh', roleKind: 'front_desk', phone: null, joinedDate: null, shiftSchedule: { sat: { kind: 'off' } }, active: true, deleted: false, updatedAt: '' } as unknown as ClinicStaff;

  it('sets the tapped days for everyone picked, and an untouched day keeps what each has', async () => {
    assignments = [row('r1', [1, 2, 3, 6])];
    render(<ShiftSheet open therapistId={null} staff={[ramesh]} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Set shifts for several' })).toBeInTheDocument();
    expect(day('Monday')).toHaveAccessibleName('Monday: no change');
    pick('Dr Prem');
    pick('Ramesh');
    pick('Evening');
    tap('Monday', 'Tuesday', 'Wednesday');
    expect(screen.getByTestId('what-changes')).toHaveTextContent('Mon–Wed: Evening 2–7');
    pick('Save for 2');
    await waitFor(() => expect(updateShifts).toHaveBeenCalledTimes(1));
    expect(assignShift).toHaveBeenCalledTimes(1);
    expect(assignShift.mock.calls[0][0]).toMatchObject({ therapistId: 'th1', shiftTemplateId: 't2', weekdays: [1, 2, 3] }); // Saturday stays Morning: the server only trims
    const evening2 = { kind: 'template', templateId: 't2' };
    expect(updateShifts).toHaveBeenCalledWith('s1', { mon: evening2, tue: evening2, wed: evening2, sat: { kind: 'off' } });
  });

  it('one person fails: the others are saved, and only that person stays picked for another try', async () => {
    assignShift.mockImplementation(async (a: { therapistId: string }) => {
      if (a.therapistId === 'th2') throw new Error('offline');
    });
    render(<ShiftSheet open therapistId={null} onClose={vi.fn()} />);
    pick('Dr Prem');
    pick('Dr Kiran');
    pick('Morning');
    pick('All open days');
    pick('Save for 2');
    expect(await screen.findByText('Not saved: offline')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dr Prem' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Dr Kiran' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a lunch moved for several people is said before saving', () => {
    assignments = [row('r1', [1])];
    render(<ShiftSheet open therapistId={null} onClose={vi.fn()} />);
    pick('Dr Prem');
    pick('Morning');
    pick('Change lunch time');
    fireEvent.change(screen.getByLabelText(/Lunch starts at/), { target: { value: '12:00' } });
    expect(screen.getByTestId('what-changes')).toHaveTextContent('Lunch on Morning: 12:00 PM – 12:30 PM');
  });

  it('offers active people only; an inactive therapist still opens on their own', () => {
    therapists = [{ ...therapists[0], active: false }, therapists[1]];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Shifts · Dr Prem' })).toBeInTheDocument();
    cleanup();
    render(<ShiftSheet open therapistId={null} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Dr Prem' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Dr Kiran' })).toBeInTheDocument();
  });

  it('with no shift types yet, Custom, Off and Clinic hours still work', () => {
    templates = [];
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    pick('Custom');
    tap('Monday');
    expect(day('Monday')).toHaveAccessibleName('Monday: Custom, 9–6');
  });
});

describe('ShiftSheet — from which day new hours count', () => {
  const iso = (daysAgo: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() - daysAgo * 86_400_000));
  const field = () => screen.getByLabelText(/These hours count from/) as HTMLInputElement;
  const offFriday = () => {
    pick('Off');
    tap('Friday');
  };
  beforeEach(() => {
    assignments = [approvedRow([1, 2, 3, 4, 5])];
  });

  it('starts on today, and then nothing more is sent', async () => {
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    expect(screen.queryByTestId('hours-start')).toBeNull();
    offFriday();
    expect(field().value).toBe(iso(0));
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(setStart).not.toHaveBeenCalled();
  });

  it('an earlier day is sent once the hours are saved', async () => {
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    offFriday();
    fireEvent.change(field(), { target: { value: iso(10) } });
    expect(screen.getByTestId('hours-start')).toHaveTextContent(/is worked out again/);
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(setStart).toHaveBeenCalledWith('c1', [{ kind: 'therapist', id: 'th1' }], iso(10));
    expect(assignShift.mock.invocationCallOrder[0]).toBeLessThan(setStart.mock.invocationCallOrder[0]);
  });

  it.each([['tomorrow', -1], ['more than a year ago', 400]])('Save waits when the day is %s', (_n, ago) => {
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    offFriday();
    fireEvent.change(field(), { target: { value: iso(ago) } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('when only the day failed it says so, and Save sends just the day again', async () => {
    setStart.mockRejectedValueOnce(new Error('Failed to fetch'));
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    offFriday();
    fireEvent.change(field(), { target: { value: iso(10) } });
    save();
    expect(await screen.findByText(/The hours are saved, but attendance counts them from today/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(setStart).toHaveBeenCalledTimes(2);
  });

  it('is not asked with attendance off, nor of a manager about themselves', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: true });
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    offFriday();
    expect(screen.queryByTestId('hours-start')).toBeNull();
    cleanup();
    perms.mockReturnValue({ canManageHr: true, isAdmin: false });
    therapists[0] = { ...therapists[0], userId: 'me' };
    render(<ShiftSheet open therapistId="th1" onClose={vi.fn()} />);
    offFriday();
    expect(screen.queryByTestId('hours-start')).toBeNull();
    expect(screen.getByText(/An admin can set an earlier day/)).toBeInTheDocument();
  });

  it('a wrong start day can be put right later, hours untouched', async () => {
    const onClose = vi.fn();
    render(<ShiftSheet open therapistId="th1" onClose={onClose} />);
    pick('Change the day these hours count from');
    fireEvent.change(field(), { target: { value: iso(5) } });
    setStart.mockResolvedValueOnce(false);
    save();
    expect(await screen.findByText(/No earlier hours are kept for Dr Prem/)).toBeInTheDocument();
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(assignShift).not.toHaveBeenCalled();
    expect(assignCustomHours).not.toHaveBeenCalled();
  });
});
