// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Appointment, AppointmentRequest } from '@/domain/types';
import type { PatientFlagContext } from '@/domain/patientFlags';
import { localDateTime } from '@/domain/schedule';
import { formatDateDM } from '@/domain/fiscalYear';
import type { ConsultationNote } from '@/domain/types';
import type { ArrivedNoteContext } from '@/domain/pendingNotes';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className, to, search, params }: { children: React.ReactNode; className?: string; to?: string; search?: unknown; params?: unknown }) => (
    <a href="#complete" className={className} data-to={to} data-search={JSON.stringify(search)} data-params={JSON.stringify(params)}>{children}</a>
  ),
}));

import { TodayAppointments } from './TodayAppointments';
import type { ToCollectRow } from './toCollect';

let n = 0;
const appt = (time: string, over: Partial<Appointment> = {}): Appointment => ({
  id: `a${n++}`, clinicId: 'c', patientId: null, patientName: `P${n}`, patientPhone: '1', therapistId: 't1',
  scheduledAt: localDateTime('2026-10-01', time).toISOString(), durationMinutes: 30, status: 'confirmed',
  requestId: null, visitId: null, rescheduleCount: 0, previousScheduledAt: null, createdAt: '', updatedAt: '', ...over,
});

function setup(appointments: Appointment[]) {
  const onSelect = vi.fn();
  render(
    <TodayAppointments
      appointments={appointments}
      slotMinutes={30}
      nextUpId={null}
      colorFor={() => '#000'}
      therapistNameFor={() => 'Dr A'}
      showTherapist
      onSelect={onSelect}
    />
  );
  return { onSelect };
}

describe('TodayAppointments', () => {
  afterEach(cleanup);

  it('shows visits in progress first with Complete visit, then 5 upcoming with Show all', () => {
    const upcoming = ['10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00'].map((t) => appt(t));
    setup([appt('09:00', { status: 'arrived', source: 'walk_in', patientName: 'Walk In' }), ...upcoming]);
    const progress = screen.getByRole('region', { name: 'In progress' });
    expect(within(progress).getByText('Walk In')).toBeInTheDocument();
    expect(within(progress).getAllByText(/Walk-in/).length).toBeGreaterThan(0);
    expect(within(progress).getByText('Complete visit')).toBeInTheDocument();
    expect(within(progress).getByRole('link', { name: /Complete/ })).toBeInTheDocument();

    const upcomingList = screen.getByRole('region', { name: 'Upcoming' });
    expect(within(upcomingList).getAllByRole('button').filter((b) => b.textContent?.includes('P'))).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7 upcoming' }));
    expect(within(upcomingList).getAllByRole('button').filter((b) => b.textContent?.includes('P'))).toHaveLength(7);
  });

  it('folds finished appointments under Done today', () => {
    setup([
      appt('09:00', { status: 'arrived', visitId: 'v1', patientName: 'Seen' }),
      appt('09:30', { status: 'no_show', patientName: 'Missed' }),
      appt('11:00', { patientName: 'Later' }),
    ]);
    expect(screen.getByText(/Done today \(2\)/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'In progress' })).not.toBeInTheDocument();
  });

  it('renders rescheduled status and next badge in upcoming list', () => {
    const a1 = appt('10:30', { id: 'next-1', status: 'rescheduled', patientName: 'Ananya' });
    render(
      <TodayAppointments
        appointments={[a1]}
        slotMinutes={30}
        nextUpId="next-1"
        colorFor={() => '#000'}
        therapistNameFor={() => 'Prem Anand'}
        showTherapist
        onSelect={vi.fn()}
      />
    );
    const upcomingList = screen.getByRole('region', { name: 'Upcoming' });
    expect(within(upcomingList).getByText('Ananya')).toBeInTheDocument();
    expect(within(upcomingList).getByText('Next')).toBeInTheDocument();
    expect(within(upcomingList).getAllByText(/Rescheduled/).length).toBeGreaterThan(0);
  });

  it('handles an empty day', () => {
    setup([]);
    expect(screen.getByText(/No appointments today/)).toBeInTheDocument();
  });

  it('lists Enquiries first, with Book / WhatsApp / Close and See all past three', () => {
    const request = (i: number): AppointmentRequest => ({
      id: `r${i}`, clinicId: 'c', name: `Req ${i}`, phone: '98', email: null, preferredTherapistId: 't1', notes: null,
      preferredDate: null, preferredTimeText: 'evening', status: 'pending', appointmentId: null,
      createdAt: new Date(Date.now() - i * 3_600_000).toISOString(), updatedAt: '',
    });
    const onConfirm = vi.fn();
    const onDecline = vi.fn();
    const onSeeAll = vi.fn();
    const onMessage = vi.fn();
    render(
      <TodayAppointments
        appointments={[]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Dr A'}
        showTherapist
        onSelect={vi.fn()}
        requests={[1, 2, 3, 4].map(request)}
        therapistNameForId={() => 'Dr A'}
        onConfirmRequest={onConfirm}
        onDeclineRequest={onDecline}
        onMessageRequest={onMessage}
        onSeeAllRequests={onSeeAll}
      />
    );
    const section = screen.getByRole('region', { name: 'Enquiries' });
    expect(within(section).getByText('Enquiries (4)')).toBeInTheDocument();
    // Oldest first: r4 was asked longest ago.
    const books = within(section).getAllByRole('button', { name: /^Book / });
    expect(books).toHaveLength(3);
    fireEvent.click(books[0]);
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ id: 'r4' }));
    fireEvent.click(within(section).getAllByRole('button', { name: /^Close / })[1]);
    expect(onDecline).toHaveBeenCalledWith(expect.objectContaining({ id: 'r3' }));
    fireEvent.click(within(section).getAllByRole('button', { name: /^WhatsApp / })[2]);
    expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'r2' }));
    fireEvent.click(within(section).getByRole('button', { name: 'See all 4 open enquiries' }));
    expect(onSeeAll).toHaveBeenCalled();
    // The card header already says "none today"; the body does not repeat it next to the requests.
    expect(screen.queryByText(/No appointments today/)).toBeNull();
  });
});

