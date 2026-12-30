// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PendingShiftRequestsStrip } from './PendingShiftRequestsStrip';
import type { Appointment, Clinic, ShiftTemplate, Therapist, TherapistShiftAssignment } from '@/domain/types';

let therapists: Therapist[];
let templates: ShiftTemplate[];
let assignments: TherapistShiftAssignment[];
let clinic: Clinic;
let appointments: Appointment[] | undefined = [];

vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (query: () => unknown) => query() }));
const perms = { canManageHr: false, isAdmin: true };
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
const setStart = vi.fn();
vi.mock('@/services/hoursHistoryService', () => ({ hoursHistoryService: { setStart: (...a: unknown[]) => setStart(...a) } }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children, search }: { children: React.ReactNode; search: Record<string, string> }) => <a href={`?${new URLSearchParams(search)}`}>{children}</a> }));
vi.mock('@/lib/supabase', () => ({ publicTherapistPhotoUrl: () => null, getSupabase: () => null }));
vi.mock('@/features/team/people/PersonLink', () => ({ PersonLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));

const approveShiftAssignment = vi.fn();
const declineShiftAssignment = vi.fn();

vi.mock('@/lib/errors', () => ({ toFriendlyMessage: (e: Error) => e.message }));

vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => therapists },
    shiftTemplates: { list: () => templates },
    therapistShiftAssignments: { listByClinic: () => assignments },
    appointments: { listByClinic: () => appointments },
  },
  bookingService: { readBack: async () => undefined,
    approveShiftAssignment: (...a: unknown[]) => approveShiftAssignment(...a),
    declineShiftAssignment: (...a: unknown[]) => declineShiftAssignment(...a),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  appointments = [];
});

/** The shift requests as Approvals shows them. */
const renderRequests = () => render(<PendingShiftRequestsStrip requests={assignments} therapists={therapists} templates={templates} />);

