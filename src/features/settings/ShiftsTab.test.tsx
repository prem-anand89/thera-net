// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ClinicStaff } from '@/domain/clinicStaff';
import type { Clinic, ShiftTemplate, Therapist, TherapistShiftAssignment } from '@/domain/types';
import { ShiftsTab } from './ShiftsTab';

let therapists: Therapist[];
let templates: ShiftTemplate[];
let assignments: TherapistShiftAssignment[];
let clinic: Clinic;
let hr = true;
const staffList = vi.fn();

vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (query: () => unknown) => query() }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canManageHr: hr }) }));
vi.mock('@/lib/errors', () => ({ toFriendlyMessage: (e: Error) => e.message }));
vi.mock('@/lib/supabase', () => ({ publicTherapistPhotoUrl: () => null, getSupabase: () => null }));
vi.mock('./ShiftSheet', () => ({ ShiftSheet: ({ therapistId, staffId }: { therapistId: string | null; staffId?: string | null }) => <p>SHEET {therapistId ?? staffId ?? 'several'}</p> }));
vi.mock('./ShiftTemplatesSection', () => ({ ShiftTemplatesSection: () => <p>SHIFT TYPES</p> }));
vi.mock('./SoloWorkingHours', () => ({ SoloWorkingHours: () => <p>SOLO WEEK</p> }));
vi.mock('@/services', () => ({
  repos: { therapists: { list: () => therapists }, shiftTemplates: { list: () => templates }, therapistShiftAssignments: { listByClinic: () => assignments } },
  clinicStaffService: { list: (...a: unknown[]) => staffList(...a) },
}));

const person = (id: string, name: string, workingHours: unknown = null) => ({ id, clinicId: 'c1', name, active: true, workingHours, updatedAt: '' }) as Therapist;
const morning = { id: 'm', clinicId: 'c1', name: 'Morning', startMinute: 540, endMinute: 780, breakDurationMinutes: 0, defaultBreakStartMinute: null, active: true, updatedAt: '' } as ShiftTemplate;
const on = (therapistId: string, weekdays: number[]) => ({ id: `r-${therapistId}`, clinicId: 'c1', therapistId, shiftTemplateId: 'm', customHours: null, weekdays, breakStartMinute: null, status: 'approved', createdAt: '1', updatedAt: '' }) as TherapistShiftAssignment;
const ramesh = { id: 's1', clinicId: 'c1', name: 'Ramesh', roleKind: 'front_desk', shiftSchedule: {}, active: true, deleted: false } as unknown as ClinicStaff;

beforeEach(() => {
  hr = true;
  clinic = { id: 'c1', name: 'Clinic', bookingStartHour: 9, bookingEndHour: 18, closedWeekdays: [0] } as Clinic;
  templates = [morning];
  therapists = [person('a', 'Asha', Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, [[540, 780]]]))), person('b', 'Bela', { '1': [[840, 1080]] })];
  assignments = [on('a', [1, 2, 3, 4, 5])];
  staffList.mockResolvedValue([ramesh]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const phone = () => within(screen.getByTestId('week-phone'));
const table = () => within(screen.getByTestId('week-table'));

describe('ShiftsTab — by person', () => {
  it('lists therapists and support staff with their week, hours and the shift types used', async () => {
    render(<ShiftsTab />);
    expect(await phone().findByText('Ramesh')).toBeInTheDocument();
    const asha = phone().getByRole('list', { name: "Asha's week" });
    expect(within(asha).getByLabelText('Monday: Morning, 9–1')).toHaveTextContent('M');
    expect(within(asha).getByLabelText('Saturday: Off')).toBeInTheDocument();
    expect(phone().getByText('20h')).toBeInTheDocument();
    expect(within(phone().getByRole('list', { name: "Bela's week" })).getByLabelText('Monday: Custom, 2–6')).toBeInTheDocument();
    // The same people in one table from the tablet width.
    for (const name of ['Asha', 'Bela', 'Ramesh']) expect(table().getByRole('button', { name: `Change ${name}'s shifts` })).toBeInTheDocument();
    expect(table().getByLabelText('Monday: Clinic hours, 9–6')).toHaveTextContent('Clinic');
  });

  it('counts the therapists each day (not support staff) and names the days with none', async () => {
    render(<ShiftsTab />);
    await phone().findByText('Ramesh');
    expect(phone().getByRole('img', { name: 'Monday: 2 therapists' })).toHaveTextContent('2');
    expect(phone().getByRole('img', { name: 'Tuesday: 1 therapist' })).toBeInTheDocument();
    expect(phone().getByRole('img', { name: 'Saturday: no therapist' })).toHaveTextContent('None');
    expect(phone().getByRole('img', { name: 'Sunday: clinic closed' })).toHaveTextContent('Shut');
    expect(screen.getByTestId('gap-note')).toHaveTextContent('No therapist: Sat.');
  });

  it('a clinic that shuts at midday also hears which session nobody covers', () => {
    clinic = { ...clinic, operatingHours: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [String(d), [[540, 780], [960, 1200]]])), closedWeekdays: [0, 6] } as unknown as Clinic;
    render(<ShiftsTab />);
    expect(screen.getByTestId('gap-note')).toHaveTextContent('No therapist: Tue–Fri evening.');
  });

  it('a tap on a person opens their sheet; Set for several opens one for everyone', async () => {
    render(<ShiftsTab />);
    fireEvent.click(await phone().findByRole('button', { name: "Change Ramesh's shifts" }));
    expect(screen.getByText('SHEET s1')).toBeInTheDocument();
    cleanup();
    render(<ShiftsTab />);
    fireEvent.click(phone().getByRole('button', { name: "Change Bela's shifts" }));
    expect(screen.getByText('SHEET b')).toBeInTheDocument();
    cleanup();
    render(<ShiftsTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Set for several' }));
    expect(screen.getByText('SHEET several')).toBeInTheDocument();
  });
});

