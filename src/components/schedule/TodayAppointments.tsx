import { useMemo, useState, type ReactNode } from 'react';
import { HomeBadge } from './LocationBadge';
import { Link } from '@tanstack/react-router';
import { NoteMenu } from '@/components/visit/NoteMenu';
import type { Appointment } from '@/domain/types';
import { appointmentMinutes, lengthLabel, minutesLabel, minutesOfDay, toLocalDateStr } from '@/domain/schedule';
import { formatDateDM } from '@/domain/fiscalYear';
import { APPOINTMENT_STATUS_LABEL, APPOINTMENT_STATUS_TONE } from '@/domain/appointmentStatus';
import { Pill, TherapistPill, pillSmAccent, pillSmDanger, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { useShowMore, ShowMoreFooter } from '@/components/ShowMore';
import { partitionTodayAppointments } from './todayPartition';
import type { ToCollectRow } from './toCollect';
import { formatAmount } from '@/domain/money';
import { appointmentFill } from './scheduleColors';
import { PatientFlagPills } from './PatientFlagPills';
import { appointmentReason, patientFlags, type PatientFlagContext } from '@/domain/patientFlags';
import { buildWhatsAppSendUrl, telHref } from '@/lib/pdfShare';
import { arrivedNoteAction, type ArrivedNoteContext } from '@/domain/pendingNotes';

const UPCOMING_LIMIT = 5;
const DONE_OPEN_KEY = 'theranet:today-done-open';

const sectionHeading = 'mb-1.5 text-xs font-medium text-[var(--muted)]';
/** Flat divided rows bleeding to the card edge — the same density as the
 *  Visits tab's list (`ResponsiveVisitList`), and the Schedule grid's colour
 *  code (`appointmentFill`): therapist-colour edge, status fill. */
const listCls = 'divide-y divide-[var(--border)] border-y tab:border-t-0 border-[var(--border)]';

/** Tighter columns on iPad portrait (`tab:` only, keeping `6.75rem` wrapped proportions); roomier from `desktop:` so `Complete visit` and `+ Note` sit cleanly right-aligned. */
function appointmentGridCols(showTherapist: boolean) {
  return showTherapist
    ? 'tab:grid tab:grid-cols-[4.25rem_minmax(5.75rem,7rem)_minmax(7.25rem,1fr)_5.5rem_minmax(0,8.5rem)_6.75rem] tab:items-center tab:gap-x-2 tab:gap-y-1 desktop:grid-cols-[4.5rem_9.5rem_minmax(0,1fr)_9.5rem_9.5rem_13.5rem] desktop:gap-x-2.5 desktop:gap-y-0'
    : 'tab:grid tab:grid-cols-[4.25rem_minmax(6.25rem,8.5rem)_minmax(7.25rem,1fr)_5.5rem_6.75rem] tab:items-center tab:gap-x-2 desktop:grid-cols-[4.5rem_10.5rem_minmax(0,1fr)_8rem_13.5rem] desktop:gap-x-2.5';
}

function TabAppointmentTable({ children }: { children: ReactNode }) {
  return (
    <div className="tab:-mx-5 tab:overflow-x-auto tab:overflow-y-visible">
      <div className="min-w-full tab:min-w-[41rem] desktop:min-w-0">{children}</div>
    </div>
  );
}

/** `pl-5` = the rows' 4px therapist edge + their padding, so each heading stands over its column. */
function AppointmentListHeader({ showTherapist }: { showTherapist: boolean }) {
  return (
    <div
      className={`hidden ${appointmentGridCols(showTherapist)} py-2 pl-5 pr-4 border-y border-[var(--border)] bg-[var(--paper)] text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]`}
    >
      <div>Time</div>
      <div>Patient</div>
      <div>Condition / Notes</div>
      <div>Contact</div>
      {showTherapist && <div>Therapist</div>}
      <div className="text-right">Action</div>
    </div>
  );
}

/**
 * The note button on an arrived appointment (here and in the appointment panel): straight to the editor, carrying the
 * appointment so the note is linked to the visit that is completed from it. Continue draft when the viewer has an open
 * assessment draft, else + Note (Assessment or Quick note) / + Session note by what the patient already has and whether they came before. Nothing without a patient file.
 */
export function ArrivedNotePill({
  appointment,
  context,
  shortOnPhone = false,
}: {
  appointment: Appointment;
  context?: ArrivedNoteContext;
  /** In a phone's row the button shares one line with Complete, so its label is "Draft" or "+ Note" there. */
  shortOnPhone?: boolean;
}) {
  if (!context || !appointment.patientId) return null;
  const patientId = appointment.patientId;
  const action = arrivedNoteAction({
    notes: context.notesFor(patientId),
    isAdmin: context.isAdmin,
    myTherapistId: context.myTherapistId,
    followUp: context.isFollowUp?.(patientId),
  });
  const search = { appointmentId: appointment.id, from: '/workspace' as const };
  const label = (full: string, short: string) =>
    shortOnPhone ? (
      <>
        <span className="tab:hidden">{short}</span>
        <span className="hidden tab:inline">{full}</span>
      </>
    ) : (
      full
    );
  if (action.kind === 'continue') {
    return (
      <Link to="/patients/$patientId/notes/$noteId" params={{ patientId, noteId: action.noteId }} search={search} className={pillSmAccent} aria-label="Continue draft">
        {label('Continue draft', 'Draft')}
      </Link>
    );
  }
  return action.kind === 'assessment' ? (
    <NoteMenu patientId={patientId} search={search} className={pillSmAccent} />
  ) : (
    <Link to="/patients/$patientId/notes/new-session" params={{ patientId }} search={search} className={pillSmAccent} aria-label="+ Session note">
      {label('+ Session note', '+ Note')}
    </Link>
  );
}

/**
 * Workspace → Today → Appointments. Kept short so it never pushes the rest
 * of the page down: visits in progress (arrived, service not added yet),
 * then the next few upcoming, and finished ones folded away.
 */
export function TodayAppointments({
  appointments,
  slotMinutes,
  nextUpId,
  colorFor,
  therapistNameFor,
  showTherapist,
  onSelect,
  flagContext,
  mrnoFor,
  dueByVisitId,
  toCollect,
  onTakePayment,
  onMarkArrived,
  onUndoArrived,
  onUndoNoShow,
  onRestoreCancelled,
  arrivedNote,
}: {
  appointments: Appointment[];
  slotMinutes: number;
  nextUpId: string | null;
  colorFor: (appointment: Appointment) => string;
  therapistNameFor: (appointment: Appointment) => string;
  showTherapist: boolean;
  onSelect: (appointment: Appointment) => void;
  /** Patient flags + condition (`usePatientFlagContext`); omit to hide them. */
  flagContext?: PatientFlagContext;
  /** Patient ID for an appointment's patient (undefined when the appointment has no patient file). */
  mrnoFor?: (patientId: string | null | undefined) => string | undefined;
  /** Today's logged visits: true = still owes money, false = settled. Finished rows show Due / Paid from it. */
  dueByVisitId?: Map<string, boolean>;
  /** Counter collection (billing-staff clinics, viewers who can collect): today's outpatient dues, any therapist. Omit to hide the section. */
  toCollect?: ToCollectRow[];
  onTakePayment?: (row: ToCollectRow) => void;
  /** One-tap "Arrived" on an upcoming row (otherwise it takes row, panel, button). */
  onMarkArrived?: (appointment: Appointment) => void | Promise<unknown>;
  /** Reverses a mistaken "Arrived" (booked appointments only; a walk-in has nothing to go back to). */
  onUndoArrived?: (appointment: Appointment) => void | Promise<unknown>;
  /** Reverses a mistaken no-show; Rebook is the row itself (opens the panel with Reschedule). */
  onUndoNoShow?: (appointment: Appointment) => void | Promise<unknown>;
  /** Brings a cancelled appointment back (managers). Shown only while its time is still ahead. */
  onRestoreCancelled?: (appointment: Appointment) => void | Promise<unknown>;
  /** Clinical roles only: names the note button beside Complete visit. Omit to hide it. */
  arrivedNote?: ArrivedNoteContext;
}) {
  const [showAll, setShowAll] = useState(false);
  // One request per row at a time: a second tap on Arrived / Undo / Restore while the first
  // is in flight would send a second call that the server rejects with an error toast.
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const guarded = (id: string, action: () => unknown) => {
    if (pendingIds.has(id)) return;
    setPendingIds((current) => new Set(current).add(id));
    void Promise.resolve(action()).finally(() =>
      setPendingIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      })
    );
  };
  // Concluded appointments fold is closed by default, remembered per device.
  const [doneOpen, setDoneOpen] = useState(() => {
    try {
      return localStorage.getItem(DONE_OPEN_KEY) === 'open';
    } catch {
      return false;
    }
  });

  const { inProgress, upcoming, logged, noShows, cancelled, pendingCount, doneCount } =
    useMemo(() => partitionTodayAppointments(appointments), [appointments]);
  const loggedMore = useShowMore(logged, logged.length, 10);

  const shownUpcoming = showAll ? upcoming : upcoming.slice(0, UPCOMING_LIMIT);
  const sectionCount = [inProgress.length > 0, upcoming.length > 0].filter(Boolean).length;

  const row = (a: Appointment, end: ReactNode, note?: string, showEndOnMobile = false, twoButtons = false) => {
    const length = lengthLabel(appointmentMinutes(a, slotMinutes));
    const color = colorFor(a);
    // Same colour code as the Schedule grid: therapist edge + status fill.
    const fill = appointmentFill(a, color);
    const flags = patientFlags(a, flagContext);
    const reason = appointmentReason(a, flagContext);
    const isOtherDay = toLocalDateStr(new Date(a.scheduledAt)) !== toLocalDateStr(new Date());
    const wideDetail = [note, reason?.text].filter(Boolean).join(', ');
    // Only states worth a word on a phone; "Visit logged" / "Done" are said by the Paid / Due marker.
    const mobileNote = note && note !== 'Visit logged' && note !== 'Done' && !(twoButtons && note === 'Arrived') ? note : undefined;
    // A row with two buttons gives the name a line of its own; the time stays first, on the line above it.
    const phoneTime = (
      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-[var(--ink)] tab:hidden font-num">
        {minutesLabel(minutesOfDay(a.scheduledAt))}
        {isOtherDay && <span className="font-normal text-[var(--muted)]"> · {formatDateDM(a.scheduledAt)}</span>}
      </span>
    );
    const noteClass =
      note === 'Rescheduled'
        ? 'font-medium text-[var(--amber-strong,#b45309)]'
        : note === 'No-show'
          ? 'font-medium text-[var(--rust)]'
          : note === 'Walk-in' || note === 'Arrived'
            ? 'font-medium text-[var(--ink)]'
            : 'font-medium';
    return (
      <li
        key={a.id}
        // Phone: patient on the left, the buttons on the same line (they wrap below only when they cannot fit, e.g.
        // + Note and Complete on a 320px screen), so a row is two lines tall.
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 border-l-4 py-2 px-3 tab:min-w-0 tab:px-4 ${appointmentGridCols(showTherapist)} hover:bg-[var(--teal-light)] transition-colors`}
        style={{ borderLeftColor: color, background: fill.background }}
      >
        {/* Col 1: Time & duration */}
        <div className="hidden tab:block text-xs text-[var(--ink)]">
          <div className="whitespace-nowrap font-semibold tabular-nums text-sm font-num">
            {minutesLabel(minutesOfDay(a.scheduledAt))}
          </div>
          <div className="text-[11px] font-normal text-[var(--muted)] font-num tabular-nums">{length}</div>
          {isOtherDay && <div className="text-[11px] font-normal text-[var(--muted)]">{formatDateDM(a.scheduledAt)}</div>}
        </div>

        {/* Col 2: Patient */}
        <button
          type="button"
          className={`min-w-0 flex-1 ${twoButtons ? 'flex basis-24 flex-col tab:block' : 'basis-36'} text-left cursor-pointer focus:outline-none tab:flex-none tab:basis-auto`}
          onClick={() => onSelect(a)}
        >
          <div className="flex items-center gap-1.5">
            {!twoButtons && <span className="flex shrink-0 text-[13px] tab:hidden">{phoneTime}</span>}
            <span className={`truncate font-display text-sm font-medium ${fill.kind === 'done' ? 'text-[var(--muted)]' : fill.kind === 'no_show' ? 'text-[var(--rust)]' : fill.kind === 'cancelled' ? 'text-[var(--muted)] line-through' : 'text-[var(--ink)]'}`}>
              {a.patientName}
            </span>
            <HomeBadge record={a} />
            {a.id === nextUpId && (
              <span className="shrink-0 rounded-full bg-[var(--teal)] px-1.5 text-[10px] font-medium leading-4 text-white">Next</span>
            )}
          </div>
          {mrnoFor?.(a.patientId) && (
            <div className="hidden truncate font-num text-xs text-[var(--muted)] tab:block" data-patient-id>
              {mrnoFor(a.patientId)}
            </div>
          )}
          {/* Phone: the line under the name, or above it when the row has two buttons (time first). */}
          {(twoButtons || mobileNote || reason?.text || flags.length > 0) && (
            <div className={`${twoButtons ? 'order-first mb-0.5' : 'mt-0.5'} flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--muted)] tab:hidden`}>
              {twoButtons && phoneTime}
              {twoButtons && (mobileNote || reason?.text || flags.length > 0) && <span>·</span>}
              {mobileNote && <span className={noteClass}>{mobileNote}</span>}
              {mobileNote && (reason?.text || flags.length > 0) && <span>·</span>}
              {reason?.text && <span className="truncate">{reason.text}</span>}
              {reason?.text && flags.length > 0 && <span>·</span>}
              <PatientFlagPills flags={flags} max={2} />
            </div>
          )}
        </button>

        {/* Col 3: Condition / Notes */}
        <div
          className="hidden tab:flex min-w-0 flex-col justify-center gap-0.5 overflow-hidden text-sm text-[var(--ink)]"
          data-testid="appointment-condition-col"
        >
          {wideDetail ? (
            <span className="min-w-0 truncate" title={wideDetail}>
              {wideDetail}
            </span>
          ) : flags.length === 0 ? (
            <span className="text-[var(--muted)]">—</span>
          ) : null}
          {flags.length > 0 && (
            <div className="min-w-0">
              <PatientFlagPills flags={flags} max={2} />
            </div>
          )}
        </div>

        {/* Col 4: Contact: the number is not shown, only the two ways to reach the patient */}
        <div className="relative z-[1] hidden tab:block min-w-0 shrink-0 text-xs">
          {a.patientPhone ? (
            <div className="flex flex-col items-start gap-0.5 desktop:flex-row desktop:items-center desktop:gap-1.5">
              <a
                href={telHref(a.patientPhone)}
                aria-label={`Call ${a.patientName}`}
                className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium text-[var(--teal)] hover:border-[var(--teal)]"
                onClick={(e) => e.stopPropagation()}
              >
                Call
              </a>
              <a
                href={buildWhatsAppSendUrl('', a.patientPhone)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`WhatsApp ${a.patientName}`}
                className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium text-[var(--moss)] hover:border-[var(--moss)]"
                onClick={(e) => e.stopPropagation()}
              >
                WhatsApp
              </a>
            </div>
          ) : (
            <span className="text-[var(--muted)]">—</span>
          )}
        </div>

        {/* Col 5: Therapist */}
        {showTherapist && (
          <div className="hidden tab:block min-w-0 max-w-full">
            {therapistNameFor(a) ? (
              <TherapistPill className="max-w-full truncate align-bottom" title={therapistNameFor(a)}>
                {therapistNameFor(a)}
              </TherapistPill>
            ) : (
              <span className="text-xs text-[var(--muted)]">—</span>
            )}
          </div>
        )}

        {/* Col 6: Action */}
        {end && (
          <div
            className={`tab:flex tab:min-w-0 tab:shrink-0 tab:justify-end ${showEndOnMobile ? 'ml-auto flex shrink-0 justify-end tab:ml-0' : 'hidden tab:flex'}`}
          >
            {end}
          </div>
        )}
      </li>
    );
  };
  const statusPill = (a: Appointment) =>
    a.visitId ? (
      <Pill tone="green">Visit logged</Pill>
    ) : (
      <Pill tone={APPOINTMENT_STATUS_TONE[a.status]}>{APPOINTMENT_STATUS_LABEL[a.status]}</Pill>
    );

  const toCollectIds = useMemo(() => new Set((toCollect ?? []).map((r) => r.visitId)), [toCollect]);
  // A due visit already listed under To collect isn't repeated as "Due" in Done.
  const dueCount = logged.filter((a) => dueByVisitId?.get(a.visitId!) && !toCollectIds.has(a.visitId!)).length;
  const doneSummary = [
    logged.length > 0 ? `${logged.length} logged` : null,
    noShows.length > 0 ? `${noShows.length} no-show` : null,
    cancelled.length > 0 ? `${cancelled.length} cancelled` : null,
    dueCount > 0 ? `${dueCount} due` : null,
  ]
    .filter(Boolean)
    .map((part) => ` · ${part}`)
    .join('');

  /** What a finished row's right side is for: payment state on a logged visit (read-only), undo on a no-show. */
  const doneEnd = (a: Appointment): ReactNode => {
    if (a.visitId) {
      if (toCollectIds.has(a.visitId)) {
        return <span className="text-xs font-medium text-[var(--muted)]">In To collect</span>;
      }
      if (dueByVisitId?.has(a.visitId)) {
        return dueByVisitId.get(a.visitId) ? (
          <span className="font-num text-xs font-semibold text-[var(--rust)]">Due</span>
        ) : (
          <span className="text-xs font-medium text-[var(--moss-strong,var(--teal))]">Paid ✓</span>
        );
      }
      return <span className="text-xs font-medium text-[var(--muted)]">Visit logged</span>;
    }
    if (a.status === 'no_show' && !a.visitId && onUndoNoShow) {
      return (
        <span className="flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            className={pillSmDanger}
            aria-label={`Undo no-show for ${a.patientName}`}
            disabled={pendingIds.has(a.id)}
            onClick={() => guarded(a.id, () => onUndoNoShow(a))}
          >
            Undo
          </button>
          <button
            type="button"
            className={`hidden ${pillSmNeutral} sm:inline-flex`}
            onClick={() => onSelect(a)}
          >
            Rebook
          </button>
        </span>
      );
    }
    return statusPill(a);
  };

  const toCollectSection =
    toCollect && toCollect.length > 0 ? (
      <section aria-label="To collect">
        <h3 className={sectionHeading}>
          To collect ({toCollect.length}) <span className="font-normal">· Logged visits still owing</span>
        </h3>
        <ul className={listCls}>
          {toCollect.map((r) => (
            <li key={r.visitId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-[var(--ink)]">{r.patientName}</span>
                <span className="block truncate text-xs text-[var(--muted)]">
                  Patient ID {r.mrno} · {r.therapistName}
                </span>
                {r.paymentNote && (
                  <span className="block break-words text-xs text-[var(--muted)]">Payment note: {r.paymentNote}</span>
                )}
              </span>
              <span className="font-num text-sm font-semibold text-[var(--rust)]">{formatAmount(r.duePaise)}</span>
              {onTakePayment && (
                <button
                  type="button"
                  className={pillSmPrimary}
                  aria-label={`Take payment from ${r.patientName}`}
                  onClick={() => onTakePayment(r)}
                >
                  Take payment
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    ) : null;

  if (appointments.length === 0) {
    // The card header says "none today" and offers the schedule link; with something to collect there is nothing more to say.
    return toCollectSection ? (
      <div className="space-y-4">
        {toCollectSection}
      </div>
    ) : (
      <p className="text-sm text-[var(--muted)]">No appointments today</p>
    );
  }

  return (
    <div className="space-y-4">
      {inProgress.length > 0 && (
        <section aria-label="In progress">
          <h3 className={sectionHeading}>
            In progress <span className="font-normal">· Arrived · add service</span>
          </h3>
          <TabAppointmentTable>
            <AppointmentListHeader showTherapist={showTherapist} />
            <ul className={listCls}>
            {inProgress.map((a) =>
              row(
                a,
                <span className="flex items-center gap-1.5 tab:flex-col tab:items-end tab:gap-1">
                  <span className="flex flex-wrap items-center justify-end gap-1.5">
                    {onUndoArrived && a.source !== 'walk_in' && (
                      // Computers only: on a phone or an iPad a third button made another line. There, tapping the
                      // name opens the appointment, which has "Undo arrived".
                      <span className="hidden desktop:block">
                      <button
                        type="button"
                        className={pillSmNeutral}
                        aria-label={`Undo arrived for ${a.patientName}`}
                        disabled={pendingIds.has(a.id)}
                        onClick={() => guarded(a.id, () => onUndoArrived(a))}
                      >
                        Undo
                      </button>
                      </span>
                    )}
                    <Link
                      to="/visits/new"
                      search={{
                        appointmentId: a.id,
                        prefillName: a.patientName,
                        prefillPhone: a.patientPhone,
                        ...(a.patientId ? { patientId: a.patientId } : {}),
                        from: '/workspace',
                      }}
                      className={pillSmPrimary}
                    >
                      <span className="tab:hidden">Complete</span>
                      <span className="hidden tab:inline">Complete visit</span>
                    </Link>
                  </span>
                  {arrivedNote && a.patientId && (
                    <span className="order-first tab:order-none">
                      <ArrivedNotePill appointment={a} context={arrivedNote} shortOnPhone />
                    </span>
                  )}
                </span>,
                a.source === 'walk_in' ? 'Walk-in' : 'Arrived',
                true,
                true
              )
            )}
            </ul>
          </TabAppointmentTable>
        </section>
      )}

      {toCollectSection}

      {upcoming.length > 0 && (
        <section aria-label="Upcoming">
          {sectionCount > 1 && <h3 className={sectionHeading}>Upcoming</h3>}
          <TabAppointmentTable>
            <AppointmentListHeader showTherapist={showTherapist} />
            <ul className={listCls}>
            {shownUpcoming.map((a) =>
              row(
                a,
                onMarkArrived ? (
                  <button
                    type="button"
                    className={pillSmAccent}
                    aria-label={`Mark ${a.patientName} arrived`}
                    disabled={pendingIds.has(a.id)}
                    onClick={() => guarded(a.id, () => onMarkArrived(a))}
                  >
                    Arrived
                  </button>
                ) : (
                  statusPill(a)
                ),
                a.status === 'rescheduled' ? 'Rescheduled' : undefined,
                Boolean(onMarkArrived)
              )
            )}
            </ul>
          </TabAppointmentTable>
          {upcoming.length > UPCOMING_LIMIT && (
            <button type="button" className="mt-2 min-h-9 text-sm font-medium text-[var(--teal)]" onClick={() => setShowAll((current) => !current)}>
              {showAll ? 'Show fewer' : `Show all ${upcoming.length} upcoming`}
            </button>
          )}
        </section>
      )}

      {pendingCount === 0 && doneCount === 0 && (
        <p className="text-sm text-[var(--muted)]">
          No appointments today ·{' '}
          <Link to="/schedule" className="font-medium text-[var(--teal)] hover:underline">
            Open schedule →
          </Link>
        </p>
      )}

      {doneCount > 0 && (
        <details
          open={doneOpen}
          onToggle={(e) => {
            const open = (e.currentTarget as HTMLDetailsElement).open;
            setDoneOpen(open);
            try {
              localStorage.setItem(DONE_OPEN_KEY, open ? 'open' : 'closed');
            } catch {
              // storage unavailable — the choice just isn't remembered
            }
          }}
        >
          <summary className="min-h-9 cursor-pointer text-sm text-[var(--muted)]">
            Done today ({doneCount})
            {doneSummary && <span className="text-xs">{doneSummary}</span>}
          </summary>
          {logged.length > 0 && (
            <div className="mt-2">
              <h4 className="px-1 text-xs font-medium text-[var(--muted)]">Logged ({logged.length})</h4>
              <TabAppointmentTable>
                <ul className={`${listCls} mt-1 tab:border-t`}>
                  {loggedMore.visible.map((a) => row(a, doneEnd(a), 'Visit logged', Boolean(dueByVisitId)))}
                </ul>
              </TabAppointmentTable>
              <ShowMoreFooter list={loggedMore} noun="logged appointments" />
            </div>
          )}
          {noShows.length > 0 && (
            <div className="mt-3">
              <h4 className="px-1 text-xs font-medium text-[var(--rust)]">No-show ({noShows.length})</h4>
              <TabAppointmentTable>
                <ul className={`${listCls} mt-1 tab:border-t`}>
                  {noShows.map((a) => row(a, doneEnd(a), 'No-show', Boolean(onUndoNoShow)))}
                </ul>
              </TabAppointmentTable>
            </div>
          )}
          {cancelled.length > 0 && (
            <div className="mt-3">
              <h4 className="px-1 text-xs font-medium text-[var(--muted)]">Cancelled ({cancelled.length})</h4>
              <TabAppointmentTable>
                <ul className={`${listCls} mt-1 tab:border-t`}>
                  {cancelled.map((a) =>
                    row(
                      a,
                      onRestoreCancelled && new Date(a.scheduledAt).getTime() > Date.now() ? (
                        <button
                          type="button"
                          aria-label={`Restore ${a.patientName}'s appointment`}
                          className={pillSmAccent}
                          disabled={pendingIds.has(a.id)}
                          onClick={() => guarded(a.id, () => onRestoreCancelled(a))}
                        >
                          Restore
                        </button>
                      ) : null,
                      a.source === 'walk_in' ? 'Removed' : 'Cancelled',
                      Boolean(onRestoreCancelled)
                    )
                  )}
                </ul>
              </TabAppointmentTable>
            </div>
          )}
        </details>
      )}
    </div>
  );
}
