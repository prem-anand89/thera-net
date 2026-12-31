// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Appointment } from '@/domain/types';
import { localDateTime } from '@/domain/schedule';
import type { ArrivedNoteContext } from '@/domain/pendingNotes';
import type { ConsultationNote } from '@/domain/types';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className, to, search }: { children: React.ReactNode; className?: string; to?: string; search?: unknown }) => (
    <a href="#link" className={className} data-to={to} data-search={JSON.stringify(search)}>{children}</a>
  ),
}));
vi.mock('@/app/clinicContext', async () => {
  const { createContext } = await import('react');
  return { useClinic: () => ({ id: 'c', name: 'BM Physio' }), ClinicContext: createContext(null) };
});
const cancelAppointment = vi.hoisted(() => vi.fn());
vi.mock('@/services', () => ({ bookingService: { cancelAppointment: (id: string) => cancelAppointment(id) } }));

import { AppointmentDetailsPanel } from './AppointmentDetailsPanel';

const at = (time: string) => localDateTime('2026-10-01', time).toISOString();
const appt = (over: Partial<Appointment> = {}): Appointment => ({
  id: 'a1', clinicId: 'c', patientId: null, patientName: 'Prem', patientPhone: '9032323890', therapistId: 't1',
  scheduledAt: at('10:00'), durationMinutes: 60, status: 'confirmed',
  requestId: null, visitId: null, rescheduleCount: 0, previousScheduledAt: null, createdAt: '', updatedAt: '', ...over,
});

function show(
  appointment: Appointment,
  canManage = true,
  extra: { condition?: string | null; requestNotes?: string | null; therapistPhone?: string | null; patientMrno?: string | null; arrivedNote?: ArrivedNoteContext } = {}
) {
  render(
    <AppointmentDetailsPanel
      appointment={appointment}
      therapistName="Bm"
      therapistColor="#a6552f"
      therapistPhone={extra.therapistPhone ?? null}
      patientMrno={extra.patientMrno}
      slotMinutes={30}
      canManage={canManage}
      condition={extra.condition}
      requestNotes={extra.requestNotes}
      onClose={() => {}}
      onReschedule={() => {}}
      onStartNote={() => {}}
      arrivedNote={extra.arrivedNote}
    />
  );
}

