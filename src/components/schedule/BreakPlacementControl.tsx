import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, bookingService } from '@/services';
import { ErrorNote, inputCls } from '@/components/ui';
import { useClinic } from '@/app/clinicContext';
import { departmentHours } from '@/domain/departmentHours';
import { toLocalDateStr } from '@/domain/schedule';
import { appointmentsOutsideHours } from '@/features/schedule/hoursConflicts';
import { formatBreakDuration, hoursAfterShiftAssign } from '@/features/settings/shiftUtils';
import { SPLIT_MIN_GAP_MINUTES } from '@/features/settings/shiftDraft';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm } from '@/lib/notify';
import type { ShiftTemplate, TherapistShiftAssignment, UUID } from '@/domain/types';

function minutesToTimeInput(m: number): string {
  const h = Math.floor(m / 60)
    .toString()
    .padStart(2, '0');
  const min = (m % 60).toString().padStart(2, '0');
  return `${h}:${min}`;
}
/** NaN for an empty/partial value (a cleared <input type="time">). */
function timeInputToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Self-service control letting a therapist (or admin, viewing their own
 * account) move their break within an already-approved shift. Unlike the
 * hours-change flow (ShiftRequestSheet), this writes immediately via
 * bookingService.setBreakPlacement — no approval needed, since moving a
 * fixed-duration break never changes total capacity. It asks first when the
 * new break lands on booked appointments. Renders nothing when
 * the therapist has no approved shift-template assignment whose template
 * has a lunch (a break under 2 hours; a split shift's gap is not one); custom-hours assignments
 * (no shiftTemplateId) have no template-level break to move.
 */
export function BreakPlacementControl({ therapistId, clinicId }: { therapistId: UUID; clinicId: UUID }) {
  const clinic = useClinic();
  const assignments = useLiveQuery(() => repos.therapistShiftAssignments.listByTherapist(therapistId), [therapistId]);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinicId), [clinicId]);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);

  /** Upcoming appointments the moved break would land on (ones already outside their hours are not counted). */
  async function bookedOver(row: TherapistShiftAssignment, template: ShiftTemplate, from: number, to: number): Promise<number> {
    const appointments = await repos.appointments.listByClinic(clinicId);
    const outside = (breakStartMinute: number) =>
      appointmentsOutsideHours({
        appointments,
        therapistId,
        hours: hoursAfterShiftAssign({
          therapistId,
          approved: assignments ?? [],
          templates: templates ?? [],
          template,
          weekdays: row.weekdays ?? [],
          breakStartMinute,
          replacesIds: [row.id],
        }),
        clinicHours: departmentHours(clinic, 'clinic').clinicHours,
        slotMinutes: clinic.slotDurationMinutes || 30,
        todayIso: toLocalDateStr(new Date()),
      });
    const already = new Set(outside(from).map((a) => a.id));
    return outside(to).filter((a) => !already.has(a.id)).length;
  }

  async function save(row: TherapistShiftAssignment, template: ShiftTemplate, current: number, input: HTMLInputElement) {
    const assignmentId = row.id;
    const minutes = timeInputToMinutes(input.value);
    if (!Number.isFinite(minutes)) {
      // Never send a cleared value: it would reach the RPC as null.
      setError({ id: assignmentId, message: 'Enter a break start time.' });
      return;
    }
    setError(null);
    // Leaving the field without moving it saves nothing, so the break keeps following the shift type.
    if (minutes === current) return;
    try {
      const booked = await bookedOver(row, template, current, minutes);
      if (booked > 0) {
        const ok = await askConfirm({
          title: 'Move your break anyway?',
          message: `${booked} upcoming appointment${booked === 1 ? '' : 's'} would fall in the new break. ${booked === 1 ? 'It stays' : 'They stay'} booked.`,
          confirmLabel: 'Move break',
        });
        if (!ok) {
          input.value = minutesToTimeInput(current);
          return;
        }
      }
      await bookingService.setBreakPlacement(assignmentId, minutes);
      setSaved(assignmentId);
      setTimeout(() => setSaved((s) => (s === assignmentId ? null : s)), 2000);
    } catch (err) {
      setError({ id: assignmentId, message: toFriendlyMessage(err) });
    }
  }

  const templateById = new Map((templates ?? []).map((t) => [t.id, t]));
  const movable = (assignments ?? []).filter((a) => {
    if (a.status !== 'approved' || !a.shiftTemplateId) return false;
    const t = templateById.get(a.shiftTemplateId);
    const length = t?.breakDurationMinutes ?? 0;
    // The gap of a split shift is the shift itself: moving it takes a request.
    return length > 0 && length < SPLIT_MIN_GAP_MINUTES;
  });

  if (movable.length === 0) return null;

  return (
    <div className="space-y-2">
      <p className="text-label font-medium text-[var(--muted)]">Lunch starts at</p>
      {movable.map((a) => {
        const t = templateById.get(a.shiftTemplateId!)!;
        const current = a.breakStartMinute ?? t.defaultBreakStartMinute ?? t.startMinute;
        return (
          <div key={a.id} className="space-y-1">
            <div className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 text-[var(--ink)]">
                {t.name} <span className="text-xs text-[var(--muted)]">{formatBreakDuration(t.breakDurationMinutes)}</span>
              </span>
              <input
                type="time"
                className={`${inputCls} max-w-36`}
                aria-label={`Break start, ${t.name}`}
                defaultValue={minutesToTimeInput(current)}
                onBlur={(e) => void save(a, t, current, e.currentTarget)}
              />
              {saved === a.id && <span className="text-xs text-[var(--teal)]">Saved</span>}
            </div>
            <ErrorNote message={error?.id === a.id ? error.message : null} />
          </div>
        );
      })}
    </div>
  );
}
