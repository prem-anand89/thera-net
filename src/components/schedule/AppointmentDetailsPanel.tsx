import { CopyAddressButton } from '@/components/CopyAddressButton';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { notify } from '@/lib/notify';
import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ConfirmDialog, Pill, pillSmNeutral } from '@/components/ui';
import { useClinic } from '@/app/clinicContext';
import { toFriendlyMessage } from '@/lib/errors';
import { useLiveQuery } from 'dexie-react-hooks';
import { bookingService, repos } from '@/services';
import { HomeBadge, useShowsHome } from './LocationBadge';
import {
  APPOINTMENT_STATUS_LABEL,
  APPOINTMENT_STATUS_TONE,
  isActiveAppointmentStatus,
} from '@/domain/appointmentStatus';
import {
  appointmentMinutes,
  lengthLabel,
  minutesLabel,
  minutesOfDay,
  attendanceLevel, type Attendance,
} from '@/domain/schedule';
import type { Appointment } from '@/domain/types';
import { PatientFlagPills } from './PatientFlagPills';
import { ChangeTherapist } from './ChangeTherapist';
import { ArrivedNotePill } from './TodayAppointments';
import type { ArrivedNoteContext } from '@/domain/pendingNotes';
import type { PatientFlag } from '@/domain/patientFlags';
import type { NewVisitBackTarget } from '@/app/router';
import { IconClose, IconMessage, IconNoShow, IconPhone, IconReschedule } from '@/components/StatIcons';

const actionCls =
  'min-h-11 rounded-lg border border-[var(--border)] px-3 text-sm font-medium hover:bg-[var(--paper)] disabled:opacity-50';
// Quick actions: icon over a short label, a row of equal cells.
const quickCls =
  'flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[11px] font-medium text-[var(--teal)] hover:bg-[var(--teal-light)] disabled:opacity-50 [&>svg]:h-5 [&>svg]:w-5';

export function AttendanceNote({ attendance }: { attendance: Attendance | null }) {
  const level = attendance ? attendanceLevel(attendance) : null;
  if (!attendance || !level) return null;
  const what =
    level === 'low'
      ? `${attendance.cancelled} cancelled`
      : `${attendance.noShows} no-show${attendance.noShows === 1 ? '' : 's'}`;
  const advice = level === 'high' ? ' Call to confirm.' : level === 'low' ? ' Consider calling to confirm.' : '';
  return (
    <p className={`rounded-lg px-3 py-2 text-xs ${level === 'high' ? 'bg-[var(--rust-light)] text-[var(--rust-text)]' : 'bg-[var(--amber-light)] text-[var(--amber-strong)]'}`}>
      ! {what} in the last 6 months{attendance.attended ? ` · attended ${attendance.attended}` : ''}.{advice}
    </p>
  );
}

/** A booking that keeps moving is worth a word before it moves again. */
export const MOVED_NOTE_AT = 3;

/**
 * Google-Calendar-style details for one appointment: a right-hand panel from
 * `tab:` up, a bottom sheet on phones. All appointment actions live here so
 * calendar blocks and agenda rows stay glanceable.
 */