describe('PendingShiftRequestsStrip', () => {
  beforeEach(() => {
    clinic = { id: 'c1', name: 'Physio Clinic', bookingStartHour: 9, bookingEndHour: 18, closedWeekdays: [0] } as Clinic;
  });

  it('lists a shift request with Approve and Decline actions', () => {
    therapists = [{ id: 'th1', clinicId: 'c1', name: 'Priya', active: true, userId: null, updatedAt: '' } as Therapist];
    templates = [
      {
        id: 't1',
        clinicId: 'c1',
        name: 'Morning',
        startMinute: 540,
        endMinute: 780,
        breakDurationMinutes: 0,
        defaultBreakStartMinute: null,
        active: true,
        updatedAt: '',
      },
    ];
    assignments = [
      {
        id: 'a1',
        clinicId: 'c1',
        therapistId: 'th1',
        shiftTemplateId: 't1',
        customHours: null,
        weekdays: [1, 3],
        breakStartMinute: null,
        status: 'pending',
        note: 'Swapping shifts',
        decisionNote: null,
        requestedBy: null,
        decidedBy: null,
        decidedAt: null,
        createdAt: '',
        updatedAt: '',
      },
    ];

    renderRequests();
    const strip = screen.getByTestId('pending-requests-strip');
    expect(strip).toHaveTextContent(/Shift requests/);
    expect(strip).toHaveTextContent(/Priya/);
    expect(strip).toHaveTextContent(/“Swapping shifts”/);

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(approveShiftAssignment).toHaveBeenCalledWith('a1');
  });

  it('passes the decline reason through when declining a request', () => {
    therapists = [{ id: 'th1', clinicId: 'c1', name: 'Priya', active: true, userId: null, updatedAt: '' } as Therapist];
    templates = [];
    assignments = [
      {
        id: 'a2',
        clinicId: 'c1',
        therapistId: 'th1',
        shiftTemplateId: null,
        customHours: { '1': [[540, 780]] },
        weekdays: null,
        breakStartMinute: null,
        status: 'pending',
        note: null,
        decisionNote: null,
        requestedBy: null,
        decidedBy: null,
        decidedAt: null,
        createdAt: '',
        updatedAt: '',
      },
    ];

    renderRequests();
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    fireEvent.change(screen.getByLabelText('Decline reason for Priya'), {
      target: { value: 'Staff shortage on Mondays' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Decline shift' }));
    expect(declineShiftAssignment).toHaveBeenCalledWith('a2', 'Staff shortage on Mondays');
  });

  it('blocks a second Approve tap while the first is in flight', async () => {
    therapists = [{ id: 'th1', clinicId: 'c1', name: 'Priya', active: true, userId: null, updatedAt: '' } as Therapist];
    templates = [];
    assignments = [
      {
        id: 'a3',
        clinicId: 'c1',
        therapistId: 'th1',
        shiftTemplateId: null,
        customHours: null,
        weekdays: null,
        breakStartMinute: null,
        status: 'pending',
        note: null,
        decisionNote: null,
        requestedBy: null,
        decidedBy: null,
        decidedAt: null,
        createdAt: '',
        updatedAt: '',
      },
    ];
    let reject!: (e: Error) => void;
    approveShiftAssignment.mockImplementationOnce(
      () =>
        new Promise((_, r) => {
          reject = r;
        })
    );

    renderRequests();
    const approve = screen.getByRole('button', { name: 'Approve' });
    fireEvent.click(approve);
    fireEvent.click(approve);
    expect(approveShiftAssignment).toHaveBeenCalledTimes(1);
    expect(approve).toBeDisabled();

    await act(async () => {
      reject(new Error('This request has already been actioned.'));
    });
    expect(await screen.findByText(/This request has already been actioned/)).toBeInTheDocument();
  });
});

describe('PendingShiftRequestsStrip — what approving changes', () => {
  const morning = { id: 't1', clinicId: 'c1', name: 'Morning', startMinute: 540, endMinute: 780, breakDurationMinutes: 0, defaultBreakStartMinute: null, active: true, updatedAt: '' } as ShiftTemplate;
  const evening = { ...morning, id: 't2', name: 'Evening', startMinute: 900, endMinute: 1140 };
  const row = (o: Partial<TherapistShiftAssignment>) =>
    ({ id: 'r', clinicId: 'c1', therapistId: 'th1', shiftTemplateId: 't1', customHours: null, weekdays: [1], breakStartMinute: null, status: 'approved', note: null, createdAt: '', updatedAt: '', ...o }) as TherapistShiftAssignment;
  // 2099-06-06 is a Saturday.
  const saturday = { id: 'b1', clinicId: 'c1', therapistId: 'th1', status: 'confirmed', scheduledAt: new Date('2099-06-06T10:00:00').toISOString(), durationMinutes: 30 } as unknown as Appointment;
  const show = (request: TherapistShiftAssignment) => {
    assignments = [row({ id: 'now', weekdays: [1, 2, 3, 4, 5, 6] }), request];
    render(<PendingShiftRequestsStrip requests={[request]} therapists={therapists} templates={templates} />);
    return screen.getByTestId('pending-requests-strip');
  };
  beforeEach(() => {
    clinic = { id: 'c1', name: 'Physio Clinic', bookingStartHour: 9, bookingEndHour: 19, closedWeekdays: [0] } as Clinic;
    templates = [morning, evening];
    const day: [number, number][] = [[540, 780]];
    therapists = [{ id: 'th1', clinicId: 'c1', name: 'Priya', active: true, updatedAt: '', workingHours: { '1': day, '2': day, '3': day, '4': day, '5': day, '6': day } } as Therapist];
  });

  it('shows the week now and the week asked for, the change in words, and who is booked', () => {
    appointments = [saturday];
    const strip = show(row({ id: 'p', status: 'pending', weekdays: [1, 2, 3, 4, 5] }));
    expect(within(screen.getByRole('list', { name: "Priya's week now" })).getByLabelText('Saturday: Morning, 9–1')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'The week Priya asked for' })).getByLabelText('Saturday: Off')).toBeInTheDocument();
    expect(strip).toHaveTextContent('Sat: Morning 9–1 to off');
    expect(strip).toHaveTextContent('1 upcoming appointment falls outside these hours');
    expect(screen.getByRole('link', { name: 'See the first' })).toHaveAttribute('href', '?tab=bookings&date=2099-06-06&therapist=th1');
    expect(strip).toHaveTextContent('No other therapist works Sat.');
  });

  it('says nothing about cover when someone else works that day', () => {
    therapists = [...therapists, { id: 'th2', clinicId: 'c1', name: 'Bela', active: true, updatedAt: '', workingHours: null } as Therapist];
    expect(show(row({ id: 'p', status: 'pending', weekdays: [1, 2, 3, 4, 5] }))).not.toHaveTextContent('No other therapist');
  });

  it('asking for another shift on some days: the other days stay, with no booking warning for them', () => {
    appointments = [saturday];
    const strip = show(row({ id: 'p', status: 'pending', shiftTemplateId: 't2', weekdays: [1, 2, 3, 4, 5] }));
    expect(strip).toHaveTextContent('Mon–Fri: Morning 9–1 to Evening 3–7');
    expect(strip).not.toHaveTextContent('Sat:');
    expect(strip).not.toHaveTextContent('falls outside');
  });

  it('Custom times: days left out go off, and a mix with a shift type says it is saved as times', () => {
    const strip = show(row({ id: 'p', status: 'pending', shiftTemplateId: null, weekdays: null, customHours: { '1': [[540, 780]], '2': [[600, 720]] } }));
    expect(strip).toHaveTextContent('Tue: Morning 9–1 to Custom 10–12');
    expect(strip).toHaveTextContent('Wed–Sat: Morning 9–1 to off');
    expect(strip).toHaveTextContent('These days are saved as times');
  });

  it('a shift type that was deleted since: says so, and can still be declined', () => {
    const strip = show(row({ id: 'p', status: 'pending', shiftTemplateId: 'gone' }));
    expect(strip).toHaveTextContent('This asks for a shift type that no longer exists.');
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
  });

  it('waits for the bookings to be read before Approve can be pressed', () => {
    appointments = undefined;
    show(row({ id: 'p', status: 'pending' }));
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });
});

describe('PendingShiftRequestsStrip — from which day the hours count', () => {
  it('sends an earlier day once the request is approved', async () => {
    perms.canManageHr = true;
    clinic = { id: 'c1', name: 'Physio Clinic', bookingStartHour: 9, bookingEndHour: 18, closedWeekdays: [0] } as Clinic;
    therapists = [{ id: 'th1', clinicId: 'c1', name: 'Priya', active: true, userId: null, updatedAt: '' } as Therapist];
    templates = [];
    assignments = [{ id: 'a9', clinicId: 'c1', therapistId: 'th1', shiftTemplateId: null, customHours: { '1': [[540, 780]] }, weekdays: null, status: 'pending', note: null, createdAt: '', updatedAt: '' } as unknown as TherapistShiftAssignment];
    approveShiftAssignment.mockResolvedValue(undefined);
    renderRequests();
    const from = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() - 4 * 86_400_000));
    fireEvent.change(screen.getByLabelText(/These hours count from/), { target: { value: from } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(setStart).toHaveBeenCalledWith('c1', [{ kind: 'therapist', id: 'th1' }], from));
    expect(approveShiftAssignment).toHaveBeenCalledWith('a9');
    perms.canManageHr = false;
  });
});