describe('TodayAppointments quick actions', () => {
  afterEach(cleanup);

  it('upcoming rows get a one-tap Arrived button', () => {
    const onMarkArrived = vi.fn();
    const a = appt('10:00', { patientName: 'Ananya' });
    render(
      <TodayAppointments
        appointments={[a]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Dr A'}
        showTherapist
        onSelect={vi.fn()}
        onMarkArrived={onMarkArrived}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Mark .* arrived/ }));
    expect(onMarkArrived).toHaveBeenCalledWith(a);
  });

  it('finished rows show Due or Paid marker, and the Done summary counts them', () => {
    const onUndoNoShow = vi.fn();
    const owes = appt('09:00', { status: 'arrived', visitId: 'v-due', patientName: 'Owes' });
    const paid = appt('09:30', { status: 'arrived', visitId: 'v-paid', patientName: 'Paid up' });
    const missed = appt('10:00', { status: 'no_show', patientName: 'Missed' });
    render(
      <TodayAppointments
        appointments={[owes, paid, missed]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Dr A'}
        showTherapist
        onSelect={vi.fn()}
        dueByVisitId={new Map([['v-due', true], ['v-paid', false]])}
        onUndoNoShow={onUndoNoShow}
      />
    );
    expect(screen.getByText(/Done today \(3\)/)).toBeInTheDocument();
    expect(screen.getByText(/2 logged · 1 no-show · 1 due/)).toBeInTheDocument();
    // Open fold
    const details = screen.getByText(/Done today \(3\)/).closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    expect(screen.getByText('Due')).toBeInTheDocument();
    expect(screen.getByText('Paid ✓')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Undo no-show for Missed/ }));
    expect(onUndoNoShow).toHaveBeenCalledWith(missed);
  });
});

