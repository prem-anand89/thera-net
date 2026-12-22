import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useDepartment } from '@/app/DepartmentContext';
import { ConfirmDialog } from '@/components/ui';
import { therapistsInDepartment } from '@/domain/departments';
import { departmentHours } from '@/domain/departmentHours';
import {
  appointmentMinutes,
  isTherapistSlotOccupied,
  minutesLabel,
  minutesOfDay,
  minutesToTime,
  slotHoursStatus,
  toLocalDateStr,
  workingIntervals,
} from '@/domain/schedule';
import type { Appointment, Therapist } from '@/domain/types';
import { toFriendlyMessage } from '@/lib/errors';
import { notify } from '@/lib/notify';
import { bookingService, repos } from '@/services';
import { useLeaveLookup } from '@/features/leave/useLeaveLookup';
import { therapistColor } from './scheduleColors';

/**
 * Hands a booking to another therapist without touching its date or time (admin / front desk). Therapists already
 * booked then are listed but cannot be picked; one outside their hours can, with a warning in the confirm.
 */
export function ChangeTherapist({ appointment, slotMinutes }: { appointment: Appointment; slotMinutes: number }) {
  const clinic = useClinic();
  const { department } = useDepartment();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<{ therapist: Therapist; offHours: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const leaveFor = useLeaveLookup(clinic.id);
  const data = useLiveQuery(
    async () =>
      open
        ? { therapists: await repos.therapists.list(clinic.id, true), appointments: await repos.appointments.listByClinic(clinic.id) }
        : undefined,
    [open, clinic.id]
  );

  const at = new Date(appointment.scheduledAt);
  const date = toLocalDateStr(at);
  const start = minutesOfDay(appointment.scheduledAt);
  const minutes = appointmentMinutes(appointment, slotMinutes);
  const hours = departmentHours(clinic, department).clinicHours;

  const choices = therapistsInDepartment(department, data?.therapists ?? [])
    .filter((t) => t.active !== false && t.id !== appointment.therapistId)
    .map((therapist) => ({
      therapist,
      busy: isTherapistSlotOccupied(data?.appointments ?? [], therapist.id, date, minutesToTime(start), minutes, {
        fallbackMinutes: slotMinutes,
        ignoreAppointmentId: appointment.id,
      }),
      offHours:
        slotHoursStatus({
          minutes: start,
          length: minutes,
          working: workingIntervals(therapist.workingHours, date, hours, leaveFor(therapist.id, date)),
          clinicHours: hours,
        }) === 'outside_therapist',
    }));

  async function move(therapist: Therapist) {
    setPicked(null);
    setBusy(true);
    try {
      await bookingService.rescheduleAppointment(appointment.id, appointment.scheduledAt, minutes, therapist.id);
      setOpen(false);
      notify.info(`${appointment.patientName} is now with ${therapist.name}.`);
    } catch (error) {
      notify.error(toFriendlyMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        disabled={busy}
        className="min-h-9 rounded-md text-xs font-medium text-[var(--teal)] hover:underline disabled:opacity-50"
        onClick={() => setOpen((current) => !current)}
      >
        {appointment.therapistId ? 'Change therapist' : 'Assign therapist'}
      </button>
      {open && data && (
        <ul className="mt-1 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]" aria-label="Therapists">
          {choices.length === 0 && <li className="px-3 py-2.5 text-[var(--muted)]">No other therapist to move to.</li>}
          {choices.map(({ therapist, busy: taken, offHours }) => (
            <li key={therapist.id}>
              <button
                type="button"
                disabled={taken || busy}
                className="flex min-h-11 w-full items-center gap-2 px-3 text-left hover:bg-[var(--paper)] disabled:cursor-not-allowed disabled:text-[var(--muted)] disabled:hover:bg-transparent"
                onClick={() => setPicked({ therapist, offHours })}
              >
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: therapistColor(therapist.id, therapist.color) }} />
                <span className="min-w-0 flex-1 truncate">{therapist.name}</span>
                <span className="shrink-0 text-xs text-[var(--muted)]">{taken ? 'Booked then' : offHours ? 'Off then' : 'Free'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={picked !== null}
        title={`Move to ${picked?.therapist.name ?? 'another therapist'}?`}
        message={
          picked
            ? `${appointment.patientName}, ${minutesLabel(start)}. The date and time stay the same.${picked.offHours ? ` This is outside ${picked.therapist.name}'s hours.` : ''}${appointment.seriesId ? ' Only this session moves.' : ''}`
            : ''
        }
        confirmLabel="Move"
        cancelLabel="Keep"
        onCancel={() => setPicked(null)}
        onConfirm={() => picked && void move(picked.therapist)}
      />
    </div>
  );
}
