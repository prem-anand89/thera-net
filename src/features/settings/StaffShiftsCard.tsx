import { useMemo, useState } from 'react';
import { ErrorNote, SectionCard, pillAccent } from '@/components/ui';
import type { Clinic, ShiftTemplate } from '@/domain/types';
import { ShiftSheet } from './ShiftSheet';
import { ShiftKey, WeekHeader, WeekStrip, shiftLook } from './WeekStrip';
import { weekHours, weekOfStaff } from './shiftWeek';
import { useSupportStaff } from './useSupportStaff';

/** A support-staff member's usual week on their own page, changed in the same sheet as everyone's. */
export function StaffShiftsCard({ templates, clinic, staffId }: { templates: ShiftTemplate[]; clinic: Clinic; staffId: string }) {
  const { staff, error } = useSupportStaff(clinic.id, true);
  const [open, setOpen] = useState(false);
  const ctx = useMemo(() => ({ templates, clinic }), [templates, clinic]);
  const look = useMemo(() => shiftLook(templates), [templates]);
  const person = staff?.find((s) => s.id === staffId && s.active && !s.deleted) ?? null;
  if (staff && !person && !error) return null;
  const week = person ? weekOfStaff(person.shiftSchedule, ctx) : null;
  return (
    <SectionCard
      title="Shifts"
      action={
        person ? (
          <button type="button" className={pillAccent} onClick={() => setOpen(true)}>
            Change shifts
          </button>
        ) : undefined
      }
    >
      <ErrorNote message={error} />
      {!week && !error && <p className="py-3 text-xs text-[var(--muted)]">Loading…</p>}
      {week && person && (
        <div className="space-y-2">
          <WeekHeader />
          <WeekStrip week={week} ctx={ctx} look={look} label={`${person.name}'s week`} />
          <p className="text-xs text-[var(--muted)]">{weekHours(week, ctx)}h a week</p>
          <ShiftKey weeks={[week]} ctx={ctx} look={look} />
        </div>
      )}
      {open && person && <ShiftSheet open therapistId={null} staffId={person.id} staff={[person]} onClose={() => setOpen(false)} />}
    </SectionCard>
  );
}
