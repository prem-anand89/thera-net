// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Appointment } from '@/domain/types';
import { localDateTime } from '@/domain/schedule';

const askConfirmMock = vi.fn(async () => false);
vi.mock('@/lib/notify', () => ({ askConfirm: (...a: unknown[]) => askConfirmMock(...(a as [])), notify: { error: vi.fn(), info: vi.fn() } }));

let currentDepartment = 'clinic';
vi.mock('@/app/DepartmentContext', () => ({
  useDepartment: () => ({
    department: currentDepartment,
    departments: ['clinic', 'home', 'ward'],
    canSwitch: true,
    setDepartment: (d: string) => {
      currentDepartment = d;
    },
  }),
}));

// ---- mocks -----------------------------------------------------------------
const scope = { myTherapistId: 't1' as string | undefined };
const data = {
  therapists: [
    { id: 't1', name: 'Dr Asha' },
    { id: 't2', name: 'Dr Ravi' },
  ],
  patients: [
    { id: 'p1', name: 'Priya', phone: '9820000001' },
    { id: 'p2', name: 'Noor', phone: null },
  ],
  admissions: [] as { id: string; patientId: string; clinicId: string; wardBed?: string }[],
  closed: [] as { closedDate: string; label: string | null }[],
  catalog: [] as { id: string; name: string; active: boolean; durationMinutes?: number | null; defaultLocation?: string }[],
  clinic: {} as Record<string, unknown>,
  /** What was typed in the patient search without a match. */
  typed: '',
};
const confirmBookingSlot = vi.fn(async () => 'new-id');
const rescheduleAppointment = vi.fn(async () => undefined);
const confirmBookingSeries = vi.fn(async () => 'series-1');
const bookWardRounds = vi.fn(async () => 'ward-appt-1');
const openPackages = vi.fn(() => [{ patientId: 'p1', packageTotal: 10, sessionsLogged: 6 }]);

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({
    id: 'c1',
    name: 'Clinic',
    slotDurationMinutes: 30,
    bookingStartHour: 9,
    bookingEndHour: 12,
    closedWeekdays: [0],
    // The device's own zone, so these tests pass wherever they run; the zone tests below set another.
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...data.clinic,
  }),
}));
vi.mock('@/app/useWorkspaceScope', () => ({ useWorkspaceScope: () => scope }));
// Repos below return plain arrays, so the live query can resolve synchronously.
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (query: () => unknown) => query() }));
vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => data.therapists },
    patients: { list: () => data.patients },
    visits: { list: () => [] },
    admissions: { listOpen: () => data.admissions },
    clinicClosedDates: { listByClinic: () => data.closed },
    therapistLeaveDays: { listByClinic: () => [] },
    catalog: { list: () => data.catalog },
  },
  bookingService: {
    confirmBookingSlot: (...args: unknown[]) => confirmBookingSlot(...(args as [])),
    rescheduleAppointment: (...args: unknown[]) => rescheduleAppointment(...(args as [])),
    confirmBookingSeries: (...args: unknown[]) => confirmBookingSeries(...(args as [])),
    bookWardRounds: (...args: unknown[]) => bookWardRounds(...(args as [])),
  },
  dashboardService: { openPackages: () => openPackages() },
}));
vi.mock('@/components/SearchableSelect', () => ({
  SearchableSelect: ({ value, onChange, options, emptyAction }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; emptyAction?: (q: string, close: () => void) => React.ReactNode }) => (
    <>
    {data.typed && emptyAction?.(data.typed, () => {})}
    <select aria-label="Patient search" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">—</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
    </>
  ),
}));

import { BookSlotSheet } from './BookSlotSheet';