describe('ShiftsTab — by day', () => {
  it('draws who works, names who is off, and says when no therapist is there', async () => {
    render(<ShiftsTab />);
    await phone().findByText('Ramesh');
    fireEvent.click(screen.getByRole('button', { name: 'By day' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tuesday' }));
    expect(screen.getByTestId('day-gap')).toHaveTextContent('No therapist 1–6.');
    expect(screen.getByRole('button', { name: "Change Asha's shifts" })).toHaveTextContent('Morning');
    expect(screen.getByText('Off: Bela')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Monday' }));
    expect(screen.getByTestId('day-gap')).toHaveTextContent('No therapist 1–2.');
    fireEvent.click(screen.getByRole('button', { name: 'Saturday' }));
    expect(screen.getByTestId('day-gap')).toHaveTextContent('No therapist on Saturday.');
    fireEvent.click(screen.getByRole('button', { name: 'Sunday' }));
    expect(screen.getByText('The clinic is closed on Sundays.')).toBeInTheDocument();
    expect(screen.queryByTestId('day-gap')).toBeNull();
  });

  it('a lunch break is not a gap in cover', () => {
    therapists = [person('a', 'Asha', { '1': [[540, 780], [840, 1080]] }), person('b', 'Bela', {})];
    assignments = [];
    render(<ShiftsTab />);
    fireEvent.click(screen.getByRole('button', { name: 'By day' }));
    fireEvent.click(screen.getByRole('button', { name: 'Monday' }));
    expect(screen.queryByTestId('day-gap')).toBeNull();
  });
});

describe('ShiftsTab — clinics', () => {
  it('shift types are the second part', () => {
    render(<ShiftsTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Shift types' }));
    expect(screen.getByText('SHIFT TYPES')).toBeInTheDocument();
    expect(screen.queryByTestId('shift-week')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set for several' })).toBeNull();
  });

  it('without HR support staff are never read, and the therapists still show', () => {
    hr = false;
    render(<ShiftsTab />);
    expect(staffList).not.toHaveBeenCalled();
    expect(phone().getByText('Asha')).toBeInTheDocument();
    expect(phone().queryByText('Support & front desk')).toBeNull();
  });

  it('support staff that cannot be read: says so, the therapists still show', async () => {
    staffList.mockRejectedValue(new Error('offline'));
    render(<ShiftsTab />);
    expect(await screen.findByText('offline')).toBeInTheDocument();
    expect(phone().getByText('Asha')).toBeInTheDocument();
  });

  it('one therapist alone gets just their week; with support staff, the full list', async () => {
    therapists = [therapists[0]];
    staffList.mockResolvedValue([]);
    const { unmount } = render(<ShiftsTab />);
    expect(await screen.findByText('SOLO WEEK')).toBeInTheDocument();
    expect(screen.queryByTestId('shift-week')).toBeNull();
    unmount();
    staffList.mockResolvedValue([ramesh]);
    render(<ShiftsTab />);
    expect(await phoneRamesh()).toBeInTheDocument();
    expect(screen.queryByText('SOLO WEEK')).toBeNull();
  });
});
const phoneRamesh = async () => within(await screen.findByTestId('week-phone')).findByText('Ramesh');
