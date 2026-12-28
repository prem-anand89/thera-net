import { useRef, useState } from 'react';
import { bookingService } from '@/services';
import { ErrorNote, inputCls, pillDanger, pillNeutral, pillPrimary } from '@/components/ui';
import { therapistColor } from '@/components/schedule/scheduleColors';
import { ApprovalGroup, ApprovalRow } from '@/features/team/approvals/ApprovalRow';
import { toFriendlyMessage } from '@/lib/errors';
import {
  formatRange12h,
  formatWeekdays,
  minutesToTimeInput,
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

/** Shift requests waiting, as rows in Approvals: approve, or decline with an optional reason. */
export function PendingShiftRequestsStrip({
  requests,
  therapists,
  templates,
}: {
  requests: TherapistShiftAssignment[];
  therapists: Therapist[];
  templates: ShiftTemplate[];
}) {
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const decidingRef = useRef(false);
  const [declineOpenId, setDeclineOpenId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (requests.length === 0) return null;

  const therapistById = new Map(therapists.map((t) => [t.id, t]));
  const templateById = new Map(templates.map((t) => [t.id, t]));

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
            return (
              <ApprovalRow
                key={req.id}
                person={{ name, color: therapist ? therapistColor(therapist.id, therapist.color) : undefined, photoPath: therapist?.photoPath, therapistId: therapist?.id }}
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
                      <button type="button" className={pillPrimary} disabled={isDeciding} onClick={() => void handleApprove(req.id)}>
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
