import { useEffect, useMemo, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { clinicToday } from '@/domain/clinicRegion';
import type { LeaveRequest } from '@/domain/leave';
import { toFriendlyMessage } from '@/lib/errors';
import { leaveService } from '@/services/leaveService';
import { ErrorNote } from '@/components/ui';
import { PersonLink } from './people/PersonLink';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { useLeavePeople } from '@/features/leave/useLeavePeople';

/** " (morning)" or " (afternoon)" after the name of someone away for half a day; nothing for a full day. */
function partSuffix(part: 'full' | 'am' | 'pm'): string {
  return part === 'am' ? ' (morning)' : part === 'pm' ? ' (afternoon)' : '';
}

/**
 * Today: a people list, two lines only. Who is away today, and how many leave requests wait for a decision (a link to the
 * Leave tab, where the decision is made). Shift-change requests are not here: they are not HR and badge the Hours tab.
 */
export function TodayTab({ onOpenLeave }: { onOpenLeave: () => void }) {
  const clinic = useClinic();
  const today = clinicToday(clinic);
  const people = useLeavePeople(clinic, true);
  const [rows, setRows] = useState<LeaveRequest[] | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      leaveService
        .list(clinic.id)
        .then((r) => {
          if (!cancelled) {
            setRows(r);
            setError(null);
          }
        })
        .catch((e) => {
          if (!cancelled) {
            setRows([]);
            setError(toFriendlyMessage(e));
          }
        });
    };
    load();
    window.addEventListener(LEAVE_CHANGED_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(LEAVE_CHANGED_EVENT, load);
    };
  }, [clinic.id]);

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of people ?? []) map.set(p.key, p.label);
    return (r: LeaveRequest) => map.get(r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`) ?? 'Someone';
  }, [people]);

  const away = (rows ?? [])
    .filter((r) => r.status === 'approved')
    .flatMap((r) => r.dayList.filter((d) => d.date === today).map((d) => ({ req: r, part: d.part })));
  const waiting = (rows ?? []).filter((r) => r.status === 'pending').length;

  return (
    <section aria-label="Today" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
      {error && <ErrorNote message={error} />}
      {rows === undefined || people === undefined ? (
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      ) : (
        <ul className="space-y-2 text-sm text-[var(--ink)]">
          <li>
            {away.length === 0
              ? 'Nobody is away today.'
              : (
                <>
                  Away today:{' '}
                  {away.map(({ req, part }, i) => (
                    <span key={`${req.id}-${i}`}>
                      {i > 0 && ', '}
                      <PersonLink therapistId={req.therapistId} staffId={req.staffId}>{names(req)}</PersonLink>
                      {partSuffix(part)}
                    </span>
                  ))}
                </>
              )}
          </li>
          <li>
            {waiting === 0 ? (
              'No leave requests are waiting.'
            ) : (
              <button type="button" className="font-medium text-[var(--teal)] underline underline-offset-2" onClick={onOpenLeave}>
                {waiting} leave {waiting === 1 ? 'request is' : 'requests are'} waiting for you
              </button>
            )}
          </li>
        </ul>
      )}
    </section>
  );
}
