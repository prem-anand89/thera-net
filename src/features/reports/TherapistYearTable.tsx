import { useLiveQuery } from 'dexie-react-hooks';
import { payoutsYearService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { formatAmount, type Paise } from '@/domain/money';
import { monthName, type FyMonth } from '@/domain/fiscalYear';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote } from '@/components/ui';

const money = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));

/** One row per therapist, one column per elapsed month of the year: what was earned, in orange when not fully paid. */
export function TherapistYearTable({ months, onOpen }: { months: FyMonth[]; onOpen: (m: FyMonth) => void }) {
  const clinic = useClinic();
  const key = months.map((m) => `${m.year}-${m.month}`).join();
  const data = useLiveQuery(
    () =>
      payoutsYearService.therapistYear(clinic.id, months).then(
        (people) => ({ people, error: null as string | null }),
        (e: unknown) => ({ people: [], error: toFriendlyMessage(e) })
      ),
    [clinic.id, key]
  );
  if (!data) return <p className="text-sm text-[var(--muted)]">Working out the year…</p>;
  if (data.people.length === 0 && !data.error) return <p className="text-sm text-[var(--muted)]">No pay recorded for this year yet.</p>;
  return (
    <div className="space-y-2">
      <ErrorNote message={data.error} />
      <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="bg-[var(--paper)] text-xs text-[var(--muted)]">
              <th scope="col" className="px-3 py-2 text-left">Therapist</th>
              {months.map((m) => (
                <th key={`${m.year}-${m.month}`} scope="col" className="px-2 py-2 text-right">
                  <button type="button" className="text-[var(--teal)] hover:underline" onClick={() => onOpen(m)}>{monthName(m.month).slice(0, 3)}</button>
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
