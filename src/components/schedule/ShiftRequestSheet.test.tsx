// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ShiftRequestSheet } from './ShiftRequestSheet';
import type { ShiftTemplate, TherapistShiftAssignment } from '@/domain/types';

let templates: ShiftTemplate[];
let assignments: TherapistShiftAssignment[] = [];
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (query: () => unknown) => query() }));
vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', bookingStartHour: 9, bookingEndHour: 17, closedWeekdays: [0] }),
}));
vi.mock('./BreakPlacementControl', () => ({ BreakPlacementControl: () => null }));
const requestShiftAssignment = vi.fn();
const requestCustomHours = vi.fn();
vi.mock('@/services', () => ({
  // useLiveQuery is mocked to call the querier synchronously (see
  // dexie-react-hooks mock below), so this must return a plain value
  // rather than a promise, matching ShiftTemplatesSection.test.tsx's convention.
  repos: {
    shiftTemplates: { list: () => templates },
    therapistShiftAssignments: { listByTherapist: () => assignments },
    appointments: { listByClinic: () => [] },
  },
  bookingService: { readBack: async () => undefined, requestShiftAssignment: (...a: unknown[]) => requestShiftAssignment(...a), requestCustomHours: (...a: unknown[]) => requestCustomHours(...a) },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  assignments = [];
});

describe('ShiftRequestSheet', () => {
  it('shows the week as it is now, breaks included, and the last change', () => {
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
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ];
    assignments = [
      {
        id: 'a1',
        clinicId: 'c1',
        therapistId: 'th1',
        shiftTemplateId: 't1',
        customHours: null,
        weekdays: [1, 3, 5],
        breakStartMinute: null,
        status: 'approved',
        note: null,
        decisionNote: null,
        requestedBy: null,
        decidedBy: null,
        decidedAt: null,
        createdAt: '2026-10-05T10:00:00Z',
        updatedAt: '2026-10-05T10:00:00Z',
      },
    ];
    const currentHours = {
      '1': [[540, 810], [870, 1020]] as [number, number][], // Mon: 9:00 AM – 1:30 PM, 2:30 PM – 5:00 PM
      '3': [[540, 1020]] as [number, number][],
      '5': [[540, 1020]] as [number, number][],
    };

    render(
      <ShiftRequestSheet
        open
        therapistId="th1"
        currentWorkingHours={currentHours}
        onClose={() => {}}
      />
    );

    const block = screen.getByTestId('current-schedule-block');
    expect(block).toBeInTheDocument();
    expect(within(block).getAllByText('General Shift')).toHaveLength(3);
    expect(screen.getByText('Changed by your clinic admin on 5 Oct 2026')).toBeInTheDocument();
    expect(screen.getAllByText('9:00 AM – 1:00 PM, 2:00 PM – 5:00 PM')[0]).toBeInTheDocument();
    expect(screen.getByText('Closed')).toBeInTheDocument(); // Sunday
  });

  it('renders pending and declined request blocks inside current schedule', () => {
    templates = [
      {
        id: 't1',
        clinicId: 'c1',
        name: 'Morning Shift',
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
        id: 'p1',
        clinicId: 'c1',
        therapistId: 'th1',
        shiftTemplateId: 't1',
        customHours: null,
        weekdays: [1, 2, 3],
        breakStartMinute: null,
        status: 'pending',
        note: null,
        decisionNote: null,
        requestedBy: 'th1',
        decidedBy: null,
        decidedAt: null,
        createdAt: '2026-10-12T10:00:00Z',
        updatedAt: '2026-10-12T10:00:00Z',
      },
    ];

    render(
      <ShiftRequestSheet
        open
        therapistId="th1"
        currentWorkingHours={null}
        onClose={() => {}}
      />
    );

    expect(screen.getByText(/Request pending: Morning Shift \(Mon–Wed\)/)).toBeInTheDocument();
    expect(screen.getByText(/Sent on 12 Oct 2026/)).toBeInTheDocument();
  });

  it('renders declined request with decision note when no newer pending request exists', () => {
    templates = [
      {
        id: 't1',
        clinicId: 'c1',
        name: 'Morning Shift',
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
        id: 'd1',
        clinicId: 'c1',
        therapistId: 'th1',
        shiftTemplateId: 't1',
        customHours: null,
        weekdays: [6],
        breakStartMinute: null,
        status: 'declined',
        note: null,
        decisionNote: 'Slot fully booked',
        requestedBy: 'th1',
        decidedBy: 'admin',
        decidedAt: '2026-10-11T12:00:00Z',
        createdAt: '2026-10-10T10:00:00Z',
        updatedAt: '2026-10-11T12:00:00Z',
      },
    ];

    render(
      <ShiftRequestSheet
        open
        therapistId="th1"
        currentWorkingHours={null}
        onClose={() => {}}
      />
    );

    expect(screen.getByText(/Declined: Morning Shift \(Sat\)/)).toBeInTheDocument();
    expect(screen.getByText(/Declined on 11 Oct 2026: “Slot fully booked”/)).toBeInTheDocument();
  });

  it('renders default schedule and no pending/declined blocks when therapist has no assignments', () => {
    templates = [];
    assignments = [];

    render(
      <ShiftRequestSheet
        open
        therapistId="th1"
        currentWorkingHours={null}
        onClose={() => {}}
      />
    );

    expect(screen.getAllByText('Clinic hours')).toHaveLength(6);
    expect(screen.queryByText(/Request pending:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Declined:/)).not.toBeInTheDocument();
  });

  it('with no shift types yet, asks for Custom times on the picked days', async () => {
    templates = [];
    render(<ShiftRequestSheet open therapistId="th1" currentWorkingHours={{ '1': [[540, 780]] }} onClose={() => {}} />);
    ask();
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    // Starts from the times they have.
    expect(screen.getByLabelText('Ends')).toHaveValue('13:00');
    tap('Tuesday');
    fireEvent.change(screen.getByLabelText('Reason (optional)'), { target: { value: ' Classes ' } });
    send();
    await screen.findByText(/sent for approval/i);
    expect(requestCustomHours).toHaveBeenCalledWith('th1', { '1': [[540, 780]], '2': [[540, 780]] }, 'Classes', {});
  });
});

