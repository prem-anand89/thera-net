import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { bookingService, repos } from '@/services';
import { departmentHours } from '@/domain/departmentHours';
import { toLocalDateStr } from '@/domain/schedule';
import { appointmentsOutsideHours } from '@/features/schedule/hoursConflicts';
import { ErrorNote, inputCls, pillDanger, pillNeutral, pillPrimary } from '@/components/ui';
import { therapistColor } from '@/components/schedule/scheduleColors';
import { ApprovalGroup, ApprovalRow } from '@/features/team/approvals/ApprovalRow';
import { toFriendlyMessage } from '@/lib/errors';
import {
  formatDayRanges,
  formatRange12h,
  formatWeekdays,
  hoursAfterRequest,
  keptShiftDays,
  keptShiftText,
  minutesToTimeInput,
  workingWeekdays,
} from './shiftUtils';
import type {
  ShiftTemplate,
  Therapist,
  TherapistShiftAssignment,
  WorkingHours,
} from '@/domain/types';

function summarizePending(
  assignment: TherapistShiftAssignment,
  templateById: Map<string, ShiftTemplate>
): string {
  if (assignment.shiftTemplateId) {
    const t = templateById.get(assignment.shiftTemplateId);
    const days = assignment.weekdays ? formatWeekdays(assignment.weekdays) : '';
    const hours = t ? ` (${formatRange12h(t.startMinute, t.endMinute)})` : '';
    return `${t?.name ?? 'Shift'}${hours} · ${days}`;
  }
  if (assignment.customHours === null) {
    return 'Reset to clinic default hours';
  }
  const parts: string[] = [];
  const wh = assignment.customHours as WorkingHours;
  for (let day = 0; day < 7; day++) {
    const intervals = wh[String(day) as keyof WorkingHours];
    if (!intervals) continue;
    const ranges =
      intervals.length === 0
        ? 'off'
        : intervals
            .map(([s, e]) => `${minutesToTimeInput(s)}–${minutesToTimeInput(e)}`)
            .join(' & ');
    parts.push(`${formatWeekdays([day])}: ${ranges}`);
  }
  return `Own hours — ${parts.join(', ')}`;
}

/**
 * Shift requests waiting, as rows in Approvals: approve, or decline with an optional reason. Each says which days it adds
 * and takes off, any days that stay on another shift, and (in amber) how many booked appointments would fall outside.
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

  if (requests.length === 0) return null;

  const therapistById = new Map(therapists.map((t) => [t.id, t]));
  const templateById = new Map(templates.map((t) => [t.id, t]));

  const approved = (assignments ?? []).filter((a) => a.status === 'approved');
  // Until the bookings are read, approving would skip the warning.
  const ready = appointments !== undefined && assignments !== undefined;

  /** What approving this one does: days on and off, days left on another shift, and bookings outside the new hours. */
  function effectOf(req: TherapistShiftAssignment): { change: string; stays: string; outside: number } {
    const none = { change: '', stays: '', outside: 0 };
    const therapist = therapistById.get(req.therapistId);
    const after = hoursAfterRequest({ request: req, approved, templates });
    if (!ready || !therapist || !after.known) return none;
    const before = workingWeekdays(therapist.workingHours, clinic);
    const then = workingWeekdays(after.hours, clinic);
    const adds = then.filter((d) => !before.includes(d));
    const drops = before.filter((d) => !then.includes(d));
    const kept = req.shiftTemplateId
      ? keptShiftDays({ therapistId: req.therapistId, approved, templates, templateId: req.shiftTemplateId, weekdays: req.weekdays ?? [] })
      : [];
    return {
      change: [adds.length ? `Adds ${formatDayRanges(adds)}` : '', drops.length ? `Takes ${formatDayRanges(drops)} off` : ''].filter(Boolean).join(' · '),
      stays: kept.length ? `Stays on ${keptShiftText(kept)}` : '',
      outside: appointmentsOutsideHours({
        appointments: appointments ?? [],
        therapistId: req.therapistId,
        hours: after.hours,
        clinicHours: departmentHours(clinic, 'clinic').clinicHours,
        slotMinutes: clinic.slotDurationMinutes || 30,
        todayIso: toLocalDateStr(new Date()),
      }).length,
    };
  }

  async function handleApprove(requestId: string) {
    if (decidingRef.current) return;
    decidingRef.current = true;
    setDecidingId(requestId);
    setError(null);
    try {
      await bookingService.approveShiftAssignment(requestId);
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
                warning={
                  effect.outside > 0
                    ? `${effect.outside} upcoming appointment${effect.outside === 1 ? '' : 's'} would fall outside these hours. ${effect.outside === 1 ? 'It stays' : 'They stay'} booked; you can move ${effect.outside === 1 ? 'it' : 'them'} on the Schedule.`
                    : undefined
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
                      <button type="button" className={pillPrimary} disabled={isDeciding || !ready} onClick={() => void handleApprove(req.id)}>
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
                <p>{summarizePending(req, templateById)}</p>
                {effect.change && <p className="font-medium text-[var(--ink)]">{effect.change}</p>}
                {effect.stays && <p>{effect.stays}</p>}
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