function appointment(overrides: Partial<Appointment>): Appointment {
  return {
    id: 'a1',
    clinicId: 'c1',
    patientId: null,
    patientName: 'Kiran',
    patientPhone: '9820000009',
    therapistId: 't1',
    scheduledAt: localDateTime('2026-10-01', '11:00').toISOString(),
    durationMinutes: 30,
    status: 'confirmed',
    requestId: null,
    visitId: null,
    rescheduleCount: 0,
    previousScheduledAt: null,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

const slot = (label: string) => screen.getByRole('button', { name: label });

describe('BookSlotSheet', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 30, 10, 0)); // Wed 30 Sep 2026, 10:00 local
    scope.myTherapistId = 't1';
    data.closed = [];
    confirmBookingSlot.mockClear();
    rescheduleAppointment.mockClear();
    confirmBookingSeries.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('opens on the length it was given (the stretch the therapist is free for), not the default slot length', () => {
    render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" prefilledLengthMinutes={45} />);
    expect(within(screen.getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { name: '45m' })).toHaveAttribute('aria-checked', 'true');
  });

  describe('Place and Department', () => {
    const fill = () => {
      fireEvent.click(screen.getByRole('button', { name: 'New patient' }));
      fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Meera' } });
      fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9820000002' } });
    };
    const book = async () => {
      fireEvent.click(slot('9:00 AM'));
      fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));
      await waitFor(() => expect(confirmBookingSlot).toHaveBeenCalled());
    };
    afterEach(() => {
      currentDepartment = 'clinic';
      data.clinic = {};
      data.catalog = [];
      data.admissions = [];
      bookWardRounds.mockClear();
      confirmBookingSlot.mockClear();
    });

    it('shows no Place row and books at the clinic when in OP', async () => {
      currentDepartment = 'clinic';
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
      expect(screen.queryByRole('radiogroup', { name: 'Place' })).toBeNull();
      fill();
      await book();
      expect(confirmBookingSlot).toHaveBeenCalledWith(expect.objectContaining({ location: 'clinic' }));
    });

    it('shows no Place row and books at home when in Home care', async () => {
      currentDepartment = 'home';
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
      expect(screen.queryByRole('radiogroup', { name: 'Place' })).toBeNull();
      fill();
      await book();
      expect(confirmBookingSlot).toHaveBeenCalledWith(expect.objectContaining({ location: 'home' }));
    });

    it('books ward rounds for admitted patient when in IP', async () => {
      currentDepartment = 'ward';
      data.admissions = [{ id: 'adm-1', patientId: 'p1', clinicId: 'c1', wardBed: 'Bed 4' }];
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
      expect(screen.queryByRole('radiogroup', { name: 'Place' })).toBeNull();
      fireEvent.change(screen.getByLabelText(/Patient \(live stay\)/), { target: { value: 'adm-1' } });
      fireEvent.click(slot('9:00 AM'));
      fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));
      await waitFor(() => expect(bookWardRounds).toHaveBeenCalledWith(expect.objectContaining({
        clinicId: 'c1',
        admissionId: 'adm-1',
        therapistId: 't1',
      })));
    });
  });

  it('a clinic with a midday closure offers no time inside it in the main list, only under "Outside hours"', () => {
    // Thursday 1 Oct: open 9-1 and 4-8; the therapist has no hours of their own
    data.clinic = { bookingStartHour: 9, bookingEndHour: 20, operatingHours: { '4': [[540, 780], [960, 1200]] }, staffBookingBufferHours: 0 };
    try {
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
      expect(screen.getByRole('button', { name: '10:30 AM' })).toBeEnabled();
      expect(screen.getByRole('button', { name: '4:30 PM' })).toBeEnabled();
      expect(screen.queryByRole('button', { name: '2:00 PM' })).toBeNull(); // in the closure
      fireEvent.click(screen.getByRole('button', { name: /Outside hours/ }));
      expect(screen.getByRole('button', { name: '2:00 PM' })).toBeInTheDocument();
    } finally {
      data.clinic = {};
    }
  });

  describe('Any therapist', () => {
    beforeEach(() => { scope.myTherapistId = undefined; });
    const checked = (group: string) => within(screen.getByRole('radiogroup', { name: group })).getAllByRole('radio').filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.textContent);

    it('shows the free times before a therapist is chosen, and a time brings someone free then', async () => {
      // Asha is taken at 11:00, so only Ravi can take it.
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" appointments={[appointment({})]} />);
      expect(checked('Therapist')).toEqual(['Any therapist']);
      expect(screen.queryByText('Choose a therapist to see free times.')).toBeNull();
      fireEvent.click(slot('11:00 AM'));
      expect(checked('Free then')).toEqual(['Dr Ravi']);
      expect(within(screen.getByRole('radiogroup', { name: 'Free then' })).queryByText('Dr Asha')).toBeNull();
      // 9:00: both free, the least booked first, and the other is one tap away.
      fireEvent.click(slot('9:00 AM'));
      fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Free then' })).getByText('Dr Asha'));
      fireEvent.click(screen.getByRole('button', { name: 'New patient' }));
      fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Meera' } });
      fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9820000002' } });
      fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));
      await waitFor(() => expect(confirmBookingSlot).toHaveBeenCalledWith(expect.objectContaining({ therapistId: 't1' })));
    });

    it('leaves out a time when everyone is busy', () => {
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" appointments={[appointment({}), appointment({ id: 'a2', therapistId: 't2' })]} />);
      expect(screen.queryByRole('button', { name: '11:00 AM' })).toBeNull();
      expect(slot('10:30 AM')).toBeEnabled();
    });

    it('a request for a time with no therapist named opens on that time with someone free then', () => {
      render(<BookSlotSheet isOpen onClose={() => { }} requestId="r5" prefilledDate="2026-10-01" prefilledPatientName="A" prefilledPatientPhone="+91 9000000009" requestAsked="Thu, 1 Oct, 11:00 AM" requestPreferredTimeText="11:00 AM" appointments={[appointment({})]} />);
      expect(slot('11:00 AM')).toHaveAttribute('aria-pressed', 'true');
      expect(checked('Free then')).toEqual(['Dr Ravi']);
    });
  });

  it('a search that finds nobody adds them: a name fills Name, a number fills Phone', () => {
    data.typed = 'Sample Person';
    render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Sample Person as a new patient' }));
    expect(screen.getByLabelText('Patient name')).toHaveValue('Sample Person');
    cleanup();
    data.typed = '98200 00077';
    render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add 98200 00077 as a new patient' }));
    expect((screen.getByLabelText('Phone') as HTMLInputElement).value.replace(/\D/g, '')).toContain('9820000077');
    data.typed = '';
  });

  it('defaults the therapist to the logged-in therapist', () => {
    render(<BookSlotSheet isOpen onClose={() => { }} />);
    expect(screen.getByRole('radio', { name: /Dr Asha/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('disables times that have already passed today', () => {
    render(<BookSlotSheet isOpen onClose={() => { }} />);
    expect(slot('9:30 AM')).toBeDisabled();
    expect(slot('10:30 AM')).toBeEnabled();
  });

  it('offers start times every 15 minutes whatever the appointment length, with 15 minutes as a length', () => {
    data.clinic = { slotDurationMinutes: 60 };
    try {
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
      expect(slot('10:15 AM')).toBeEnabled();
      expect(slot('10:45 AM')).toBeEnabled();
      expect(within(screen.getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { name: '15m' })).toBeInTheDocument();
    } finally {
      data.clinic = {};
    }
  });

  it('disables occupied time for the chosen length', () => {
    render(<BookSlotSheet isOpen onClose={() => { }} appointments={[appointment({})]} prefilledDate="2026-10-01" />);
    expect(slot('11:00 AM')).toBeDisabled();
    expect(slot('10:30 AM')).toBeEnabled();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { name: '60m' }));
    expect(slot('10:30 AM')).toBeDisabled(); // 10:30–11:30 hits the 11:00 booking
    expect(slot('9:00 AM')).toBeEnabled();
  });

  it("ignores other therapists' bookings", () => {
    render(<BookSlotSheet isOpen onClose={() => { }} appointments={[appointment({ therapistId: 't2' })]} prefilledDate="2026-10-01" />);
    expect(slot('11:00 AM')).toBeEnabled();
  });

  it('books a new patient and reports the result', async () => {
    const onBooked = vi.fn();
    const onClose = vi.fn();
    render(<BookSlotSheet isOpen onClose={onClose} onBooked={onBooked} prefilledDate="2026-10-01" />);
    fireEvent.click(screen.getByRole('button', { name: 'New patient' }));
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Meera' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9820000002' } });
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { name: '45m' }));
    fireEvent.click(slot('9:00 AM'));
    fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));

    await waitFor(() => expect(onBooked).toHaveBeenCalled());
    const scheduledAt = localDateTime('2026-10-01', '09:00').toISOString();
    expect(confirmBookingSlot).toHaveBeenCalledWith({
      clinicId: 'c1',
      patientId: null,
      patientName: 'Meera',
      patientPhone: '+91 9820000002',
      therapistId: 't1',
      scheduledAt,
      requestId: null,
      durationMinutes: 45,
      location: 'clinic',
    });
    expect(onBooked).toHaveBeenCalledWith(expect.objectContaining({ kind: 'booked', appointmentId: 'new-id', durationMinutes: 45 }));
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps what the person originally asked for in view, even for a request with no typed time or reason', () => {
    render(<BookSlotSheet isOpen onClose={() => { }} requestId="r9" prefilledPatientName="Someone" prefilledPatientPhone="+91 9000000009" requestAsked="Was for 3 Nov" />);
    expect(screen.getByText('Asked for').parentElement).toHaveTextContent('Asked for Was for 3 Nov');
  });

  it('shows no "Asked for" line on an ordinary booking', () => {
    render(<BookSlotSheet isOpen onClose={() => { }} />);
    expect(screen.queryByText('Asked for')).toBeNull();
  });

  it('a request from someone already on file opens on that patient, with no duplicate warning; a stranger stays New', () => {
    const known = data.patients[0];
    const original = known.phone;
    known.phone = '+91 9876543210';
    const { unmount } = render(<BookSlotSheet isOpen onClose={() => { }} requestId="r1" prefilledPatientName={known.name} prefilledPatientPhone="+91 9876543210" />);
    expect(screen.queryByLabelText('Patient name')).toBeNull();
    expect(screen.queryByText(/already on file/)).toBeNull();
    unmount();
    render(<BookSlotSheet isOpen onClose={() => { }} requestId="r2" prefilledPatientName="Someone Else Entirely" prefilledPatientPhone="+91 9000000001" />);
    expect(screen.getByLabelText('Patient name')).toHaveValue('Someone Else Entirely');
    known.phone = original;
  });

  it('a new patient whose name is already on file must be resolved: Use this patient, or Different person', async () => {
    const onBooked = vi.fn();
    render(<BookSlotSheet isOpen onClose={() => { }} onBooked={onBooked} prefilledDate="2026-10-01" />);
    fireEvent.click(screen.getByRole('button', { name: 'New patient' }));
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Priya' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9820000077' } });
    fireEvent.click(slot('9:00 AM'));
    expect(screen.getByRole('region', { name: 'Similar patients' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));
    expect(await screen.findByText(/may already be on file/)).toBeInTheDocument();
    expect(confirmBookingSlot).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Different person' }));
    fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));
    await waitFor(() => expect(onBooked).toHaveBeenCalled());
    expect(confirmBookingSlot).toHaveBeenCalledWith(expect.objectContaining({ patientId: null, patientName: 'Priya' }));
  });

  it('asks for a phone when the chosen patient has none on file', async () => {
    render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
    fireEvent.change(screen.getByLabelText('Patient search'), { target: { value: 'p2' } });
    fireEvent.click(slot('9:00 AM'));
    fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));
    expect(await screen.findByText(/No phone on file/)).toBeInTheDocument();
    expect(confirmBookingSlot).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Phone (none on file)'), { target: { value: '9820000003' } });
    fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));
    await waitFor(() =>
      expect(confirmBookingSlot).toHaveBeenCalledWith(expect.objectContaining({ patientId: 'p2', patientPhone: '+91 9820000003' }))
    );
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<BookSlotSheet isOpen onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('asks before discarding typed patient details on Escape', async () => {
    const onClose = vi.fn();
    askConfirmMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<BookSlotSheet isOpen onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /New patient/i }));
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Typed Name' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(askConfirmMock).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled(); // "Keep editing"
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1)); // "Discard"
  });

  it('resets everything when reopened with different prefill', () => {
    const { rerender } = render(<BookSlotSheet isOpen onClose={() => { }} prefilledPatientName="Old" prefilledTherapistId="t2" />);
    expect(screen.getByLabelText('Patient name')).toHaveValue('Old');
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: 'Edited' } });

    rerender(<BookSlotSheet isOpen={false} onClose={() => { }} />);
    rerender(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
    // Back to "find" mode with no leftover name, and the therapist default re-applied.
    expect(screen.queryByLabelText('Patient name')).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Dr Asha/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('warns on a closed day but still allows booking', () => {
    data.closed = [{ closedDate: '2026-10-02', label: 'Gandhi Jayanti' }];
    render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-02" />);
    expect(screen.getByRole('status')).toHaveTextContent('closed this day (Gandhi Jayanti)');
    expect(slot('9:00 AM')).toBeEnabled();
  });

  it("offers only the therapist's working hours, with the rest collapsed into one Outside hours list", () => {
    data.therapists = [
      { id: 't1', name: 'Dr Asha', workingHours: { '4': [[540, 600], [660, 720]] } } as never, // Thu 9–10, 11–12
      { id: 't2', name: 'Dr Ravi' },
    ];
    try {
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
      expect(slot('9:30 AM')).toBeEnabled();
      expect(slot('11:00 AM')).toBeEnabled();
      expect(screen.queryByRole('button', { name: '10:00 AM' })).not.toBeInTheDocument(); // the break
      expect(screen.queryByText(/Outside clinic hours \(/)).not.toBeInTheDocument();

      const outsideButtons = screen.getAllByRole('button', { name: /^Outside hours/ });
      expect(outsideButtons).toHaveLength(1);
      fireEvent.click(outsideButtons[0]);

      // Shows both therapist break slot (10:00 AM) and before-opening slot (8:30 AM)
      expect(slot('10:00 AM')).toBeEnabled();
      expect(slot('8:30 AM')).toBeEnabled();
    } finally {
      data.therapists = [
        { id: 't1', name: 'Dr Asha' },
        { id: 't2', name: 'Dr Ravi' },
      ];
    }
  });

  it('prompts confirmation when booking outside therapist hours', async () => {
    data.therapists = [
      { id: 't1', name: 'Dr Asha', workingHours: { '4': [[540, 600], [660, 720]] } } as never,
      { id: 't2', name: 'Dr Ravi' },
    ];
    const onClose = vi.fn();
    try {
      render(<BookSlotSheet isOpen onClose={onClose} prefilledDate="2026-10-01" />);
      fireEvent.change(screen.getByLabelText('Patient search'), { target: { value: 'p1' } });
      fireEvent.click(screen.getByRole('button', { name: /^Outside hours/ }));
      fireEvent.click(slot('10:00 AM'));
      fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));

      expect(await screen.findByRole('heading', { name: 'Outside working hours' })).toBeInTheDocument();
      expect(screen.getByText(/Outside Dr Asha's hours.*Book anyway\?/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(confirmBookingSlot).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));
      expect(await screen.findByRole('heading', { name: 'Outside working hours' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Book anyway' }));

      await waitFor(() => expect(confirmBookingSlot).toHaveBeenCalled());
      expect(onClose).toHaveBeenCalled();
    } finally {
      data.therapists = [
        { id: 't1', name: 'Dr Asha' },
        { id: 't2', name: 'Dr Ravi' },
      ];
    }
  });

  it('auto-expands outside-hours slots when therapist is on day off', () => {
    data.therapists = [
      { id: 't1', name: 'Dr Asha', workingHours: { '1': [[540, 1020]] } } as never,
      { id: 't2', name: 'Dr Ravi' },
    ];
    try {
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
      expect(screen.getByText(/Dr Asha isn't working this day/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Outside hours/ })).toHaveAttribute('aria-expanded', 'true');
      expect(slot('10:00 AM')).toBeEnabled();
    } finally {
      data.therapists = [
        { id: 't1', name: 'Dr Asha' },
        { id: 't2', name: 'Dr Ravi' },
      ];
    }
  });

  it('prompts confirmation when booking outside clinic hours', async () => {
    const onClose = vi.fn();
    render(<BookSlotSheet isOpen onClose={onClose} prefilledDate="2026-10-01" />);
    fireEvent.change(screen.getByLabelText('Patient search'), { target: { value: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: /^Outside hours/ }));
    fireEvent.click(slot('6:00 AM'));
    fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));

    expect(await screen.findByRole('heading', { name: 'Outside clinic hours' })).toBeInTheDocument();
    expect(screen.getByText(/Outside clinic hours\. Book anyway\?/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(confirmBookingSlot).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));
    expect(await screen.findByRole('heading', { name: 'Outside clinic hours' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Book anyway' }));

    await waitFor(() => expect(confirmBookingSlot).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
  });

  it('hides times beyond clinic hours when bufferHours is 0 but retains therapist-off times', () => {
    data.clinic = { staffBookingBufferHours: 0 };
    data.therapists = [
      { id: 't1', name: 'Dr Asha', workingHours: { '4': [[540, 600], [660, 720]] } } as never, // Thu 9–10, 11–12
      { id: 't2', name: 'Dr Ravi' },
    ];
    try {
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
      // Buffer 0 on 9-12 clinic: 6:00 AM and 8:30 AM should not exist at all
      expect(screen.queryByRole('button', { name: '6:00 AM' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '8:30 AM' })).not.toBeInTheDocument();

      // Starts every 15 minutes: the break (10:00 to 10:45) plus 9:45 and 11:45, whose 30 minutes run past the therapist's hours
      const outsideBtn = screen.getByRole('button', { name: /Outside hours \(6\)/ });
      fireEvent.click(outsideBtn);
      expect(slot('10:00 AM')).toBeEnabled();
      expect(slot('10:30 AM')).toBeEnabled();
    } finally {
      data.clinic = {};
      data.therapists = [
        { id: 't1', name: 'Dr Asha' },
        { id: 't2', name: 'Dr Ravi' },
      ];
    }
  });

  it('shows slots in normal list without confirm when therapist shift extends beyond clinic hours', async () => {
    data.clinic = { bookingStartHour: 9, bookingEndHour: 12 };
    data.therapists = [
      { id: 't1', name: 'Dr Asha', workingHours: { '4': [[480, 1200]] } } as never, // Thu 8:00 AM - 8:00 PM
      { id: 't2', name: 'Dr Ravi' },
    ];
    const onClose = vi.fn();
    try {
      render(<BookSlotSheet isOpen onClose={onClose} prefilledDate="2026-10-01" />);
      fireEvent.change(screen.getByLabelText('Patient search'), { target: { value: 'p1' } });
      // 8:30 AM is outside clinic hours (9-12) but inside Dr Asha shift -> in normal list
      expect(slot('8:30 AM')).toBeEnabled();
      fireEvent.click(slot('8:30 AM'));
      fireEvent.click(screen.getByRole('button', { name: /^Confirm booking/ }));

      // No outside hours confirm dialog
      expect(screen.queryByRole('heading', { name: 'Outside clinic hours' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Outside working hours' })).not.toBeInTheDocument();
      await waitFor(() => expect(confirmBookingSlot).toHaveBeenCalled());
      expect(onClose).toHaveBeenCalled();
    } finally {
      data.clinic = {};
      data.therapists = [
        { id: 't1', name: 'Dr Asha' },
        { id: 't2', name: 'Dr Ravi' },
      ];
    }
  });

  it('locks the therapist for a therapist login', () => {
    render(<BookSlotSheet isOpen onClose={() => { }} lockTherapist prefilledTherapistId="t1" />);
    expect(screen.queryByLabelText('Therapist')).not.toBeInTheDocument();
    expect(screen.getByText('Dr Asha')).toBeInTheDocument();
  });

  it('reschedules: patient and therapist fixed, own slot free, calls reschedule', async () => {
    const moving = appointment({});
    const onBooked = vi.fn();
    render(
      <BookSlotSheet isOpen onClose={() => { }} onBooked={onBooked} appointments={[moving]} rescheduleAppointment={moving} />
    );
    expect(screen.getByRole('heading', { name: 'Reschedule' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New patient' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Therapist')).not.toBeInTheDocument();
    expect(slot('11:00 AM')).toBeEnabled(); // its own current slot is not "occupied"

    fireEvent.click(slot('11:30 AM'));
    fireEvent.click(screen.getByRole('button', { name: /^Move appointment/ }));
    await waitFor(() =>
      expect(rescheduleAppointment).toHaveBeenCalledWith('a1', localDateTime('2026-10-01', '11:30').toISOString(), 30)
    );
    expect(confirmBookingSlot).not.toHaveBeenCalled();
    expect(onBooked).toHaveBeenCalledWith(expect.objectContaining({ kind: 'rescheduled', appointmentId: 'a1' }));
  });
  it('summarises the choice above the submit button', () => {
    render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" />);
    expect(screen.getByText('Pick a time to continue')).toBeInTheDocument();
    fireEvent.click(slot('10:30 AM'));
    expect(screen.getByText('Thu, 1 Oct, 10:30 AM · 30m · Dr Asha')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm booking' })).toBeEnabled();
  });

  it('jumps to the first available time', () => {
    const busy = [
      appointment({ id: 'b1', scheduledAt: localDateTime('2026-09-30', '10:00').toISOString() }),
      appointment({ id: 'b2', scheduledAt: localDateTime('2026-09-30', '10:30').toISOString() }),
    ];
    render(<BookSlotSheet isOpen onClose={() => { }} appointments={busy} />);
    fireEvent.click(screen.getByRole('button', { name: 'First available' }));
    // Now is 10:00 today; 10:00 and 10:30 are taken for t1 -> 11:00.
    expect(slot('11:00 AM')).toHaveClass('bg-[var(--teal)]');
  });

  it("shows the patient's no-show history and an existing booking", () => {
    const history = [
      appointment({ id: 'n1', patientId: 'p1', status: 'no_show', scheduledAt: localDateTime('2026-09-01', '10:00').toISOString() }),
      appointment({ id: 'n2', patientId: 'p1', status: 'no_show', scheduledAt: localDateTime('2026-09-10', '10:00').toISOString() }),
      appointment({ id: 'u1', patientId: 'p1', scheduledAt: localDateTime('2026-10-05', '09:00').toISOString() }),
    ];
    render(<BookSlotSheet isOpen onClose={() => { }} appointments={history} />);
    fireEvent.change(screen.getByLabelText('Patient search'), { target: { value: 'p1' } });
    expect(screen.getByText(/2 no-shows in the last 6 months/)).toBeInTheDocument();
    expect(screen.getByText(/Already booked: Mon, 5 Oct, 9:00 AM/)).toBeInTheDocument();
  });
  it('books a repeat series, defaulting the count to sessions left in the package', async () => {
    const busy = [appointment({ id: 'x', scheduledAt: localDateTime('2026-10-08', '10:00').toISOString() })];
    const onBooked = vi.fn();
    render(<BookSlotSheet isOpen onClose={() => { }} onBooked={onBooked} appointments={busy} prefilledDate="2026-10-01" />);
    fireEvent.change(screen.getByLabelText('Patient search'), { target: { value: 'p1' } });
    fireEvent.click(slot('10:00 AM'));
    fireEvent.click(screen.getByLabelText('Repeat this booking'));
    expect(screen.getByLabelText('Sessions')).toHaveValue(4); // 10 - 6 left in package
    const rows = within(screen.getByRole('list', { name: 'Planned sessions' })).getAllByRole('listitem');
    expect(rows).toHaveLength(4); // Thursdays from 1 Oct
    expect(rows[1]).toHaveTextContent('Thu, 8 Oct, 10:00 AM, clashes');
    expect(screen.getByText(/1 need a new time or skip/)).toBeInTheDocument();

    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Find a time' }));
    expect(within(screen.getByRole('list', { name: 'Planned sessions' })).getAllByRole('listitem')[1]).toHaveTextContent('Thu, 8 Oct, 9:00 AM');
    fireEvent.click(screen.getByRole('button', { name: /^Book 4 sessions/ }));
    await waitFor(() => expect(confirmBookingSeries).toHaveBeenCalled());
    const call = (confirmBookingSeries.mock.calls[0] as unknown[])[0] as { starts: string[]; patientId: string };
    expect(call.patientId).toBe('p1');
    expect(call.starts).toEqual([
      localDateTime('2026-10-01', '10:00').toISOString(),
      localDateTime('2026-10-08', '09:00').toISOString(),
      localDateTime('2026-10-15', '10:00').toISOString(),
      localDateTime('2026-10-22', '10:00').toISOString(),
    ]);
    expect(onBooked).toHaveBeenCalledWith(expect.objectContaining({ sessions: 4, appointmentId: 'series-1' }));
  });

  describe('keeps the time you picked', () => {
    const selected = (label: string) => expect(slot(label)).toHaveAttribute('aria-pressed', 'true');
    const lengthRadio = (name: string) => within(screen.getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { name });
    const history = [appointment({ id: 'past', patientId: 'p1', therapistId: 't1', durationMinutes: 45, scheduledAt: localDateTime('2026-09-20', '10:00').toISOString(), status: 'confirmed' })];

    it('a time opened from the calendar stays selected after choosing a patient who has been seen before', () => {
      render(<BookSlotSheet isOpen onClose={() => { }} appointments={history} prefilledDate="2026-10-01" prefilledTime="10:30" prefilledTherapistId="t1" />);
      selected('10:30 AM');
      fireEvent.change(screen.getByLabelText('Patient search'), { target: { value: 'p1' } });
      selected('10:30 AM');
    });

    it('a patient with history still gets their usual length and therapist when no time was picked yet', () => {
      render(<BookSlotSheet isOpen onClose={() => { }} appointments={history} prefilledDate="2026-10-01" />);
      fireEvent.change(screen.getByLabelText('Patient search'), { target: { value: 'p1' } });
      expect(lengthRadio('45m')).toHaveAttribute('aria-checked', 'true');
    });

    it('changing the length keeps the time while it is still free', () => {
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" prefilledTime="09:00" prefilledTherapistId="t1" />);
      fireEvent.click(lengthRadio('45m'));
      selected('9:00 AM');
    });

    it('changing the length clears the time only when the longer visit would clash', () => {
      const busy = [appointment({ id: 'next', therapistId: 't1', scheduledAt: localDateTime('2026-10-01', '09:30').toISOString(), durationMinutes: 30 })];
      render(<BookSlotSheet isOpen onClose={() => { }} appointments={busy} prefilledDate="2026-10-01" prefilledTime="09:00" prefilledTherapistId="t1" />);
      selected('9:00 AM');
      fireEvent.click(lengthRadio('45m'));
      expect(slot('9:00 AM')).toHaveAttribute('aria-pressed', 'false');
    });

    it('changing the date keeps the time when it is free that day too', () => {
      render(<BookSlotSheet isOpen onClose={() => { }} prefilledDate="2026-10-01" prefilledTime="10:00" prefilledTherapistId="t1" />);
      fireEvent.click(screen.getByRole('radio', { name: /2 Oct/ }));
      selected('10:00 AM');
    });

    it('changing the therapist keeps the time when that therapist is free then, and clears it when they are not', () => {
      const busy = [appointment({ id: 'ravi', therapistId: 't2', scheduledAt: localDateTime('2026-10-01', '10:00').toISOString(), durationMinutes: 30 })];
      render(<BookSlotSheet isOpen onClose={() => { }} appointments={busy} prefilledDate="2026-10-01" prefilledTime="09:30" prefilledTherapistId="t1" />);
      fireEvent.click(screen.getByRole('radio', { name: 'Dr Ravi' }));
      selected('9:30 AM');
      fireEvent.click(screen.getByRole('radio', { name: 'Dr Asha' }));
      fireEvent.click(slot('10:00 AM'));
      fireEvent.click(screen.getByRole('radio', { name: 'Dr Ravi' }));
      expect(slot('10:00 AM')).toHaveAttribute('aria-pressed', 'false');
    });
  });
});

describe('BookSlotSheet on a device in another time zone', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    data.clinic = {};
  });

  it('warns, and saves only after the time at the clinic has been confirmed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 30, 10, 0));
    // Any zone with another time than this machine's.
    data.clinic = { timezone: new Date().getTimezoneOffset() === -330 ? 'America/New_York' : 'Asia/Kolkata' };
    rescheduleAppointment.mockClear();
    render(<BookSlotSheet isOpen onClose={() => { }} rescheduleAppointment={appointment({})} />);
    expect(screen.getByRole('note')).toHaveTextContent(/Your clinic is on (Kolkata|New York) time/);
    fireEvent.click(slot('10:00 AM'));
    fireEvent.click(screen.getByRole('button', { name: 'Move appointment' }));
    expect(await screen.findByText('Is this the right time?')).toBeInTheDocument();
    expect(rescheduleAppointment).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, save it' }));
    await waitFor(() => expect(rescheduleAppointment).toHaveBeenCalledTimes(1));
  });
});
