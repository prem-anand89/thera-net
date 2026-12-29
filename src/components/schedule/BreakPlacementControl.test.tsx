// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BreakPlacementControl } from './BreakPlacementControl';
import { askConfirm } from '@/lib/notify';
import type { Appointment, ShiftTemplate, TherapistShiftAssignment } from '@/domain/types';

let assignments: TherapistShiftAssignment[];
let templates: ShiftTemplate[];
let appointments: Appointment[] = [];
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));
vi.mock('@/lib/notify', () => ({ askConfirm: vi.fn() }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (query: () => unknown) => query() }));
const setBreakPlacement = vi.fn();
vi.mock('@/lib/errors', () => ({ toFriendlyMessage: (e: Error) => e.message }));
vi.mock('@/services', () => ({
  // useLiveQuery is mocked to call the querier synchronously (see
  // dexie-react-hooks mock above), so these must return plain values rather
  // than promises, matching ShiftRequestSheet.test.tsx's convention.
  repos: { therapistShiftAssignments: { listByTherapist: () => assignments }, shiftTemplates: { list: () => templates }, appointments: { listByClinic: async () => appointments } },
  bookingService: { setBreakPlacement: (...a: unknown[]) => setBreakPlacement(...a) },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  appointments = [];
});

describe('BreakPlacementControl', () => {
  it('renders nothing when no approved shift has a break', () => {
    assignments = [
      {
        id: 'a1',
        clinicId: 'c1',
        therapistId: 'th1',
        shiftTemplateId: 't1',
        customHours: null,
        weekdays: [1],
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
    templates = [
      { id: 't1', clinicId: 'c1', name: 'Morning', startMinute: 540, endMinute: 780, breakDurationMinutes: 0, defaultBreakStartMinute: null, active: true, updatedAt: '' },
    ];
    const { container } = render(<BreakPlacementControl therapistId="th1" clinicId="c1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('does not offer the gap of a split shift as a lunch', () => {
    assignments = [{ id: 'a1', clinicId: 'c1', therapistId: 'th1', shiftTemplateId: 't1', customHours: null, weekdays: [1], breakStartMinute: null, status: 'approved' } as TherapistShiftAssignment];
    templates = [{ id: 't1', clinicId: 'c1', name: 'Split', startMinute: 510, endMinute: 1230, breakDurationMinutes: 210, defaultBreakStartMinute: 780, active: true, updatedAt: '' }];
    const { container } = render(<BreakPlacementControl therapistId="th1" clinicId="c1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('moves the break and calls setBreakPlacement on blur', async () => {
    assignments = [
      {
        id: 'a1',
        clinicId: 'c1',
        therapistId: 'th1',
        shiftTemplateId: 't1',
        customHours: null,
        weekdays: [1],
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
    templates = [
      { id: 't1', clinicId: 'c1', name: 'Morning', startMinute: 540, endMinute: 780, breakDurationMinutes: 30, defaultBreakStartMinute: 660, active: true, updatedAt: '' },
    ];
    render(<BreakPlacementControl therapistId="th1" clinicId="c1" />);
    const input = screen.getByDisplayValue('11:00');
    fireEvent.change(input, { target: { value: '11:30' } });
    fireEvent.blur(input);
    await waitFor(() => expect(setBreakPlacement).toHaveBeenCalledWith('a1', 690));
  });

  const breakAssignment = (): TherapistShiftAssignment => ({
    id: 'a1', clinicId: 'c1', therapistId: 'th1', shiftTemplateId: 't1', customHours: null, weekdays: [1],
    breakStartMinute: null, status: 'approved', note: null, decisionNote: null, requestedBy: null, decidedBy: null, decidedAt: null,
    createdAt: '', updatedAt: '',
  });
  const breakTemplate: ShiftTemplate = { id: 't1', clinicId: 'c1', name: 'Morning', startMinute: 540, endMinute: 780, breakDurationMinutes: 30, defaultBreakStartMinute: 660, active: true, updatedAt: '' };

  it('does not call the RPC for a cleared time and shows an error', () => {
    assignments = [breakAssignment()];
    templates = [breakTemplate];
    render(<BreakPlacementControl therapistId="th1" clinicId="c1" />);
    const input = screen.getByDisplayValue('11:00');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(setBreakPlacement).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a break start time.')).toBeInTheDocument();
  });

  it('shows the error when the RPC rejects', async () => {
    assignments = [breakAssignment()];
    templates = [breakTemplate];
    setBreakPlacement.mockRejectedValueOnce(new Error('Break placement must fit within the shift.'));
    render(<BreakPlacementControl therapistId="th1" clinicId="c1" />);
    const input = screen.getByDisplayValue('11:00');
    fireEvent.change(input, { target: { value: '12:50' } });
    fireEvent.blur(input);
    expect(await screen.findByText('Break placement must fit within the shift.')).toBeInTheDocument();
  });

  it('leaving the field without moving the break saves nothing', async () => {
    assignments = [breakAssignment()];
    templates = [breakTemplate];
    render(<BreakPlacementControl therapistId="th1" clinicId="c1" />);
    fireEvent.blur(screen.getByDisplayValue('11:00'));
    await Promise.resolve();
    expect(setBreakPlacement).not.toHaveBeenCalled();
  });

  it('asks first when the new break lands on a booking, and goes back when cancelled', async () => {
    assignments = [breakAssignment()];
    templates = [breakTemplate];
    // 2099-06-01 is a Monday. The 11:00 one is already in the break, so it is not news.
    const at = (time: string) => ({ id: time, clinicId: 'c1', therapistId: 'th1', status: 'confirmed', scheduledAt: new Date(`2099-06-01T${time}:00`).toISOString(), durationMinutes: 30 }) as unknown as Appointment;
    appointments = [at('12:00'), at('11:00')];
    vi.mocked(askConfirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<BreakPlacementControl therapistId="th1" clinicId="c1" />);
    const input = screen.getByLabelText('Break start, Morning') as HTMLInputElement;
    const move = () => {
      fireEvent.change(input, { target: { value: '12:00' } });
      fireEvent.blur(input);
    };
    move();
    await waitFor(() => expect(input.value).toBe('11:00'));
    expect(vi.mocked(askConfirm).mock.calls[0][0].message).toMatch(/^1 upcoming appointment would fall in the new break/);
    expect(setBreakPlacement).not.toHaveBeenCalled();
    move();
    await waitFor(() => expect(setBreakPlacement).toHaveBeenCalledWith('a1', 720));
  });
});
