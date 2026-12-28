import { useEffect, useState } from 'react';
import { MONTH_NAMES } from '@/domain/fiscalYear';
import { LEAVE_TYPES, leaveDaysLabel, leaveDayTotal, leaveRangeLabel, type LeaveRequest } from '@/domain/leave';
import { leaveTypeWord } from '@/domain/leaveCalendar';
import { LoadingRows, SectionCard, pillAccent, pillSmNeutral } from '@/components/ui';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { PersonLink } from '@/features/team/people/PersonLink';
import { plainDays } from './calendar/barText';
import { LeaveStatusPill } from './LeaveStatusPill';
import { isPastLeave, leavePersonKey } from './leaveChange';
import type { LeavePerson } from './useLeavePeople';

const FIRST = 6;
const STEP = 20;

/**
 * Under the balances: leave that is over or was not approved, latest first, by month. Approved leave has no label, so only
 * what was turned down, withdrawn or cancelled stands out. For everyone, or one person with their total for the year;
 * Export saves all leave of whoever is shown.
 */
export function LeaveHistoryCard({
  id,
  rows,
  people,
  today,
  india,
  nameOf,
  colorOf,
  photoOf,
  picked,
  onPick,
  onExport,
}: {
  id: string;
  rows: readonly LeaveRequest[] | undefined;
  people: readonly LeavePerson[];
  today: string;
  india: boolean;
  nameOf: (r: LeaveRequest) => string;
  colorOf: (r: LeaveRequest) => string | undefined;
  photoOf?: (r: LeaveRequest) => string | null | undefined;
  /** The person (`LeavePerson.key`) shown, or null for everyone. */
  picked: string | null;
  onPick: (key: string | null) => void;
  onExport: (rows: readonly LeaveRequest[]) => void;
}) {
  const [shown, setShown] = useState(FIRST);
  useEffect(() => setShown(FIRST), [picked]);
  const year = today.slice(0, 4);
  // Anyone with leave can be chosen, including someone no longer on the roster.
  const names = new Map(people.map((p) => [p.key, p.label]));
  for (const r of rows ?? []) if (!names.has(leavePersonKey(r))) names.set(leavePersonKey(r), nameOf(r));
  const theirs = (rows ?? []).filter((r) => !picked || leavePersonKey(r) === picked);
  const past = theirs.filter((r) => isPastLeave(r, today)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const months: { key: string; rows: LeaveRequest[] }[] = [];
  for (const r of past.slice(0, shown)) {
    const key = r.startDate.slice(0, 7);
    if (months.at(-1)?.key === key) months.at(-1)!.rows.push(r);
    else months.push({ key, rows: [r] });
  }
  const pickedName = picked ? (names.get(picked) ?? 'Someone') : null;
  return (
    <div id={id} className="scroll-mb-24 scroll-mt-24">
      <SectionCard
        title="Leave history"
        plain
        action={
          rows && rows.length > 0 ? (
            <div className="flex items-center gap-2">
              <select
                aria-label="Whose leave"
                value={picked ?? ''}
                onChange={(e) => onPick(e.target.value || null)}
                className="h-9 max-w-[9.5rem] rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-label font-medium text-[var(--ink)] tab:max-w-[14rem]"
              >
                <option value="">Everyone</option>
                {[...names].map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
              <button type="button" className={pillAccent} title={`${pickedName ? `All of ${pickedName}’s leave` : 'All leave'} as a spreadsheet file`} disabled={theirs.length === 0} onClick={() => onExport(theirs)}>
                Export
              </button>
            </div>
          ) : undefined
        }
      >
        {picked && rows && (
          <p className="mb-2 rounded-xl bg-[var(--teal-light)] px-3 py-2 text-label text-[var(--ink)]">
            <span className="font-medium">
              <PersonLink therapistId={picked.startsWith('t:') ? picked.slice(2) : null} staffId={picked.startsWith('s:') ? picked.slice(2) : null}>{pickedName}</PersonLink>
            </span>
            , taken or booked in {year}: {yearTotals(theirs, year, india)}
          </p>
        )}
        {rows === undefined && <LoadingRows rows={3} label="Loading leave" />}
        {rows && past.length === 0 && <p className="py-2 text-sm text-[var(--muted)]">{pickedName ? `No past leave for ${pickedName}.` : 'No past leave yet.'}</p>}
        {months.map(({ key, rows: inMonth }) => (
          <section key={key} aria-label={monthLabel(key, year)} className="border-t border-[var(--border)] tab:grid tab:grid-cols-[6.5rem_minmax(0,1fr)]">
            <h3 className="pt-2.5 text-label font-medium text-[var(--muted)] tab:pt-3.5 tab:font-normal">{monthLabel(key, year)}</h3>
            <ul aria-label={`Leave in ${monthLabel(key, year)}`} className="divide-y divide-[var(--border)]">
              {inMonth.map((r) => (
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 tab:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.5fr)]">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <PersonAvatar name={nameOf(r)} color={colorOf(r)} photoPath={photoOf?.(r)} size="sm" />
                    <span className="min-w-0 truncate text-sm font-medium text-[var(--ink)]">
                      <PersonLink therapistId={r.therapistId} staffId={r.staffId}>{nameOf(r)}</PersonLink>
                    </span>
                  </span>
                  <span className="text-label text-[var(--muted)]">
                    {leaveRangeLabel(r.startDate, r.endDate)}, {leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined)}
                  </span>
                  <span className="col-span-2 min-w-0 pl-[2.375rem] text-label text-[var(--ink)] tab:col-span-1 tab:pl-0">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="min-w-0 break-words">
                        {leaveTypeWord(r.leaveType, india)}
                        {r.reason && <span className="text-[var(--muted)]"> · {r.reason}</span>}
                      </span>
                      {r.status !== 'approved' && <LeaveStatusPill status={r.status} />}
                    </span>
                    {r.status === 'rejected' && r.decisionNote && <span className="block break-words text-[var(--muted)]">Note: {r.decisionNote}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {past.length > shown && (
          <button type="button" className={`mt-2 ${pillSmNeutral}`} onClick={() => setShown((n) => n + STEP)}>
            Show more
          </button>
        )}
      </SectionCard>
    </div>
  );
}

/** "December", with the year when it is not this one. */
function monthLabel(key: string, year: string): string {
  const name = MONTH_NAMES[Number(key.slice(5, 7)) - 1];
  return key.startsWith(year) ? name : `${name} ${key.slice(0, 4)}`;
}

/** "casual 10, sick 1": approved days that fall in the year, taken or still to come. */
function yearTotals(rows: readonly LeaveRequest[], year: string, india: boolean): string {
  const days = (type: (typeof LEAVE_TYPES)[number]) =>
    leaveDayTotal(rows.filter((r) => r.status === 'approved' && r.leaveType === type).flatMap((r) => r.dayList.filter((d) => d.date.startsWith(year))));
  const parts = LEAVE_TYPES.map((t) => ({ t, n: days(t) })).filter((x) => x.n > 0);
  return parts.length > 0 ? parts.map((x) => `${leaveTypeWord(x.t, india).toLowerCase()} ${plainDays(x.n)}`).join(', ') : 'none';
}