export function AppointmentDetailsPanel({
  appointment,
  therapistName,
  therapistColor,
  therapistPhone,
  patientMrno,
  slotMinutes,
  canManage,
  canTransfer = false,
  attendance,
  requestNotes,
  seriesLabel,
  flags = [],
  condition,
  onClose,
  onReschedule,
  onCancelSeries,
  onCancelled,
  seriesFollowingCount,
  onStartNote,
  returnTo,
  arrivedNote,
}: {
  appointment: Appointment | null;
  therapistName: string;
  therapistColor: string;
  therapistPhone?: string | null;
  /** The patient's ID, so two patients with one name can be told apart. */
  patientMrno?: string | null;
  slotMinutes: number;
  /** Admin / front desk, or the therapist the appointment belongs to. */
  canManage: boolean;
  /** Admin / front desk: may hand the booking to another therapist. */
  canTransfer?: boolean;
  attendance?: Attendance | null;
  /** The patient's note from the public booking request, if it came from one. */
  requestNotes?: string | null;
  /** e.g. "Session 3 of 8" when part of a repeat series. */
  seriesLabel?: string | null;
  /** All patient flags (New patient, Package 3/6, Balance due, no-shows). */
  flags?: PatientFlag[];
  /** The condition on file (primary, else the latest visit's). */
  condition?: string | null;
  onClose: () => void;
  onReschedule: (appointment: Appointment) => void;
  /** Cancels this and the following sessions of its series. */
  onCancelSeries?: (appointment: Appointment) => void;
  /** Called after this appointment was cancelled, so the page can offer its freed time to anyone awaiting. */
  onCancelled?: (appointment: Appointment) => void;
  /** Sessions a series cancel would cancel (this one and the active ones after it), shown in its confirm. */
  seriesFollowingCount?: number;
  /** Opens "Start note" — notes now, service and payment later. */
  onStartNote?: (appointment: Appointment) => void;
  /** Page this panel is on, so a visit completed from it returns here. */
  returnTo?: NewVisitBackTarget;
  /** Clinical roles only: names the note button beside Complete visit on an arrived appointment. */
  arrivedNote?: ArrivedNoteContext;
}) {
  const clinic = useClinic();
  const dialogRef = useDialogBehavior<HTMLElement>(Boolean(appointment), onClose);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmNoShow, setConfirmNoShow] = useState(false);
  const [confirmSeries, setConfirmSeries] = useState(false);
  const [copied, setCopied] = useState(false);

  const isHome = useShowsHome(appointment);
  const homeAddress = useLiveQuery(
    async () => (isHome && appointment?.patientId ? (await repos.patients.get(appointment.patientId))?.address ?? null : null),
    [isHome, appointment?.patientId]
  );

  useEffect(() => {
    setCopied(false);
  }, [appointment?.id]);

  if (!appointment) return null;
  const start = minutesOfDay(appointment.scheduledAt);
  const minutes = appointmentMinutes(appointment, slotMinutes);
  const active = isActiveAppointmentStatus(appointment.status);
  const dateLabel = new Date(appointment.scheduledAt).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  // A reschedule can keep the time (e.g. a therapist change); only show
  // "Moved from" when the time itself moved.
  const movedFrom =
    appointment.previousScheduledAt && appointment.previousScheduledAt !== appointment.scheduledAt
      ? `${new Date(appointment.previousScheduledAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} · ${minutesLabel(minutesOfDay(appointment.previousScheduledAt))}`
      : null;
  const open = !appointment.visitId && appointment.status !== 'cancelled' && appointment.status !== 'no_show';
  const arrived = appointment.status === 'arrived';
  // A walk-in never held a booked slot: it is removed from the queue, not cancelled, and nobody needs a message.
  const walkIn = appointment.source === 'walk_in';
  // cancel_appointment takes a booked appointment before arrival, or a walk-in (always arrived) with no visit yet.
  const removable = active || (walkIn && arrived && !appointment.visitId);
  const timeRange = `${minutesLabel(start)}–${minutesLabel(start + minutes)}`;
  const messageInput = {
    patientName: appointment.patientName,
    patientPhone: appointment.patientPhone,
    clinicName: clinic.name,
    clinicAddress: clinic.address,
    location: appointment.location,
    scheduledAt: appointment.scheduledAt,
    therapistName,
  };
  const therapistInput = {
    therapistName,
    therapistPhone: therapistPhone ?? null,
    patientName: appointment.patientName,
    scheduledAt: appointment.scheduledAt,
  };

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      notify.error(toFriendlyMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function copyDetails() {
    const text = `${appointment!.patientName} · ${dateLabel}, ${timeRange} · ${therapistName}`;
    void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => setCopied(false));
  }

  return (
    <>
      <div className="fixed inset-0 z-30 bg-[var(--ink)]/30 tab:bg-[var(--ink)]/10" onClick={onClose} aria-hidden />
      <aside
        ref={dialogRef} role="dialog"
        aria-modal="true"
        aria-labelledby="appointment-details-title"
        className="fixed inset-x-0 bottom-0 z-40 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl tab:inset-y-0 tab:left-auto tab:right-0 tab:max-h-none tab:w-[380px] tab:rounded-none tab:border-l tab:border-[var(--border)] tab:p-5"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border)] tab:hidden" aria-hidden />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="appointment-details-title" className="font-display text-lg font-semibold text-[var(--ink)]">
              {canManage && appointment.patientId ? (
                <Link to="/patients/$patientId" params={{ patientId: appointment.patientId }} className="text-[var(--teal)] outline-none hover:underline focus-visible:underline">
                  {appointment.patientName}
                </Link>
              ) : (
                appointment.patientName
              )}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Pill tone={APPOINTMENT_STATUS_TONE[appointment.status]}>{APPOINTMENT_STATUS_LABEL[appointment.status]}</Pill>
              <HomeBadge record={appointment} />
              {canManage && patientMrno && <span className="font-num text-xs text-[var(--muted)]" data-patient-id>{patientMrno}</span>}
              {seriesLabel && <span className="text-xs text-[var(--muted)]">{seriesLabel}</span>}
              {canManage && <PatientFlagPills flags={flags.filter((flag) => flag.key !== 'noshow')} />}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
            onClick={onClose}
          >
            <IconClose className="h-5 w-5" />
          </button>
        </div>

        {/* Facts in reading order. The patient's clinical lines sit in a soft card; then the therapist and the booking. The phone is not shown here: Call dials it and Remind uses it. */}
        <div className="mt-4 space-y-3 text-sm">
          {canManage && isHome && (
            <div className="rounded-xl bg-[var(--sky-light)] px-3 py-2.5">
              <p className="text-xs font-semibold text-[var(--sky-strong)]">Home visit</p>
              {homeAddress === undefined ? null : homeAddress ? (
                <>
                  <p className="mt-1 whitespace-pre-line text-[var(--ink)]">{homeAddress}</p>
                  <div className="mt-2">
                    <CopyAddressButton key={appointment.id} address={homeAddress} />
                  </div>
                </>
              ) : (
                <p className="mt-1 text-[var(--muted)]">No address on file. Add one from the patient profile.</p>
              )}
            </div>
          )}
          {canManage && (condition || requestNotes) && (
            <dl className="space-y-2 rounded-xl bg-[var(--paper)] px-3 py-2.5">
              {condition && (
                <div className="grid grid-cols-[5.5rem_1fr] gap-x-2">
                  <dt className="text-[var(--muted)]">Condition</dt>
                  <dd className="text-[var(--ink)]">{condition}</dd>
                </div>
              )}
              {requestNotes && (
                <div className="grid grid-cols-[5.5rem_1fr] gap-x-2">
                  <dt className="text-[var(--muted)]">Patient says</dt>
                  <dd className="text-[var(--ink)]">{requestNotes}</dd>
                </div>
              )}
            </dl>
          )}
          <dl className="space-y-2">
            <div className="flex min-h-8 items-center gap-1.5">
              <dt className="sr-only">Therapist</dt>
              <dd className="flex min-w-0 items-center gap-2 text-[var(--ink)]">
                {active && canTransfer ? (
                  <ChangeTherapist key={appointment.id} appointment={appointment} slotMinutes={slotMinutes} therapistName={therapistName} therapistColor={therapistColor} />
                ) : (
                  <>
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: therapistColor }} aria-hidden />
                    <span className="truncate">{therapistName}</span>
                  </>
                )}
              </dd>
              {active && canManage && therapistPhone && (
                <button
                  type="button"
                  aria-label="Message therapist"
                  className="relative inline-flex min-h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--teal)] before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] hover:bg-[var(--teal-light)] [&>svg]:h-4 [&>svg]:w-4"
                  onClick={() => bookingService.messageTherapist(appointment.status === 'rescheduled' ? 'rescheduled' : 'booked', therapistInput)}
                >
                  <IconMessage />
                  Message
                </button>
              )}
            </div>
            <div>
              <dt className="sr-only">When</dt>
              <dd className="font-medium text-[var(--ink)]">
                {dateLabel} · {timeRange} <span className="font-normal text-[var(--muted)]">· {lengthLabel(minutes)}</span>
              </dd>
              {canManage && movedFrom && <dd className="mt-0.5 text-xs text-[var(--muted)]">Moved from {movedFrom}</dd>}
            </div>
          </dl>
        </div>

        {canManage && (
          <div className="mt-3">
            <AttendanceNote attendance={attendance ?? null} />
            {appointment.rescheduleCount >= MOVED_NOTE_AT && (
              <p className="mt-1.5 text-xs text-[var(--muted)]">This booking has been moved {appointment.rescheduleCount} times.</p>
            )}
          </div>
        )}

        {/* One main action by state: Mark arrived before they come, Complete
            visit once they have. Start note / Create visit sit beside each
            other as the secondary pair. */}
        {open && canManage && (
          <div className="mt-4 space-y-2">
            {active && (
              <button
                type="button"
                disabled={busy}
                className="flex min-h-11 w-full items-center justify-center rounded-lg bg-[var(--moss)] px-3 text-sm font-medium text-white hover:bg-[var(--moss-strong)] disabled:opacity-50"
                onClick={() => void run(() => bookingService.markAppointmentArrived(appointment.id))}
              >
                Mark arrived
              </button>
            )}
            {arrived && (
              <div className="flex items-center justify-between gap-3 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]">
                <span>Complete visit to add service and payment.</span>
                {/* A walk-in was never booked, so there is nothing to go back to; it is removed from the queue instead. */}
                {appointment.source !== 'walk_in' && (
                  <button
                    type="button"
                    disabled={busy}
                    className="min-h-9 shrink-0 font-medium underline disabled:opacity-50"
                    onClick={() => void run(() => bookingService.restoreArrivedAppointment(appointment.id))}
                  >
                    Undo arrived
                  </button>
                )}
              </div>
            )}
            {/* Arrived: Complete visit is the one big action; the note buttons sit under it as a quiet row of equal pills
                (a 44px button beside 24px pills, all squeezed in one row, wrapped "Complete visit" onto two lines). */}
            {arrived ? (
              <div className="space-y-2">
                <Link
                  to="/visits/new"
                  search={{
                    appointmentId: appointment.id,
                    prefillName: appointment.patientName,
                    prefillPhone: appointment.patientPhone,
                    ...(appointment.patientId ? { patientId: appointment.patientId } : {}),
                    ...(returnTo ? { from: returnTo } : {}),
                  }}
                  className="flex min-h-11 w-full items-center justify-center rounded-lg bg-[var(--teal)] px-3 text-sm font-medium text-white hover:bg-[var(--teal-strong)]"
                >
                  Complete visit
                </Link>
                {(onStartNote || arrivedNote) && (
                  <div className="flex flex-wrap items-center gap-2">
                    <ArrivedNotePill appointment={appointment} context={arrivedNote} />
                    {onStartNote && (
                      <button type="button" className={pillSmNeutral} onClick={() => onStartNote(appointment)}>
                        Add note
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {onStartNote && (
                  <button type="button" className={`${actionCls} flex-1 text-[var(--teal)]`} onClick={() => onStartNote(appointment)}>
                    Add note
                  </button>
                )}
                <Link
                  to="/visits/new"
                  search={{
                    appointmentId: appointment.id,
                    prefillName: appointment.patientName,
                    prefillPhone: appointment.patientPhone,
                    ...(appointment.patientId ? { patientId: appointment.patientId } : {}),
                    ...(returnTo ? { from: returnTo } : {}),
                  }}
                  className={`${actionCls} flex flex-1 items-center justify-center text-[var(--teal)]`}
                >
                  Create visit
                </Link>
              </div>
            )}
          </div>
        )}

        {active && canManage && (
          <div className="mt-4 grid auto-cols-fr grid-flow-col gap-1 border-t border-[var(--border)] pt-3">
            {appointment.patientPhone && (
              <a href={`tel:${appointment.patientPhone}`} title={appointment.patientPhone} className={quickCls}>
                <IconPhone />
                Call
              </a>
            )}
            {appointment.patientPhone && (
              <button type="button" className={quickCls} onClick={() => bookingService.messagePatient('reminder', messageInput)}>
                <IconMessage />
                Remind
              </button>
            )}
            <button type="button" disabled={busy} className={quickCls} onClick={() => onReschedule(appointment)}>
              <IconReschedule />
              Reschedule
            </button>
            <button
              type="button"
              disabled={busy}
              className={`${quickCls} !text-[var(--muted)]`}
              onClick={() => setConfirmNoShow(true)}
            >
              <IconNoShow />
              No-show
            </button>
          </div>
        )}

        {appointment.status === 'no_show' && canManage && !appointment.visitId && (
          <div className="mt-4 rounded-lg bg-[var(--paper)] p-3">
            <p className="text-sm text-[var(--ink)]">No-show. Marked by mistake? Undo, or rebook.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                className={`${actionCls} text-[var(--teal)]`}
                onClick={() => void run(() => bookingService.restoreNoShowAppointment(appointment.id))}
              >
                Undo no-show
              </button>
              <button type="button" disabled={busy} className={`${actionCls} text-[var(--teal)]`} onClick={() => onReschedule(appointment)}>
                Reschedule
              </button>
            </div>
          </div>
        )}

        {appointment.status === 'cancelled' && canManage && !appointment.visitId && new Date(appointment.scheduledAt).getTime() > Date.now() && (
          <div className="mt-4 rounded-lg bg-[var(--paper)] p-3">
            <p className="text-sm text-[var(--ink)]">Cancelled by mistake? Restore checks the time is free.</p>
            <div className="mt-2">
              <button
                type="button"
                disabled={busy}
                className={`${actionCls} text-[var(--teal)]`}
                onClick={() => void run(() => bookingService.restoreCancelledAppointment(appointment.id))}
              >
                Restore appointment
              </button>
            </div>
          </div>
        )}

        {appointment.status === 'cancelled' && canManage && !walkIn && (
          <div className="mt-4 rounded-lg bg-[var(--paper)] p-3">
            <p className="text-sm text-[var(--ink)]">Let them know:</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {appointment.patientPhone && (
                <button type="button" className={`${actionCls} text-[var(--teal)]`} onClick={() => bookingService.messagePatient('cancelled', messageInput)}>
                  Message patient
                </button>
              )}
              {therapistPhone && (
                <button type="button" className={`${actionCls} text-[var(--teal)]`} onClick={() => bookingService.messageTherapist('cancelled', therapistInput)}>
                  Message therapist
                </button>
              )}
            </div>
          </div>
        )}

        <div className="mt-1 flex items-center justify-between gap-3 text-xs">
          <button type="button" className="min-h-11 text-[var(--muted)] hover:text-[var(--ink)]" onClick={copyDetails}>
            {copied ? 'Copied' : 'Copy details'}
          </button>
          {removable && canManage && (
            <button type="button" disabled={busy} className="min-h-11 font-medium text-[var(--rust)] hover:underline disabled:opacity-50" onClick={() => setConfirmCancel(true)}>
              {walkIn ? 'Remove from queue' : 'Cancel appointment'}
            </button>
          )}
        </div>
        {active && canManage && !therapistPhone && (
          <p className="text-[11px] text-[var(--muted)]">Add {therapistName}'s phone in Team → Staff to message them.</p>
        )}
      </aside>
      <ConfirmDialog
        open={confirmCancel}
        title={walkIn ? `Remove ${appointment.patientName} from today's queue?` : 'Cancel this appointment?'}
        message={
          walkIn ? (
            'If they come back later, add them again with + Check in on the Workspace.'
          ) : (
          <>
            {appointment.patientName} · {dateLabel}, {minutesLabel(start)}. The time becomes free again.
            {onCancelSeries && (
              <button
                type="button"
                className="mt-3 block text-sm font-medium text-[var(--rust)] hover:underline"
                onClick={() => {
                  setConfirmCancel(false);
                  setConfirmSeries(true);
                }}
              >
                Cancel this and later sessions…
              </button>
            )}
          </>
          )
        }
        confirmLabel={walkIn ? 'Remove' : 'Cancel appointment'}
        cancelLabel="Keep"
        destructive
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          void run(async () => {
            await bookingService.cancelAppointment(appointment.id);
            // Only a booked slot frees time to offer to someone awaiting.
            if (!walkIn) onCancelled?.(appointment);
          });
        }}
      />
      <ConfirmDialog
        open={confirmNoShow}
        title="Mark as no-show?"
        message={`${appointment.patientName} · ${dateLabel}, ${minutesLabel(start)}. This is recorded in their attendance history.`}
        confirmLabel="Mark no-show"
        cancelLabel="Keep"
        onCancel={() => setConfirmNoShow(false)}
        onConfirm={() => {
          setConfirmNoShow(false);
          void run(() => bookingService.markAppointmentNoShow(appointment.id));
        }}
      />
      <ConfirmDialog
        open={confirmSeries && Boolean(onCancelSeries)}
        title={seriesFollowingCount ? `Cancel ${seriesFollowingCount} sessions?` : 'Cancel this and following sessions?'}
        message={`${appointment.patientName}: this session (${dateLabel}, ${minutesLabel(start)}) and every active session after it in the series. Their times become free again, and the patient is not told automatically.`}
        confirmLabel={seriesFollowingCount ? `Cancel ${seriesFollowingCount} sessions` : 'Cancel sessions'}
        cancelLabel="Keep"
        destructive
        onCancel={() => setConfirmSeries(false)}
        onConfirm={() => {
          setConfirmSeries(false);
          onCancelSeries?.(appointment);
        }}
      />
    </>
  );
}