describe('TodayAppointments undo arrived', () => {
  afterEach(cleanup);

  it('an in-progress booked appointment gets Undo, a walk-in does not', () => {
    const onUndoArrived = vi.fn();
    const booked = appt('09:00', { status: 'arrived', patientName: 'Booked' });
    const walkIn = appt('09:30', { status: 'arrived', source: 'walk_in', patientName: 'Walker' });
    render(
      <TodayAppointments
        appointments={[booked, walkIn]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Dr A'}
        showTherapist
        onSelect={vi.fn()}
        onUndoArrived={onUndoArrived}
      />
    );
    expect(screen.queryByRole('button', { name: /Undo arrived for Walker/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Undo arrived for Booked/ }));
    expect(onUndoArrived).toHaveBeenCalledWith(booked);
  });
});

describe('TodayAppointments carried-over and Done defaults', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('Done is closed by default, and an open choice is remembered', () => {
    localStorage.clear();
    render(
      <TodayAppointments
        appointments={[appt('09:00', { status: 'arrived', visitId: 'v1', patientName: 'Seen' })]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Dr A'}
        showTherapist
        onSelect={vi.fn()}
      />
    );
    const details = screen.getByText(/Done today \(1\)/).closest('details')!;
    expect(details.open).toBe(false);
    details.open = true;
    fireEvent(details, new Event('toggle'));
    expect(localStorage.getItem('theranet:today-done-open')).toBe('open');
  });

  it('shows the date under the time for an appointment from another day', () => {
    const old = appt('09:00', { status: 'arrived', visitId: 'v1', patientName: 'Yesterday', scheduledAt: localDateTime('2026-09-01', '09:00').toISOString() });
    render(
      <TodayAppointments
        appointments={[old]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Dr A'}
        showTherapist
        onSelect={vi.fn()}
      />
    );
    expect(screen.getByText(formatDateDM(old.scheduledAt))).toBeInTheDocument();
  });
});

describe('TodayAppointments end of day and cancelled', () => {
  afterEach(cleanup);
  const baseProps = {
    slotMinutes: 30,
    nextUpId: null,
    colorFor: () => '#000',
    therapistNameFor: () => 'Dr A',
    showTherapist: true,
    onSelect: vi.fn(),
  };

  it('shows Done today fold (not "no more appointments") when everything is finished', () => {
    render(<TodayAppointments {...baseProps} appointments={[appt('09:00', { status: 'arrived', visitId: 'v1' })]} />);
    expect(screen.getByText(/Done today/)).toBeInTheDocument();
    expect(screen.queryByText('No more appointments today.')).not.toBeInTheDocument();
  });

  it('lists cancelled appointments in their own fold and offers Restore only while the time is ahead', () => {
    const onRestoreCancelled = vi.fn();
    const future = appt('09:00', { status: 'cancelled', patientName: 'Later', scheduledAt: new Date(Date.now() + 3_600_000).toISOString() });
    const past = appt('08:00', { status: 'cancelled', patientName: 'Earlier', scheduledAt: new Date(Date.now() - 3_600_000).toISOString() });
    render(<TodayAppointments {...baseProps} appointments={[past, future]} onRestoreCancelled={onRestoreCancelled} />);
    expect(screen.getByText('Cancelled (2)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Restore Earlier/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Restore Later/ }));
    expect(onRestoreCancelled).toHaveBeenCalledWith(future);
  });

  it('ignores a second tap on Arrived while the first request is still running', async () => {
    let release: () => void = () => {};
    const onMarkArrived = vi.fn(() => new Promise<void>((resolve) => { release = resolve; }));
    const a = appt('10:00', { patientName: 'Slow' });
    render(
      <TodayAppointments
        appointments={[a]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Dr A'}
        showTherapist
        onSelect={vi.fn()}
        onMarkArrived={onMarkArrived}
      />
    );
    const button = screen.getByRole('button', { name: /Mark Slow arrived/ });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onMarkArrived).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    release();
  });
});

describe('TodayAppointments all-done wording', () => {
  afterEach(cleanup);
  const baseProps = {
    slotMinutes: 30,
    nextUpId: null,
    colorFor: () => '#000',
    therapistNameFor: () => 'Dr A',
    showTherapist: true,
    onSelect: vi.fn(),
  };

  it('does not claim "All done" while someone has an open enquiry', () => {
    const request: AppointmentRequest = {
      id: 'r1', clinicId: 'c', name: 'Req', phone: '98', email: null, preferredTherapistId: 't1', notes: null,
      preferredDate: null, preferredTimeText: 'evening', status: 'pending', appointmentId: null,
      createdAt: new Date().toISOString(), updatedAt: '',
    };
    render(
      <TodayAppointments
        {...baseProps}
        appointments={[appt('09:00', { status: 'arrived', visitId: 'v1' })]}
        requests={[request]}
        onConfirmRequest={vi.fn()}
        onDeclineRequest={vi.fn()}
        onMessageRequest={vi.fn()}
      />
    );
    expect(screen.getByRole('region', { name: 'Enquiries' })).toBeInTheDocument();
    // Finished work stays reachable, but nothing claims the day is over or empty while a request waits.
    expect(screen.getByText(/Done today/)).toBeInTheDocument();
    expect(screen.queryByText(/All done for today/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No appointments today/)).not.toBeInTheDocument();
  });

  it('never says "0 seen" when every appointment was a no-show or cancelled', () => {
    render(<TodayAppointments {...baseProps} appointments={[appt('09:00', { status: 'no_show' })]} />);
    expect(screen.getByText(/Done today/)).toBeInTheDocument();
    expect(screen.getByText(/1 no-show/)).toBeInTheDocument();
    expect(screen.queryByText(/0 seen/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No appointments today/)).not.toBeInTheDocument();
  });

  it('stacks package flags in the condition column (tab layout)', () => {
    const flagContext: PatientFlagContext = {
      patientIdsWithVisits: new Set(['p1']),
      packages: new Map([['p1', { logged: 5, total: 7 }]]),
      balanceDue: new Set(),
      noShows: new Map(),
      conditionByPatient: new Map([['p1', 'Back pain']]),
      requestNotes: new Map(),
    };
    render(
      <TodayAppointments
        appointments={[appt('10:00', { patientId: 'p1', patientName: 'Mukesh' })]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Prem'}
        showTherapist
        onSelect={vi.fn()}
        flagContext={flagContext}
        onMarkArrived={vi.fn()}
      />
    );
    const col = screen.getByTestId('appointment-condition-col');
    expect(col.className).toMatch(/flex-col/);
    expect(within(col).getByText('Package 6/7')).toBeInTheDocument();
  });

  it('wraps multi-button Action groups cleanly and keeps full-bleed iPad Mini portrait proportions', () => {
    render(
      <TodayAppointments
        appointments={[
          appt('09:00', { id: 'arr-1', status: 'arrived', source: 'booking', patientName: 'Rohan', patientPhone: '9876543210' }),
        ]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Dr Aishwarya R'}
        showTherapist
        onSelect={vi.fn()}
        onUndoArrived={vi.fn()}
      />
    );
    const completeLink = screen.getByRole('link', { name: /Complete/ });
    const actionsSpan = completeLink.parentElement!;
    expect(actionsSpan.className).toContain('flex-wrap');
    const actionCol = actionsSpan.parentElement!;
    expect(actionCol.className).not.toContain('max-w-[4.75rem]');
    const row = actionCol.closest('li')!;
    expect(row.className).toContain('[4.25rem_');
    expect(row.className).toContain('_6.75rem]');
    expect(row.className).not.toContain('tab:overflow-hidden');
    expect(within(row).getByRole('link', { name: 'WhatsApp Rohan' })).toHaveTextContent('WhatsApp');
    expect(within(row).queryByText('WA')).not.toBeInTheDocument();
  });
});

describe('TodayAppointments arrived-appointment note button', () => {
  afterEach(cleanup);
  const note = (id: string, over: Partial<ConsultationNote> = {}) =>
    ({ id, clinicId: 'c', patientId: 'pat', therapistId: 'me', status: 'completed', noteMode: 'initial', updatedAt: '2026-11-20T09:00:00Z', ...over }) as ConsultationNote;
  const ctx = (notes: ConsultationNote[]): ArrivedNoteContext => ({ notesFor: () => notes, isAdmin: false, myTherapistId: 'me' });
  const show = (a: Appointment, arrivedNote?: ArrivedNoteContext) =>
    render(
      <TodayAppointments
        appointments={[a]}
        slotMinutes={30}
        nextUpId={null}
        colorFor={() => '#000'}
        therapistNameFor={() => 'Dr A'}
        showTherapist
        onSelect={vi.fn()}
        arrivedNote={arrivedNote}
      />
    );

  it('+ Assessment for a patient with no assessment, straight to the editor with the appointment', () => {
    const a = appt('09:00', { status: 'arrived', patientId: 'pat' });
    show(a, ctx([]));
    const link = screen.getByRole('link', { name: '+ Assessment' });
    expect(link).toHaveAttribute('data-to', '/patients/$patientId/notes/new');
    expect(JSON.parse(link.getAttribute('data-search')!)).toEqual({ appointmentId: a.id, from: '/workspace' });
    expect(JSON.parse(link.getAttribute('data-params')!)).toEqual({ patientId: 'pat' });
  });

  it('+ Session note once the patient has an assessment', () => {
    show(appt('09:00', { status: 'arrived', patientId: 'pat' }), ctx([note('a1')]));
    expect(screen.getByRole('link', { name: '+ Session note' })).toHaveAttribute('data-to', '/patients/$patientId/notes/new-session');
  });

  it('Continue draft when the viewer has an open assessment draft', () => {
    show(appt('09:00', { status: 'arrived', patientId: 'pat' }), ctx([note('d1', { status: 'draft' })]));
    const link = screen.getByRole('link', { name: 'Continue draft' });
    expect(link).toHaveAttribute('data-to', '/patients/$patientId/notes/$noteId');
    expect(JSON.parse(link.getAttribute('data-params')!)).toEqual({ patientId: 'pat', noteId: 'd1' });
  });

  it('shows nothing without a patient file, for a non-arrived appointment, or without the clinical context', () => {
    show(appt('09:00', { status: 'arrived', patientId: null }), ctx([]));
    expect(screen.queryByRole('link', { name: /Assessment|Session note|Continue draft/ })).toBeNull();
    cleanup();
    show(appt('09:00', { status: 'confirmed', patientId: 'pat' }), ctx([]));
    expect(screen.queryByRole('link', { name: /Assessment|Session note|Continue draft/ })).toBeNull();
    cleanup();
    show(appt('09:00', { status: 'arrived', patientId: 'pat' }));
    expect(screen.queryByRole('link', { name: /Assessment|Session note|Continue draft/ })).toBeNull();
    expect(screen.getByText('Complete visit')).toBeInTheDocument();
  });
});

describe('TodayAppointments To collect', () => {
  afterEach(cleanup);
  const due: ToCollectRow = {
    visitId: 'v9', patientId: 'p9', patientName: 'Counter Pat', mrno: 'A-9', therapistName: 'Dr B',
    billPaise: 50000, collectedPaise: 0, partnerCollectedPaise: 0, duePaise: 50000, invoiceId: null,
  };
  const base = { slotMinutes: 30, nextUpId: null, colorFor: () => '#000', therapistNameFor: () => 'Dr A', showTherapist: true, onSelect: vi.fn() };

  it('lists dues with Take payment, even with no appointments today', () => {
    const onTakePayment = vi.fn();
    render(<TodayAppointments {...base} appointments={[]} toCollect={[due]} onTakePayment={onTakePayment} />);
    const region = screen.getByRole('region', { name: 'To collect' });
    expect(within(region).getByText('Counter Pat')).toBeInTheDocument();
    expect(within(region).getByText(/Patient ID A-9/)).toBeInTheDocument();
    fireEvent.click(within(region).getByRole('button', { name: 'Take payment from Counter Pat' }));
    expect(onTakePayment).toHaveBeenCalledWith(due);
  });

  it('shows no To collect section when the prop is omitted', () => {
    render(<TodayAppointments {...base} appointments={[appt('09:00')]} />);
    expect(screen.queryByRole('region', { name: 'To collect' })).not.toBeInTheDocument();
  });

  it('does not repeat a due visit as Due under Done', () => {
    localStorage.setItem('theranet:today-done-open', 'open');
    const logged = appt('09:00', { status: 'arrived', visitId: 'v9', patientName: 'Counter Pat' });
    render(
      <TodayAppointments {...base} appointments={[logged]} toCollect={[due]} dueByVisitId={new Map([['v9', true]])} />
    );
    expect(screen.getByText('In To collect')).toBeInTheDocument();
    expect(screen.queryByText('Due')).not.toBeInTheDocument();
  });
});
