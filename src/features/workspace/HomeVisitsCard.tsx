import { useMemo, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { Appointment, Patient } from '@/domain/types';
import { appointmentMinutes, lengthLabel, minutesLabel, minutesOfDay } from '@/domain/schedule';
import { appointmentFill } from '@/components/schedule/scheduleColors';
import { SectionCard, Pill, TherapistPill, pillSmAccent, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { CopyAddressButton } from '@/components/CopyAddressButton';
import { buildWhatsAppSendUrl, telHref } from '@/lib/pdfShare';

export interface HomeVisitsCardProps {
  appointments: Appointment[];
  patientsById?: ReadonlyMap<string, Patient>;
  therapistRoster?: ReadonlyMap<string, { name: string; color: string }>;
  showTherapist?: boolean;
  slotMinutes?: number;
  onSelect?: (appointment: Appointment) => void;
  onMarkArrived?: (appointment: Appointment) => void | Promise<unknown>;
  onUndoArrived?: (appointment: Appointment) => void | Promise<unknown>;
}

const DEFAULT_STRIPE_COLOR = 'var(--teal)';
const listCls = 'divide-y divide-[var(--border)] border-y tab:border-t-0 border-[var(--border)]';

/** Same column rhythm as `TodayAppointments`: tighter on portrait tablet (`tab:`), roomier at `desktop:`.
 *  Condition and Address share one stacked column so nothing collapses to 0px on tablet. */
function homeGridCols(showTherapist: boolean) {
  return showTherapist
    ? 'tab:grid tab:grid-cols-[4.25rem_minmax(5.75rem,7.5rem)_minmax(8rem,1fr)_6.5rem_minmax(0,8.5rem)_6.75rem] tab:items-center tab:gap-x-2 tab:gap-y-1 desktop:grid-cols-[4.5rem_9.5rem_minmax(0,1fr)_9.5rem_10rem_10rem] desktop:gap-x-2.5 desktop:gap-y-0'
    : 'tab:grid tab:grid-cols-[4.25rem_minmax(6.25rem,8.5rem)_minmax(8rem,1fr)_6.5rem_6.75rem] tab:items-center tab:gap-x-2 desktop:grid-cols-[4.5rem_10.5rem_minmax(0,1fr)_8rem_10rem] desktop:gap-x-2.5';
}

function HomeVisitTable({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 sm:-mx-5 tab:overflow-x-auto tab:overflow-y-visible">
      <div className="min-w-full tab:min-w-[41rem] desktop:min-w-0">{children}</div>
    </div>
  );
}

function HomeVisitHeader({ showTherapist }: { showTherapist: boolean }) {
  return (
    <div
      className={`hidden ${homeGridCols(showTherapist)} border-y border-[var(--border)] bg-[var(--paper)] px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]`}
    >
      <div>Time</div>
      <div>Patient</div>
      <div>Condition / Address</div>
      <div>Contact</div>
      {showTherapist && <div>Therapist</div>}
      <div className="text-right">Action</div>
    </div>
  );
}

/**
 * Workspace → Home visits today: matches `TodayAppointments` row anatomy (therapist color stripe,
 * status tint from `appointmentFill`, stacked Condition / Address column, compact mobile rows,
 * and a collapsible Done group for completed visits).
 */
export function HomeVisitsCard({
  appointments,
  patientsById,
  therapistRoster,
  showTherapist,
  slotMinutes = 45,
  onSelect,
  onMarkArrived,
  onUndoArrived,
}: HomeVisitsCardProps) {
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [doneOpen, setDoneOpen] = useState(false);

  const sorted = useMemo(
    () => [...appointments].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    [appointments]
  );

  const active = useMemo(
    () => sorted.filter((a) => !a.visitId && a.status !== 'cancelled' && a.status !== 'no_show'),
    [sorted]
  );
  const done = useMemo(
    () => sorted.filter((a) => Boolean(a.visitId) || a.status === 'cancelled' || a.status === 'no_show'),
    [sorted]
  );

  const leftCount = useMemo(
    () =>
      sorted.filter(
        (a) =>
          a.status === 'confirmed' ||
          a.status === 'rescheduled' ||
          (a.status === 'arrived' && !a.visitId)
      ).length,
    [sorted]
  );

  const badge =
    leftCount > 0 ? (
      <Pill tone="teal">{leftCount} left</Pill>
    ) : sorted.length > 0 ? (
      <Pill tone="slate">All done</Pill>
    ) : (
      <Pill tone="slate">None today</Pill>
    );

  async function handleArrived(a: Appointment) {
    if (!onMarkArrived || busyIds.has(a.id)) return;
    setBusyIds((prev) => new Set(prev).add(a.id));
    try {
      await onMarkArrived(a);
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(a.id);
        return next;
      });
    }
  }

  async function handleUndo(a: Appointment) {
    if (!onUndoArrived || busyIds.has(a.id)) return;
    setBusyIds((prev) => new Set(prev).add(a.id));
    try {
      await onUndoArrived(a);
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(a.id);
        return next;
      });
    }
  }

  function renderRow(a: Appointment) {
    const patient = a.patientId ? patientsById?.get(a.patientId) : undefined;
    const address = patient?.address?.trim() || null;
    const phone = a.patientPhone?.trim() || patient?.phone?.trim() || null;
    const isArrived = a.status === 'arrived' && !a.visitId;
    const isUpcoming = a.status === 'confirmed' || a.status === 'rescheduled';
    const isCompleted = Boolean(a.visitId);
    const isCancelled = a.status === 'cancelled';
    const isNoShow = a.status === 'no_show';
    const timeStr = minutesLabel(minutesOfDay(a.scheduledAt));
    const length = lengthLabel(appointmentMinutes(a, slotMinutes));
    const therapist = a.therapistId ? therapistRoster?.get(a.therapistId) : undefined;
    const therapistName = therapist?.name ?? null;
    const fill = appointmentFill(a, therapist?.color || DEFAULT_STRIPE_COLOR);
    const busy = busyIds.has(a.id);

    const statusPill = isCompleted ? (
      <Pill tone="slate">Completed</Pill>
    ) : isCancelled ? (
      <Pill tone="slate">Cancelled</Pill>
    ) : isNoShow ? (
      <Pill tone="rust">No-show</Pill>
    ) : a.status === 'rescheduled' ? (
      <Pill tone="amber">Rescheduled</Pill>
    ) : isArrived ? (
      <Pill tone="teal">Arrived</Pill>
    ) : null;

    const actionButtons = (
      <>
        {isUpcoming && onMarkArrived && (
          <button
            type="button"
            className={pillSmAccent}
            aria-label={`Mark ${a.patientName} arrived`}
            disabled={busy}
            onClick={(e) => {
              e.stopPropagation();
              void handleArrived(a);
            }}
          >
            Arrived
          </button>
        )}

        {isArrived && (
          <>
            {onUndoArrived && (
              <button
                type="button"
                className={pillSmNeutral}
                aria-label={`Undo arrived for ${a.patientName}`}
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleUndo(a);
                }}
              >
                Undo
              </button>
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
              onClick={(e) => e.stopPropagation()}
            >
              Log visit
            </Link>
          </>
        )}
      </>
    );

    const contactLinks = phone ? (
      <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
        <a
          href={telHref(phone)}
          className="font-medium text-[var(--teal)] hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          Call
        </a>
        <span aria-hidden="true">·</span>
        <a
          href={buildWhatsAppSendUrl('', phone)}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[var(--moss)] hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          WhatsApp
        </a>
      </div>
    ) : null;

    return (
      <li
        key={a.id}
        style={{ background: fill.background, borderLeftColor: therapist?.color || DEFAULT_STRIPE_COLOR }}
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 border-l-4 px-3 py-2.5 transition-colors hover:bg-[var(--teal-light)] tab:min-w-0 tab:px-4 ${homeGridCols(Boolean(showTherapist))}`}
      >
        {/* Col 1: Time (tablet & desktop) */}
        <div className="hidden text-xs text-[var(--ink)] tab:block">
          <div className="whitespace-nowrap font-num text-sm font-semibold tabular-nums">{timeStr}</div>
          <div className="font-num text-[11px] font-normal tabular-nums text-[var(--muted)]">{length}</div>
        </div>

        {/* Col 2: Patient */}
        <div
          className={`min-w-0 w-full tab:w-auto ${onSelect ? 'cursor-pointer' : ''}`}
          onClick={() => onSelect?.(a)}
          {...(onSelect
            ? {
                role: 'button' as const,
                tabIndex: 0,
                onKeyDown: (e: React.KeyboardEvent) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(a);
                  }
                },
              }
            : {})}
        >
          {/* Top line: time + name (status pill pinned right on mobile) */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 whitespace-nowrap font-num text-[13px] font-semibold tabular-nums text-[var(--ink)] tab:hidden">
                {timeStr}
              </span>
              <h4
                className={`truncate font-display text-sm font-medium ${
                  isCompleted
                    ? 'text-[var(--muted)]'
                    : isNoShow
                      ? 'text-[var(--rust)]'
                      : isCancelled
                        ? 'text-[var(--muted)] line-through'
                        : 'text-[var(--ink)]'
                }`}
              >
                {a.patientName}
              </h4>
            </div>
            {statusPill && <span className="shrink-0 tab:hidden">{statusPill}</span>}
          </div>

          {/* Patient ID + therapist/condition meta */}
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--muted)]">
            {patient?.mrno && <span className="truncate font-num">{patient.mrno}</span>}
            {showTherapist && therapistName && (
              <span className="tab:hidden">
                {patient?.mrno ? '· ' : ''}
                {therapistName}
              </span>
            )}
            {patient?.primaryCondition && (
              <span className="truncate tab:hidden">
                {patient?.mrno || (showTherapist && therapistName) ? '· ' : ''}
                {patient.primaryCondition}
              </span>
            )}
            {statusPill && <span className="hidden tab:inline-flex">{statusPill}</span>}
          </div>
        </div>

        {/* Col 3: Condition / Address (stacked — single column avoids tablet collapse) */}
        <div className={`min-w-0 text-xs text-[var(--muted)] ${address ? 'w-full tab:w-auto' : 'hidden tab:block'}`}>
          {patient?.primaryCondition && (
            <div className="hidden truncate text-sm font-medium text-[var(--ink)] tab:block">
              {patient.primaryCondition}
            </div>
          )}
          {address ? (
            <div className="flex items-center gap-1.5 text-[var(--ink)]">
              <span className="truncate text-xs" title={address}>
                {address}
              </span>
              <CopyAddressButton address={address} />
            </div>
          ) : (
            !patient?.primaryCondition && <span className="hidden tab:inline">—</span>
          )}
        </div>

        {/* Col 4: Contact (phone + Call/WhatsApp once for all breakpoints) */}
        <div className="min-w-0 flex-1 text-xs text-[var(--muted)] tab:flex-none">
          {phone ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tab:block">
              <div className="truncate font-num text-xs font-medium text-[var(--ink)]">{phone}</div>
              <div className="tab:mt-0.5">{contactLinks}</div>
            </div>
          ) : (
            <span className="hidden tab:inline">—</span>
          )}
        </div>

        {/* Col 5: Therapist (tablet & desktop) */}
        {showTherapist && (
          <div className="hidden min-w-0 truncate tab:block">
            {therapistName ? (
              <TherapistPill>{therapistName}</TherapistPill>
            ) : (
              <span className="text-xs text-[var(--muted)]">—</span>
            )}
          </div>
        )}

        {/* Col 6: Action (single instance, right-aligned on both mobile and tablet/desktop) */}
        <div
          className={`shrink-0 items-center justify-end gap-1.5 ${
            (isUpcoming && onMarkArrived) || isArrived ? 'flex ml-auto tab:ml-0' : 'hidden tab:flex'
          }`}
        >
          {actionButtons}
        </div>
      </li>
    );
  }

  return (
    <SectionCard title="Home visits today" badge={badge}>
      {sorted.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">No home visits scheduled today</p>
      ) : (
        <div className="space-y-3">
          {active.length > 0 && (
            <HomeVisitTable>
              <HomeVisitHeader showTherapist={Boolean(showTherapist)} />
              <ul className={listCls}>{active.map(renderRow)}</ul>
            </HomeVisitTable>
          )}

          {done.length > 0 && (
            <div>
              <button
                type="button"
                aria-expanded={doneOpen}
                onClick={() => setDoneOpen((v) => !v)}
                className="text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
              >
                {doneOpen ? 'Hide done' : `Done (${done.length})`}
              </button>
              {doneOpen && (
                <div className="mt-2">
                  <HomeVisitTable>
                    <HomeVisitHeader showTherapist={Boolean(showTherapist)} />
                    <ul className={listCls}>{done.map(renderRow)}</ul>
                  </HomeVisitTable>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
