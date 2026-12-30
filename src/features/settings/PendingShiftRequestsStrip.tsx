import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useSession } from '@/app/useSession';
import { bookingService, repos } from '@/services';
import { clinicToday } from '@/domain/clinicRegion';
import { toLocalDateStr } from '@/domain/schedule';
import { ErrorNote, inputCls, pillDanger, pillNeutral, pillPrimary } from '@/components/ui';
import { therapistColor } from '@/components/schedule/scheduleColors';
import { ApprovalGroup, ApprovalRow } from '@/features/team/approvals/ApprovalRow';
import { toFriendlyMessage } from '@/lib/errors';
import { formatScheduleDate } from '@/features/me/useMySchedule';
import { notify } from '@/lib/notify';
import { HoursStartField, hoursStartOk, saveHoursStart, useAsksHoursStart } from './HoursStartField';
import { formatDayRanges, WEEKDAY_ORDER } from './shiftUtils';
import { changeLines, daySpans, isClosed, lunchesOf, weekOfRequest, weekOfTherapist, weekToHours, type WeekContext } from './shiftWeek';
import { ShiftKey, WeekHeader, WeekStrip, shiftLook } from './WeekStrip';
import { bookingsLeftOutside, bookingsText } from './weekImpact';
import type { Appointment, ShiftTemplate, Therapist, TherapistShiftAssignment } from '@/domain/types';

/**
 * Shift requests waiting, as rows in Approvals: the week now, the week asked for and the change in words, then approve, or
 * decline with an optional reason. In amber: booked patients left outside the new hours, and days no other therapist works.
 */
