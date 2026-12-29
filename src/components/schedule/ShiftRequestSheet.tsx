import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { repos, bookingService } from '@/services';
import { SheetDialog, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { toFriendlyMessage } from '@/lib/errors';
import { WEEKDAY_META, WEEKDAY_ORDER, formatRange12h } from '@/features/settings/shiftUtils';
import { WeekEditor, type Picked } from '@/features/settings/WeekEditor';
import { shiftLook } from '@/features/settings/WeekStrip';
import { bookingsLeftOutside } from '@/features/settings/weekImpact';
import { changeLines, daySpans, lunchesOf, planRequest, valueName, weekHours, weekOfTherapist, weekToHours, type Week, type WeekContext } from '@/features/settings/shiftWeek';
import { useMySchedule, formatScheduleDate } from '@/features/me/useMySchedule';
import type { UUID, WorkingHours } from '@/domain/types';
import { BreakPlacementControl } from './BreakPlacementControl';

/**
 * "My hours" for a therapist: their week as it is now, a request that is waiting or was declined, and lunch (moved at once,
 * no approval). "Ask for a change" opens the same pick-then-tap week the clinic uses, on their current week, with a reason;
 * it sends a request for an admin to answer in Approvals. Hours stay as they are until then.
 */
export function ShiftRequestSheet({
  open,
  therapistId,
  currentWorkingHours,
  onClose,
}: {
  open: boolean;
  therapistId: UUID;
  /** The hours in effect now. */
  currentWorkingHours: WorkingHours | null;
  onClose: () => void;
}) {
  const clinic = useClinic();
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const assignments = useLiveQuery(() => repos.therapistShiftAssignments.listByTherapist(therapistId), [therapistId]);
  const appointments = useLiveQuery(() => repos.appointments.listByClinic(clinic.id), [clinic.id]);
  const schedule = useMySchedule(therapistId, clinic.id, currentWorkingHours);
  const [asking, setAsking] = useState(false);
  const [picked, setPicked] = useState<Picked>({});
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAsking(false);
    setPicked({});
    setReason('');
    setSent(false);
    setBusy(false);
    setError(null);
  }, [open]);

  const ctx = useMemo<WeekContext>(() => ({ templates: templates ?? [], clinic }), [templates, clinic]);
  const look = useMemo(() => shiftLook(templates ?? []), [templates]);

  if (!open) return null;
  if (!templates || !assignments) {
    return (
      <SheetDialog open title="My hours" onClose={onClose} footer={null}>
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      </SheetDialog>
    );
  }

  const approved = assignments.filter((a) => a.status === 'approved');
  const now = weekOfTherapist({ id: therapistId, workingHours: currentWorkingHours }, approved, ctx);
  const held = lunchesOf(therapistId, approved);
  const after = { ...now, ...picked } as Week;
  const plan = planRequest({ therapistId, before: now, after, lunches: held, approved, ctx });
  const lines = changeLines({ week: now, lunches: held }, { week: after, lunches: held }, ctx);
  const booked = asking
    ? bookingsLeftOutside({ therapistId, before: weekToHours(now, ctx, held), after: weekToHours(after, ctx, held), appointments: appointments ?? [], clinic }).length
    : 0;

  async function send() {
    if (plan.kind === 'none') return;
    setBusy(true);
    setError(null);
    try {
      const note = reason.trim() || null;
      if (plan.kind === 'shift') {
        await bookingService.requestShiftAssignment({ therapistId, shiftTemplateId: plan.shiftTemplateId, weekdays: plan.weekdays, breakStartMinute: plan.breakStartMinute, note });
      } else {
        await bookingService.requestCustomHours(therapistId, plan.hours, note);
      }
      await bookingService.readBack();
      setSent(true);
      setAsking(false);
      setPicked({});
      setReason('');
    } catch (err) {
      setError(toFriendlyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (asking) {
    return (
      <SheetDialog
        open
        title="Ask for a change"
        headerAction={<span className="shrink-0 text-label text-[var(--muted)]">{weekHours(after, ctx)}h a week</span>}
        onClose={onClose}
        busy={busy}
        error={error}
        footer={
          <>
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => setAsking(false)}>
              Back
            </button>
            <button type="button" className={btnPrimary} disabled={busy || plan.kind === 'none'} onClick={() => void send()}>
              {busy ? 'Sending…' : 'Send request'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <WeekEditor base={now} picked={picked} onPicked={setPicked} lunches={held} ctx={ctx} look={look} allowBreaks disabled={busy} />
          {lines.length > 0 && (
            <div className="rounded-xl bg-[var(--paper)] p-3" data-testid="request-change">
              <p className="text-label font-semibold text-[var(--ink)]">What you are asking for</p>
              <ul className="mt-1 space-y-0.5 text-sm text-[var(--ink)]">
                {lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          )}
          {plan.kind === 'hours' && plan.mixed && (
            <p className="rounded-lg bg-[var(--paper)] px-3 py-2 text-xs text-[var(--muted)]" data-testid="turns-custom">
              This goes as one week of times, just as shown.
            </p>
          )}
          {booked > 0 && (
            <p role="status" className="rounded-lg bg-[var(--amber-light)] px-3 py-2 text-sm font-medium text-[var(--amber-strong)]" data-testid="outside-note">
              You have {booked} upcoming {booked === 1 ? 'appointment' : 'appointments'} in the time you want off.
            </p>
          )}
          <label className="block text-label font-medium text-[var(--muted)]">
            Reason (optional)
            <input className={`mt-1 ${inputCls}`} value={reason} maxLength={300} disabled={busy} onChange={(e) => setReason(e.target.value)} />
          </label>
        </div>
      </SheetDialog>
    );
  }

  return (
    <SheetDialog
      open
      title="My hours"
      headerAction={<span className="shrink-0 text-label text-[var(--muted)]">{weekHours(now, ctx)}h a week</span>}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className={btnPrimary}
            onClick={() => {
              setSent(false);
              setAsking(true);
            }}
          >
            Ask for a change
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {sent && (
          <p role="status" className="rounded-lg bg-[var(--teal-light)] px-3 py-2 text-sm text-[var(--ink)]">
            Sent for approval. Your hours stay the same until then.
          </p>
        )}
        {schedule?.pending && !sent && (
          <div className="rounded-lg bg-[var(--teal-light)] px-3 py-2 text-sm text-[var(--ink)]">
            <p className="font-medium">Request pending: {schedule.pending.title}</p>
            <p className="text-xs text-[var(--muted)]">Sent on {formatScheduleDate(schedule.pending.sentAt)}. Your hours stay the same until it is approved. A new request replaces it.</p>
          </div>
        )}
        {schedule?.declined && !sent && (
          <div className="rounded-lg bg-[var(--rust-light)] px-3 py-2 text-sm text-[var(--ink)]">
            <p className="font-medium">Declined: {schedule.declined.title}</p>
            <p className="text-xs text-[var(--muted)]">
              Declined on {formatScheduleDate(schedule.declined.decidedAt)}
              {schedule.declined.decisionNote ? `: “${schedule.declined.decisionNote}”` : ''}
            </p>
          </div>
        )}
        <div data-testid="current-schedule-block">
          <ul className="divide-y divide-[var(--border)]">
            {WEEKDAY_ORDER.map((d) => {
              const spans = daySpans(now[d], d, ctx, held);
              const name = valueName(now[d], d, ctx);
              return (
                <li key={d} className="flex min-h-11 items-center justify-between gap-3 py-1.5 text-sm">
                  <span className="shrink-0 font-medium text-[var(--ink)]">{WEEKDAY_META[d].full}</span>
                  <span className={`text-right ${spans.length > 0 ? 'text-[var(--ink)]' : 'text-[var(--muted)]'}`}>
                    {name}
                    {spans.length > 0 && <span className="block text-xs text-[var(--muted)]">{spans.map(([a, b]) => formatRange12h(a, b)).join(', ')}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {schedule?.lastChange && <p className="mt-1 text-xs text-[var(--muted)]">{schedule.lastChange.text}</p>}
        </div>
        <BreakPlacementControl therapistId={therapistId} clinicId={clinic.id} />
      </div>
    </SheetDialog>
  );
}
