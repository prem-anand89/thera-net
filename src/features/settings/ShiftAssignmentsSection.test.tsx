// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PendingShiftRequestsStrip } from './PendingShiftRequestsStrip';
import { ShiftAssignmentsSection } from './ShiftAssignmentsSection';
import type { Appointment, Clinic, ShiftTemplate, Therapist, TherapistShiftAssignment } from '@/domain/types';

let therapists: Therapist[];
let templates: ShiftTemplate[];
let assignments: TherapistShiftAssignment[];
let clinic: Clinic;
let appointments: Appointment[] | undefined = [];

vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (query: () => unknown) => query() }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock('@/features/team/people/PersonLink', () => ({ PersonLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));

const approveShiftAssignment = vi.fn();
const declineShiftAssignment = vi.fn();
const assignShift = vi.fn();
const assignCustomHours = vi.fn();

vi.mock('@/lib/errors', () => ({ toFriendlyMessage: (e: Error) => e.message }));

vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => therapists },
    shiftTemplates: { list: () => templates },
    therapistShiftAssignments: { listByClinic: () => assignments },
    appointments: { listByClinic: () => appointments },
  },
  bookingService: {
    assignShift: (...a: unknown[]) => assignShift(...a),
    assignCustomHours: (...a: unknown[]) => assignCustomHours(...a),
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

describe('ShiftAssignmentsSection', () => {
  beforeEach(() => {
    clinic = {
      id: 'c1',
      name: 'Physio Clinic',
      bookingStartHour: 9,
      bookingEndHour: 18,
      closedWeekdays: [0], // Sun closed
    } as Clinic;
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

  it('leaves requests to Approvals: the section itself never lists them', () => {
    therapists = [{ id: 'th1', clinicId: 'c1', name: 'Priya', active: true, userId: null, updatedAt: '' } as Therapist, { id: 'th-extra', clinicId: 'c1', name: 'Dr Extra', active: true, userId: null, updatedAt: '' } as Therapist];
    templates = [];
    assignments = [{ id: 'a1', clinicId: 'c1', therapistId: 'th1', shiftTemplateId: null, customHours: null, weekdays: [1], breakStartMinute: null, status: 'pending', note: null, decisionNote: null, requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '', updatedAt: '' }];

    render(<ShiftAssignmentsSection />);
    expect(screen.queryByTestId('pending-requests-strip')).not.toBeInTheDocument();
    expect(screen.getByTestId('shift-coverage-grid')).toBeInTheDocument();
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

  it('renders weekly coverage grid with therapist rows and weekly total hours', () => {
    therapists = [
      { id: 'th1', clinicId: 'c1', name: 'Priya Sharma', active: true, updatedAt: '' } as Therapist,
      { id: 'th-extra', clinicId: 'c1', name: 'Dr Extra', active: true, userId: null, updatedAt: '' } as Therapist,
    ];
    templates = [
      {
        id: 't1',
        clinicId: 'c1',
        name: 'General Shift',
        startMinute: 540,
        endMinute: 1020,
        breakDurationMinutes: 60,
        defaultBreakStartMinute: 780,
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
        weekdays: [1, 2, 3, 4, 5], // Mon to Fri
        breakStartMinute: null,
        status: 'approved',
        note: null,
        decisionNote: null,
        requestedBy: null,
        decidedBy: null,
        decidedAt: null,
        createdAt: '',
        updatedAt: '',
      },
    ];

    clinic.closedWeekdays = [6, 0];
    render(<ShiftAssignmentsSection />);
    expect(screen.getByText('Weekly shifts')).toBeInTheDocument();
    expect(screen.getAllByText('Priya Sharma').length).toBeGreaterThanOrEqual(1);

    // 5 shifts * 7h = 35h
    expect(screen.getAllByText('35h').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('5 days').length).toBeGreaterThanOrEqual(1);
  });

  it('opens the person sheet on clicking Edit next to therapist name', () => {
    therapists = [
      { id: 'th1', clinicId: 'c1', name: 'Dr Prem', active: true, updatedAt: '' } as Therapist,
      { id: 'th-extra', clinicId: 'c1', name: 'Dr Extra', active: true, userId: null, updatedAt: '' } as Therapist,
    ];
    templates = [
      {
        id: 't1',
        clinicId: 'c1',
        name: 'Morning Shift',
        startMinute: 540,
        endMinute: 840,
        breakDurationMinutes: 0,
        defaultBreakStartMinute: null,
        active: true,
        updatedAt: '',
      },
    ];
    assignments = [];

    render(<ShiftAssignmentsSection />);

    // Click Edit button for Dr Prem (first of desktop/mobile views)
    const editBtn = screen.getAllByLabelText(/Edit Dr Prem's schedule/i)[0]!;
    fireEvent.click(editBtn);

    // The person sheet opens for Dr Prem
    expect(screen.getByRole('dialog', { name: 'Working hours · Dr Prem' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Clinic hours' })).toHaveAttribute('aria-checked', 'true');
  });

  it('one therapist: a Working hours card with their week, not the roster tools', () => {
    therapists = [{ id: 'th1', clinicId: 'c1', name: 'Dr Prem', active: true, updatedAt: '' } as Therapist];
    templates = [];
    assignments = [];
    render(<ShiftAssignmentsSection />);
    expect(screen.getByRole('heading', { name: 'Working hours' })).toBeInTheDocument();
    expect(screen.queryByText('Weekly shifts')).toBeNull();
    expect(screen.queryByRole('button', { name: '+ Assign shift' })).toBeNull();
    const week = screen.getByTestId('solo-working-hours');
    expect(week).toHaveTextContent('Monday');
    expect(week).toHaveTextContent('Sunday');
    expect(week).toHaveTextContent('Clinic closed');
    fireEvent.click(screen.getByRole('button', { name: 'Edit hours' }));
    expect(screen.getByRole('dialog', { name: 'Working hours · Dr Prem' })).toBeInTheDocument();
    // No shift types yet: only Own hours | Clinic hours.
    expect(screen.queryByRole('radio', { name: 'Shift type' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Own hours' })).toBeInTheDocument();
  });

  it('two therapists: the full Weekly shifts card', () => {
    therapists = [
      { id: 'th1', clinicId: 'c1', name: 'Dr Prem', active: true, updatedAt: '' } as Therapist,
      { id: 'th2', clinicId: 'c1', name: 'Dr Kiran', active: true, updatedAt: '' } as Therapist,
    ];
    templates = [];
    assignments = [];
    render(<ShiftAssignmentsSection />);
    expect(screen.getByText('Weekly shifts')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Working hours' })).toBeNull();
  });

  it('under today’s table the cards fold, and a link to the shifts opens them once and scrolls there', async () => {
    window.localStorage.setItem('thera.shifts.weekly', 'collapsed');
    therapists = [{ id: 't1', name: 'Asha', active: true }, { id: 't2', name: 'Ben', active: true }] as Therapist[];
    templates = [];
    assignments = [];
    const { unmount } = render(<ShiftAssignmentsSection folding />);
    expect(screen.queryByRole('grid')).toBeNull();
    unmount();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const onRevealed = vi.fn();
    render(<ShiftAssignmentsSection folding reveal onRevealed={onRevealed} />);
    expect(await screen.findByRole('grid')).toBeInTheDocument();
    await vi.waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
    expect(onRevealed).toHaveBeenCalledTimes(1);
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

  it('dropping a day of the shift they are on: says it goes off and who is booked', () => {
    appointments = [saturday];
    const strip = show(row({ id: 'p', status: 'pending', weekdays: [1, 2, 3, 4, 5] }));
    expect(strip).toHaveTextContent('Takes Sat off');
    expect(strip).not.toHaveTextContent('Stays on');
    expect(strip).toHaveTextContent('1 upcoming appointment would fall outside these hours');
  });

  it('asking for another shift: says which days stay on the old one, with no booking warning for them', () => {
    appointments = [saturday];
    const strip = show(row({ id: 'p', status: 'pending', shiftTemplateId: 't2', weekdays: [1, 2, 3, 4, 5] }));
    expect(strip).toHaveTextContent('Stays on Morning on Sat');
    expect(strip).not.toHaveTextContent('Takes');
    expect(strip).not.toHaveTextContent('would fall outside');
  });

  it('own hours: days left out go off', () => {
    const strip = show(row({ id: 'p', status: 'pending', shiftTemplateId: null, weekdays: null, customHours: { '1': [[540, 780]] } }));
    expect(strip).toHaveTextContent('Takes Tue–Sat off');
  });

  it('waits for the bookings to be read before Approve can be pressed', () => {
    appointments = undefined;
    show(row({ id: 'p', status: 'pending' }));
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });
});