export function PendingShiftRequestsStrip({
  requests,
  therapists,
  templates,
}: {
  requests: TherapistShiftAssignment[];
  therapists: Therapist[];
  templates: ShiftTemplate[];
}) {
  const clinic = useClinic();
  const appointments = useLiveQuery(() => repos.appointments.listByClinic(clinic.id), [clinic.id]);
  const assignments = useLiveQuery(() => repos.therapistShiftAssignments.listByClinic(clinic.id), [clinic.id]);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const decidingRef = useRef(false);
  const [declineOpenId, setDeclineOpenId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { isAdmin } = usePermissions();
  const { session } = useSession();
  const asksStart = useAsksHoursStart();
  const today = clinicToday(clinic);
  /** From which day approved hours count, by request; today unless changed. */
  const [starts, setStarts] = useState<Record<string, string>>({});

  if (requests.length === 0) return null;

  const therapistById = new Map(therapists.map((t) => [t.id, t]));

  const approved = (assignments ?? []).filter((a) => a.status === 'approved');
  // Until the bookings are read, approving would skip the warning.
  const ready = appointments !== undefined && assignments !== undefined;

  const ctx: WeekContext = { templates, clinic };
  const look = shiftLook(templates);
  const weeks = new Map(therapists.map((t) => [t.id, weekOfTherapist(t, approved, ctx)]));

  /** What approving this one does. Null until everything is read, or when it cannot be worked out (a deleted shift type). */
  function effectOf(req: TherapistShiftAssignment) {
    const therapist = therapistById.get(req.therapistId);
    const now = weeks.get(req.therapistId);
    if (!ready || !therapist || !now) return null;
    const asked = weekOfRequest(req, now, approved, ctx);
    if (!asked) return null;
    const lunches = lunchesOf(therapist.id, approved);
    const works = (week: typeof now, d: number) => daySpans(week[d], d, ctx).length > 0;
    const alone = WEEKDAY_ORDER.filter(
      (d) => !isClosed(d, clinic) && works(now, d) && !works(asked.week, d) && !therapists.some((t) => t.id !== therapist.id && t.active !== false && works(weeks.get(t.id)!, d))
    );
    const outside: Appointment[] = bookingsLeftOutside({
      therapistId: therapist.id,
      before: weekToHours(now, ctx, lunches),
      after: weekToHours(asked.week, ctx, asked.lunches),
      appointments: appointments ?? [],
      clinic,
    });
    return { now, lunches, asked, alone, outside, lines: changeLines({ week: now, lunches }, asked, ctx) };
  }

  async function handleApprove(requestId: string, therapistId: string) {
    if (decidingRef.current) return;
    decidingRef.current = true;
    setDecidingId(requestId);
    setError(null);
    try {
      await bookingService.approveShiftAssignment(requestId);
      // The request leaves the list once approved, so what went wrong with the date is said on its own.
      const said = await saveHoursStart(clinic, [{ kind: 'therapist', id: therapistId }], starts[requestId] ?? today, 'open their week under Shifts to change the day');
      if (said) notify.error(said);
      await bookingService.readBack();
    } catch (err) {
      setError(toFriendlyMessage(err));
    } finally {
      decidingRef.current = false;
      setDecidingId(null);
    }
  }

  async function handleDecline(requestId: string) {
    if (decidingRef.current) return;
    decidingRef.current = true;
    setDecidingId(requestId);
    setError(null);
    try {
      await bookingService.declineShiftAssignment(
        requestId,
        declineReason.trim() || null
      );
      await bookingService.readBack();
      setDeclineOpenId(null);
      setDeclineReason('');
    } catch (err) {
      setError(toFriendlyMessage(err));
    } finally {
      decidingRef.current = false;
      setDecidingId(null);
    }
  }

  return (
    <div data-testid="pending-requests-strip">
      <ApprovalGroup title="Shift requests">
        <ul>
          {requests.map((req) => {
            const therapist = therapistById.get(req.therapistId);
            const name = therapist?.name ?? 'Therapist';
            const isDeciding = decidingId === req.id;
            const effect = effectOf(req);
            return (
              <ApprovalRow
                key={req.id}
                person={{ name, color: therapist ? therapistColor(therapist.id, therapist.color) : undefined, photoPath: therapist?.photoPath, therapistId: therapist?.id }}
                when={req.createdAt ? formatScheduleDate(req.createdAt) : undefined}
                warning={
                  effect && (effect.outside.length > 0 || effect.alone.length > 0) ? (
                    <>
                      {effect.outside.length > 0 && (
                        <p>
                          {bookingsText(effect.outside.length)}{' '}
                          <Link
                            to="/schedule"
                            search={{ tab: 'bookings', date: toLocalDateStr(new Date(effect.outside[0].scheduledAt)), therapist: req.therapistId }}
                            className="font-medium underline"
                          >
                            See the first
                          </Link>
                        </p>
                      )}
                      {effect.alone.length > 0 && <p>No other therapist works {formatDayRanges(effect.alone)}.</p>}
                    </>
                  ) : undefined
                }
                actions={
                  declineOpenId === req.id ? (
                    <div className="w-full space-y-2">
                      <input
                        className={inputCls}
                        placeholder="Decline reason (optional)"
                        aria-label={`Decline reason for ${name}`}
                        value={declineReason}
                        onChange={(e) => setDeclineReason(e.target.value)}
                        disabled={isDeciding}
                      />
                      <div className="flex gap-2">
                        <button type="button" className={pillDanger} disabled={isDeciding} onClick={() => void handleDecline(req.id)}>
                          Decline shift
                        </button>
                        <button
                          type="button"
                          className={pillNeutral}
                          onClick={() => {
                            setDeclineOpenId(null);
                            setDeclineReason('');
                          }}
                          disabled={isDeciding}
                        >
                          Back
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button type="button" className={pillPrimary} disabled={isDeciding || !ready || (starts[req.id] !== undefined && !hoursStartOk(starts[req.id], today))} onClick={() => void handleApprove(req.id, req.therapistId)}>
                        Approve
                      </button>
                      <button
                        type="button"
                        className={pillNeutral}
                        disabled={isDeciding}
                        onClick={() => {
                          setDeclineOpenId(req.id);
                          setDeclineReason('');
                        }}
                      >
                        Decline
                      </button>
                    </>
                  )
                }
              >
                {effect ? (
                  <div className="space-y-1.5 py-1">
                    <WeekHeader />
                    <p>Now</p>
                    <WeekStrip week={effect.now} lunches={effect.lunches} ctx={ctx} look={look} label={`${name}'s week now`} />
                    <p>Asked for</p>
                    <WeekStrip week={effect.asked.week} lunches={effect.asked.lunches} ctx={ctx} look={look} label={`The week ${name} asked for`} />
                    <ShiftKey weeks={[effect.now, effect.asked.week]} ctx={ctx} look={look} />
                    {effect.lines.map((l) => (
                      <p key={l} className="font-medium text-[var(--ink)]">
                        {l}
                      </p>
                    ))}
                    {effect.lines.length === 0 && <p className="font-medium text-[var(--ink)]">The same hours as now.</p>}
                    {effect.asked.timesOnly && <p>These days are saved as times, so later changes to a shift type won&apos;t reach them.</p>}
                  </div>
                ) : (
                  ready && <p>This asks for a shift type that no longer exists.</p>
                )}
                {asksStart && effect && effect.lines.length > 0 && (isAdmin || !therapist?.userId || therapist.userId !== session?.user?.id) && (
                  <HoursStartField value={starts[req.id] ?? today} onChange={(date) => setStarts((cur) => ({ ...cur, [req.id]: date }))} disabled={isDeciding} />
                )}
                {req.note && <p>&ldquo;{req.note}&rdquo;</p>}
              </ApprovalRow>
            );
          })}
        </ul>
      </ApprovalGroup>
      <ErrorNote message={error} />
    </div>
  );
}
