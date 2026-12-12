import { useLiveQuery } from 'dexie-react-hooks';
import { payoutsYearService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { formatAmount, type Paise } from '@/domain/money';
import { monthName, type FyMonth } from '@/domain/fiscalYear';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote } from '@/components/ui';
import { LockMark } from './LockMark';

const money = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));

/** One row per therapist, one column per elapsed month of the year: what was earned, in orange when not fully paid. */
export function TherapistYearTable({ months, onOpen }: { months: FyMonth[]; onOpen: (m: FyMonth) => void }) {
  const clinic = useClinic();
  const key = months.map((m) => `${m.year}-${m.month}`).join();
  const data = useLiveQuery(
    () =>
      Promise.all([payoutsYearService.therapistYear(clinic.id, months), payoutsYearService.lockedMonths(clinic.id, months)]).then(
        ([people, locked]) => ({ people, locked, error: null as string | null }),
        (e: unknown) => ({ people: [], locked: [] as boolean[], error: toFriendlyMessage(e) })
      ),
    [clinic.id, key]
  );
  if (!data) return <p className="text-sm text-[var(--muted)]">Working out the year…</p>;
  if (data.people.length === 0 && !data.error) return <p className="text-sm text-[var(--muted)]">No pay recorded for this year yet.</p>;
  return (
    <div className="space-y-2">
      <ErrorNote message={data.error} />
      <ul className="space-y-2 sm:hidden" aria-label="Therapists">
        {data.people.map((p) => (
          <li key={p.therapistId} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
            <p className="flex items-baseline justify-between gap-2 font-semibold text-[var(--ink)]">
              <span>{p.name}</span>
              <span className="font-num text-sm">{money(p.earnedPaise)} <span className="font-normal text-[var(--muted)]">year to date</span></span>
            </p>
            <ul className="mt-1">
              {months.map((m, i) => {
                const c = p.cells[i];
                if (!c) return null;
                return (
                  <li key={`${m.year}-${m.month}`}>
                    <button type="button" className="flex min-h-11 w-full items-center justify-between gap-2 border-t border-[var(--border)] text-left text-sm" onClick={() => onOpen(m)}>
                      <span className="text-[var(--teal)]">{monthName(m.month).slice(0, 3)} {m.year}{data.locked[i] && <LockMark />}</span>
                      <span className={`font-num ${c.openPaise > 0 ? 'font-semibold text-[var(--rust)]' : ''}`}>{money(c.earnedPaise)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] sm:block">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="bg-[var(--paper)] text-xs text-[var(--muted)]">
              <th scope="col" className="px-3 py-2 text-left">Therapist</th>
              {months.map((m) => (
                <th key={`${m.year}-${m.month}`} scope="col" className="px-2 py-2 text-right">
                  <button type="button" className="text-[var(--teal)] hover:underline" onClick={() => onOpen(m)}>{monthName(m.month).slice(0, 3)}</button>
                  {data.locked[months.indexOf(m)] && <span className="ml-1 text-[10px] font-semibold uppercase text-[var(--muted)]" title="Pay locked" aria-label="locked">🔒</span>}
                </th>
              ))}
              <th scope="col" className="px-3 py-2 text-right">Year to date</th>
            </tr>
          </thead>
          <tbody>
            {data.people.map((p) => (
              <tr key={p.therapistId} className="border-t border-[var(--border)]">
                <th scope="row" className="px-3 py-2 text-left font-semibold">{p.name}</th>
                {p.cells.map((c, i) => (
                  <td key={i} className={`font-num px-2 py-2 text-right ${c && c.openPaise > 0 ? 'font-semibold text-[var(--rust)]' : ''}`}>
                    {c ? money(c.earnedPaise) : '—'}
                  </td>
                ))}
                <td className="font-num px-3 py-2 text-right font-semibold">{money(p.earnedPaise)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-[var(--border)] bg-[var(--paper)] font-semibold">
              <th scope="row" className="px-3 py-2 text-left">Total</th>
              {months.map((m, i) => (
                <td key={`${m.year}-${m.month}`} className="font-num px-2 py-2 text-right">{money(data.people.reduce((n, p) => n + (p.cells[i]?.earnedPaise ?? 0), 0))}</td>
              ))}
              <td className="font-num px-3 py-2 text-right">{money(data.people.reduce((n, p) => n + p.earnedPaise, 0))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-[var(--muted)]">An amount in orange is earned but not fully paid. Tap a month to open its pay sheet.</p>
    </div>
  );
}