const ask = () => fireEvent.click(screen.getByRole('button', { name: 'Ask for a change' }));
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
const tap = (...names: string[]) => names.forEach((n) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${n}:`) })));

describe('ShiftRequestSheet — asking for a change', () => {
  const template = (id: string, name: string, startMinute: number, endMinute: number) => ({ id, clinicId: 'c1', name, startMinute, endMinute, breakDurationMinutes: 0, defaultBreakStartMinute: null, active: true, updatedAt: '' }) as ShiftTemplate;
  const row = (id: string, shiftTemplateId: string, weekdays: number[]) => ({ id, clinicId: 'c1', therapistId: 'th1', shiftTemplateId, customHours: null, weekdays, breakStartMinute: null, status: 'approved', createdAt: '2026-10-05T10:00:00Z', updatedAt: '' }) as TherapistShiftAssignment;
  const open = (rows: TherapistShiftAssignment[]) => {
    templates = [template('t1', 'Morning', 540, 780), template('t2', 'Evening', 900, 1140)];
    assignments = rows;
    render(<ShiftRequestSheet open therapistId="th1" currentWorkingHours={null} onClose={() => {}} />);
    ask();
  };

  it('a day off is asked as the same shift on the other days', async () => {
    open([row('a', 't1', [1, 2, 3, 4, 5, 6])]);
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Off' }));
    tap('Saturday');
    expect(screen.getByTestId('request-change')).toHaveTextContent('Sat: Morning 9–1 to off');
    send();
    await waitFor(() => expect(requestShiftAssignment).toHaveBeenCalledWith({ therapistId: 'th1', shiftTemplateId: 't1', weekdays: [1, 2, 3, 4, 5], breakStartMinute: null, note: null }));
    expect(await screen.findByText(/Your hours stay the same until then/)).toBeInTheDocument();
  });

  it('a change touching two shifts goes as one week that names the shift of each day', async () => {
    open([row('a', 't1', [1, 2]), row('b', 't2', [4, 5])]);
    fireEvent.click(screen.getByRole('button', { name: 'Off' }));
    tap('Tuesday', 'Friday');
    send();
    await waitFor(() => expect(requestCustomHours).toHaveBeenCalledWith('th1', { '1': [[540, 780]], '4': [[900, 1140]] }, null, { '1': { templateId: 't1', breakStartMinute: null }, '4': { templateId: 't2', breakStartMinute: null } }));
  });

  it('cannot move lunch in the request: that is done at once in My hours', () => {
    open([row('a', 't1', [1])]);
    templates[0].breakDurationMinutes = 30;
    templates[0].defaultBreakStartMinute = 660;
    fireEvent.click(screen.getByRole('button', { name: 'Morning' }));
    expect(screen.queryByRole('button', { name: 'Change lunch time' })).toBeNull();
  });

  it('a refusal shows, and what was picked is kept', async () => {
    requestShiftAssignment.mockRejectedValueOnce(new Error('No connection'));
    open([]);
    fireEvent.click(screen.getByRole('button', { name: 'Evening' }));
    fireEvent.click(screen.getByRole('button', { name: 'All open days' }));
    send();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Monday: Evening/ })).toBeInTheDocument();
  });
});
