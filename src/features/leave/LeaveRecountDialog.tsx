import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { SheetDialog, btnPrimary, btnSecondary, pillSmPrimary } from '@/components/ui';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { leaveDaysLabel, leaveRangeLabel, leaveTypeShortLabel } from '@/domain/leave';
import type { StaleLeave } from '@/domain/leaveCalendar';
import { toFriendlyMessage } from '@/lib/errors';
import { leaveService } from '@/services/leaveService';
import type { HoursChange } from './leaveRecountCheck';
import { LEAVE_CHANGED_EVENT } from './useTeamLeaveNav';

/**
 * Shown after someone's hours are saved, when leave already asked for was counted on the old hours. Each leave can be
 * recounted here or left as it is (the Leave tab keeps flagging it); nothing recounts by itself.
 */
export function LeaveRecountDialog({ items, people, onClose }: { items: readonly StaleLeave[]; people: readonly Pick<HoursChange, 'key' | 'name'>[]; onClose: () => void }) {
  const india = clinicCountryCode(useClinic()) === '+91';
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // The server refuses a leave with no working days left: that one has to be cancelled instead.
  const finished = items.every((s) => done.has(s.request.id) || s.after === 0);

  async function recount(s: StaleLeave) {
    const id = s.request.id;
    setBusyId(id);
    setErrors((e) => ({ ...e, [id]: '' }));
    try {
      await leaveService.recount(id, s.days, s.request.updatedAt);
      setDone((d) => new Set(d).add(id));
      window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
    } catch (e) {
      setErrors((cur) => ({ ...cur, [id]: toFriendlyMessage(e) }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <SheetDialog
      open
      title="Leave to recount"
      onClose={onClose}
      busy={busyId !== null}
      footer={
        <button type="button" className={finished ? btnPrimary : btnSecondary} disabled={busyId !== null} onClick={onClose}>
          {finished ? 'Done' : 'Leave as is'}
        </button>
      }
    >
      <p className="mb-3 text-sm text-[var(--muted)]">The new hours are saved. This leave was counted on the old ones.</p>
      <ul className="space-y-2">
        {items.map((s) => {
          const r = s.request;
          const key = r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`;
          const name = people.find((p) => p.key === key)?.name ?? r.personName ?? 'Someone';
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3">
              <div className="min-w-0">
                <p className="text-sm text-[var(--ink)]">
                  <span className="font-medium">{name}</span>
                  <span className="text-[var(--muted)]">
                    {' '}
                    · {leaveRangeLabel(r.startDate, r.endDate)} · {leaveTypeShortLabel(r.leaveType, india)}
                  </span>
                </p>
                <p className="text-xs text-[var(--muted)]">
                  {s.after === 0
                    ? 'No working days are left in it. Cancel it from the Leave tab.'
                    : s.before === s.after
                      ? `Still ${leaveDaysLabel(s.after)}, on different days.`
                      : `Counted ${leaveDaysLabel(s.before)}; with the new hours it is ${leaveDaysLabel(s.after)}.`}
                </p>
                {errors[r.id] && (
                  <p role="alert" className="text-xs text-[var(--rust)]">
                    {errors[r.id]}
                  </p>
                )}
              </div>
              {done.has(r.id) ? (
                <span className="text-xs font-semibold text-[var(--teal-strong)]">Recounted</span>
              ) : (
                s.after > 0 && (
                  <button type="button" className={pillSmPrimary} aria-label={`Recount ${name}'s leave`} disabled={busyId !== null} onClick={() => void recount(s)}>
                    Recount
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>
    </SheetDialog>
  );
}