describe('AppointmentDetailsPanel', () => {
  afterEach(cleanup);

  it('reads in order: the patient\'s condition, then the therapist, then the booking time', () => {
    show(appt({ patientPhone: '9032323890' }), true, { condition: 'Ankle sprain', therapistPhone: '9000000000' });
    const text = document.querySelector('aside')!.textContent!;
    const order = ['Ankle sprain', 'Bm', '10:00'].map((t) => text.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('Message sits on the therapist row, not in the action bar, and only when the therapist has a phone', () => {
    show(appt({}), true, { therapistPhone: '9000000000' });
    const button = screen.getByRole('button', { name: 'Message therapist' });
    expect(button).toHaveTextContent('Message');
    expect(button.closest('dl')).not.toBeNull();
    expect(button.closest('dl')).not.toBeNull();
    cleanup();
    show(appt({}), true);
    expect(screen.queryByRole('button', { name: 'Message therapist' })).toBeNull();
    cleanup();
    show(appt({}), false, { therapistPhone: '9000000000' });
    expect(screen.queryByRole('button', { name: 'Message therapist' })).toBeNull();
  });

  it('shows the patient ID beside the status, for people who can manage the appointment only', () => {
    show(appt({}), true, { patientMrno: 'BM-0042' });
    expect(document.querySelector('[data-patient-id]')).toHaveTextContent('BM-0042');
    cleanup();
    show(appt({}), false, { patientMrno: 'BM-0042' });
    expect(document.querySelector('[data-patient-id]')).toBeNull();
  });

  it('colleague appointment (canManage = false): hides patient phone, call, WhatsApp/remind, notes, and management actions', () => {
    show(
      appt({
        patientId: 'p1',
        patientPhone: '9032323890',
      }),
      false,
      {
        condition: 'Lumbar strain',
        requestNotes: 'Lower back stiffness for 2 weeks',
      }
    );

    // Patient name is rendered as plain text, not a link to patient file
    expect(screen.getByText('Prem')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Prem' })).not.toBeInTheDocument();

    // Sensitive info hidden
    expect(screen.queryByText('9032323890')).not.toBeInTheDocument();
    expect(screen.queryByText('Condition')).not.toBeInTheDocument();
    expect(screen.queryByText('Lumbar strain')).not.toBeInTheDocument();
    expect(screen.queryByText('Patient says')).not.toBeInTheDocument();
    expect(screen.queryByText('Lower back stiffness for 2 weeks')).not.toBeInTheDocument();

    // Communication actions hidden
    expect(screen.queryByText('Call')).not.toBeInTheDocument();
    expect(screen.queryByText('Remind')).not.toBeInTheDocument();

    // Management actions hidden
    expect(screen.queryByRole('button', { name: /Mark arrived/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add note' })).not.toBeInTheDocument();
    expect(screen.queryByText('Create visit')).not.toBeInTheDocument();
    expect(screen.queryByText('Reschedule')).not.toBeInTheDocument();
    expect(screen.queryByText('No-show')).not.toBeInTheDocument();
    expect(screen.queryByText('Cancel appointment')).not.toBeInTheDocument();
  });

  it('own appointment (canManage = true): displays phone, call, remind, notes, and management actions as expected', () => {
    show(
      appt({
        patientId: 'p1',
        patientPhone: '9032323890',
      }),
      true,
      {
        condition: 'Lumbar strain',
        requestNotes: 'Lower back stiffness for 2 weeks',
      }
    );

    // Patient name is rendered as a link to patient file
    expect(screen.getByRole('link', { name: 'Prem' })).toBeInTheDocument();

    // Sensitive info shown
    // The number itself is not printed in the panel: Call dials it (shown as the link's tooltip).
    expect(screen.queryByText('9032323890')).not.toBeInTheDocument();
    expect(screen.getByTitle('9032323890')).toHaveTextContent('Call');
    expect(screen.getByText('Condition')).toBeInTheDocument();
    expect(screen.getByText('Lumbar strain')).toBeInTheDocument();
    expect(screen.getByText('Patient says')).toBeInTheDocument();
    expect(screen.getByText('Lower back stiffness for 2 weeks')).toBeInTheDocument();

    // Communication actions shown
    expect(screen.getByText('Call')).toBeInTheDocument();
    expect(screen.getByText('Remind')).toBeInTheDocument();

    // Management actions shown
    expect(screen.getByRole('button', { name: /Mark arrived/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add note' })).toBeInTheDocument();
    expect(screen.getByText('Create visit')).toBeInTheDocument();
    expect(screen.getByText('Reschedule')).toBeInTheDocument();
    expect(screen.getByText('No-show')).toBeInTheDocument();
    expect(screen.getByText('Cancel appointment')).toBeInTheDocument();
  });

  it('when canManage is true but appointment has no patient phone or therapist phone: Reschedule and No-show still show', () => {
    show(
      appt({
        patientPhone: '',
      }),
      true
    );

    // Communication actions hidden because no phone
    expect(screen.queryByText('Call')).not.toBeInTheDocument();
    expect(screen.queryByText('Remind')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Message therapist' })).not.toBeInTheDocument();

    // Management quick actions MUST still show (no regression for managers/own appointments)
    expect(screen.getByText('Reschedule')).toBeInTheDocument();
    expect(screen.getByText('No-show')).toBeInTheDocument();
  });

  it('before arrival: Mark arrived is the main action; Add note and Create visit sit beside it; length in minutes', () => {
    show(appt());
    expect(screen.getByRole('button', { name: /Mark arrived/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add note' })).toBeInTheDocument();
    expect(screen.getByText('Create visit')).toBeInTheDocument();
    expect(screen.getByText('· 60m')).toBeInTheDocument();
    for (const name of ['Call', 'Remind', 'Reschedule', 'No-show', 'Cancel appointment']) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
  });

  it('after arrival: Complete visit replaces Mark arrived', () => {
    show(appt({ status: 'arrived' }));
    expect(screen.queryByRole('button', { name: /Mark arrived/ })).not.toBeInTheDocument();
    expect(screen.getByText('Complete visit')).toBeInTheDocument();
  });

  it('shows "Moved from" only when the time actually moved', () => {
    show(appt({ status: 'rescheduled', previousScheduledAt: at('10:00') }));
    expect(screen.queryByText(/Moved from/)).not.toBeInTheDocument();
    cleanup();
    show(appt({ status: 'rescheduled', previousScheduledAt: at('09:00') }));
    expect(screen.getByText(/Moved from/)).toBeInTheDocument();
  });

  it('without manage rights: no Reschedule, No-show or Cancel', () => {
    show(appt(), false);
    for (const name of ['Reschedule', 'No-show', 'Cancel appointment']) {
      expect(screen.queryByText(name)).not.toBeInTheDocument();
    }
  });
});

describe('AppointmentDetailsPanel confirmations', () => {
  afterEach(cleanup);

  it('asks before marking a no-show', async () => {
    const markAppointmentNoShow = vi.fn(async () => {});
    const bs = (await import('@/services')).bookingService as unknown as Record<string, unknown>;
    bs.markAppointmentNoShow = markAppointmentNoShow;
    show(appt());
    fireEvent.click(screen.getByText('No-show'));
    expect(markAppointmentNoShow).not.toHaveBeenCalled();
    expect(screen.getByText('Mark as no-show?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark no-show' }));
    expect(markAppointmentNoShow).toHaveBeenCalledWith('a1');
  });

  it('cancelling a series asks again, naming how many sessions go', () => {
    const onCancelSeries = vi.fn();
    render(
      <AppointmentDetailsPanel
        appointment={appt({ seriesId: 's1' } as Partial<Appointment>)}
        therapistName="Bm"
        therapistColor="#a6552f"
        therapistPhone={null}
        slotMinutes={30}
        canManage
        onClose={() => {}}
        onReschedule={() => {}}
        onCancelSeries={onCancelSeries}
        seriesFollowingCount={5}
      />
    );
    fireEvent.click(screen.getByText('Cancel appointment'));
    fireEvent.click(screen.getByText('Cancel this and later sessions…'));
    expect(onCancelSeries).not.toHaveBeenCalled();
    expect(screen.getByText('Cancel 5 sessions?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel 5 sessions' }));
    expect(onCancelSeries).toHaveBeenCalledTimes(1);
  });
});

describe('AppointmentDetailsPanel restore actions', () => {
  afterEach(cleanup);

  it('a no-show offers Undo no-show and Reschedule, and Undo calls the restore RPC', async () => {
    const restoreNoShowAppointment = vi.fn(async () => {});
    const bs = (await import('@/services')).bookingService as unknown as Record<string, unknown>;
    bs.restoreNoShowAppointment = restoreNoShowAppointment;
    show(appt({ status: 'no_show' }));
    expect(screen.getByRole('button', { name: 'Reschedule' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo no-show' }));
    expect(restoreNoShowAppointment).toHaveBeenCalledWith('a1');
  });

  it('an arrived appointment offers Undo arrived, which calls the restore RPC', async () => {
    const restoreArrivedAppointment = vi.fn(async () => {});
    const bs = (await import('@/services')).bookingService as unknown as Record<string, unknown>;
    bs.restoreArrivedAppointment = restoreArrivedAppointment;
    show(appt({ status: 'arrived' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo arrived' }));
    expect(restoreArrivedAppointment).toHaveBeenCalledWith('a1');
  });

  it('Undo arrived is not offered for a walk-in, to someone who cannot manage it, or once a visit exists', () => {
    show(appt({ status: 'arrived', source: 'walk_in' }));
    expect(screen.queryByRole('button', { name: 'Undo arrived' })).not.toBeInTheDocument();
    cleanup();
    show(appt({ status: 'arrived' }), false);
    expect(screen.queryByRole('button', { name: 'Undo arrived' })).not.toBeInTheDocument();
    cleanup();
    show(appt({ status: 'arrived', visitId: 'v1' }));
    expect(screen.queryByRole('button', { name: 'Undo arrived' })).not.toBeInTheDocument();
  });

  it('a cancelled appointment offers Restore, which calls the restore RPC', async () => {
    const restoreCancelledAppointment = vi.fn(async () => {});
    const bs = (await import('@/services')).bookingService as unknown as Record<string, unknown>;
    bs.restoreCancelledAppointment = restoreCancelledAppointment;
    show(appt({ status: 'cancelled', scheduledAt: new Date(Date.now() + 86_400_000).toISOString() }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore appointment' }));
    expect(restoreCancelledAppointment).toHaveBeenCalledWith('a1');
  });

  it('shows neither to someone who cannot manage the appointment, or once a visit exists', () => {
    show(appt({ status: 'no_show' }), false);
    expect(screen.queryByRole('button', { name: 'Undo no-show' })).not.toBeInTheDocument();
    cleanup();
    show(appt({ status: 'cancelled', visitId: 'v1', scheduledAt: new Date(Date.now() + 86_400_000).toISOString() }));
    expect(screen.queryByRole('button', { name: 'Restore appointment' })).not.toBeInTheDocument();
    cleanup();
    show(appt({ status: 'cancelled' })); // its time has passed: the server would refuse
    expect(screen.queryByRole('button', { name: 'Restore appointment' })).not.toBeInTheDocument();
  });
});

describe('AppointmentDetailsPanel cancel', () => {
  afterEach(cleanup);

  it('tells the page once the appointment is cancelled, so its time can be offered to anyone awaiting', async () => {
    cancelAppointment.mockResolvedValue(undefined);
    const onCancelled = vi.fn();
    const appointment = appt({});
    render(
      <AppointmentDetailsPanel
        appointment={appointment}
        therapistName="Bm"
        therapistColor="#a6552f"
        therapistPhone={null}
        slotMinutes={30}
        canManage
        onClose={() => {}}
        onReschedule={() => {}}
        onCancelled={onCancelled}
      />
    );
    fireEvent.click(screen.getByText('Cancel appointment'));
    expect(onCancelled).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Cancel this appointment?' })).getByRole('button', { name: 'Cancel appointment' }));
    await waitFor(() => expect(onCancelled).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' })));
    expect(cancelAppointment).toHaveBeenCalledWith('a1');
  });

  it('does not offer the time when the cancel fails', async () => {
    cancelAppointment.mockRejectedValue(new Error('boom'));
    const onCancelled = vi.fn();
    render(
      <AppointmentDetailsPanel appointment={appt({})} therapistName="Bm" therapistColor="#a6552f" therapistPhone={null} slotMinutes={30} canManage onClose={() => {}} onReschedule={() => {}} onCancelled={onCancelled} />
    );
    fireEvent.click(screen.getByText('Cancel appointment'));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Cancel this appointment?' })).getByRole('button', { name: 'Cancel appointment' }));
    await waitFor(() => expect(cancelAppointment).toHaveBeenCalled());
    expect(onCancelled).not.toHaveBeenCalled();
  });

  it('removes a walk-in from the queue: its own wording, and no freed time offered', async () => {
    cancelAppointment.mockResolvedValue(undefined);
    const onCancelled = vi.fn();
    render(
      <AppointmentDetailsPanel appointment={appt({ source: 'walk_in', status: 'arrived' })} therapistName="Bm" therapistColor="#a6552f" therapistPhone={null} slotMinutes={30} canManage onClose={() => {}} onReschedule={() => {}} onCancelled={onCancelled} />
    );
    expect(screen.queryByText('Cancel appointment')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Remove from queue'));
    const dialog = screen.getByRole('dialog', { name: /from today's queue\?/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(cancelAppointment).toHaveBeenCalledWith('a1'));
    expect(onCancelled).not.toHaveBeenCalled();
  });

  it('offers no messages for a removed walk-in', () => {
    render(
      <AppointmentDetailsPanel appointment={appt({ source: 'walk_in', status: 'cancelled', patientPhone: '9876543210' })} therapistName="Bm" therapistColor="#a6552f" therapistPhone="9123456780" slotMinutes={30} canManage onClose={() => {}} onReschedule={() => {}} />
    );
    expect(screen.queryByText('Let them know:')).not.toBeInTheDocument();
  });
});

describe('AppointmentDetailsPanel arrived note button', () => {
  afterEach(cleanup);
  const note = (id: string, over: Partial<ConsultationNote> = {}) =>
    ({ id, clinicId: 'c', patientId: 'pat', therapistId: 'me', status: 'completed', noteMode: 'initial', updatedAt: '2026-11-20T09:00:00Z', ...over }) as ConsultationNote;
  const ctx = (notes: ConsultationNote[]): ArrivedNoteContext => ({ notesFor: () => notes, isAdmin: false, myTherapistId: 'me' });

  it('names the note button by what the patient has, only on an arrived appointment with a patient', () => {
    show(appt({ status: 'arrived', patientId: 'pat' }), true, { arrivedNote: ctx([]) });
    fireEvent.click(screen.getByRole('button', { name: /^\+ Note/ }));
    const link = screen.getByRole('link', { name: 'Assessment' });
    expect(JSON.parse(link.getAttribute('data-search')!)).toEqual({ appointmentId: 'a1', from: '/workspace' });
    cleanup();
    show(appt({ status: 'arrived', patientId: 'pat' }), true, { arrivedNote: ctx([note('a1')]) });
    expect(screen.getByRole('link', { name: '+ Session note' })).toBeInTheDocument();
    cleanup();
    show(appt({ status: 'arrived', patientId: 'pat' }), true, { arrivedNote: ctx([note('d', { status: 'draft' })]) });
    expect(screen.getByRole('link', { name: 'Continue draft' })).toHaveAttribute('data-to', '/patients/$patientId/notes/$noteId');
  });

  it('hidden for a confirmed appointment, without a patient, and without the clinical context', () => {
    const none = /^\+ Session note$|^Continue draft$/;
    show(appt({ status: 'confirmed', patientId: 'pat' }), true, { arrivedNote: ctx([]) });
    expect(screen.queryByRole('link', { name: none })).toBeNull();
    expect(screen.queryByRole('button', { name: /^\+ Note/ })).toBeNull();
    cleanup();
    show(appt({ status: 'arrived', patientId: null }), true, { arrivedNote: ctx([]) });
    expect(screen.queryByRole('link', { name: none })).toBeNull();
    expect(screen.queryByRole('button', { name: /^\+ Note/ })).toBeNull();
    cleanup();
    show(appt({ status: 'arrived', patientId: 'pat' }), true);
    expect(screen.queryByRole('link', { name: none })).toBeNull();
    expect(screen.queryByRole('button', { name: /^\+ Note/ })).toBeNull();
  });
});
