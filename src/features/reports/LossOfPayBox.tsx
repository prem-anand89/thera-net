import { useEffect, useState } from 'react';
import { therapistPayService } from '@/services';
import { ErrorNote, pillSmAccent, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { monthDateRange, monthName, type FyMonth } from '@/domain/fiscalYear';
import { dayRatePaise, lossCountText, lossDates, lossNote, type LossItem } from '@/domain/lossOfPay';
import { formatAmount, roundToRupeeHalfUp, type Paise } from '@/domain/money';

export const lossTotal = (items: readonly LossItem[]) => items.reduce((n, i) => n + i.amountPaise, 0) as Paise;

/**
 * Unpaid leave and absences that could come off this month's fixed pay. Only offered: nothing is deducted without a
 * press. Approved unpaid leave starts ticked; an absence does not, since it may be a missed clock-in.
 */
export function LossOfPayBox({
  month, salaryPaise, items, late, handTypedPaise, absencesRead, busy, onDeduct, onSkip,
}: {
  month: FyMonth;
  salaryPaise: Paise;
  items: LossItem[];
  /** Unpaid leave added to the month before after it was locked. */
  late: { month: FyMonth; items: LossItem[] } | null;
  /** Loss of pay already typed by hand this month (it names no days, so it may be the same ones). */
  handTypedPaise: number;
  absencesRead: boolean;
  busy: boolean;
  onDeduct: (items: LossItem[]) => void;
  onSkip: () => void;
}) {
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const all = [...(late?.items ?? []), ...items];
  const isOn = (i: LossItem) => picked[i.id] ?? (i.why === 'unpaid' && handTypedPaise === 0);
  const chosen = all.filter(isOn);
  const hint = (i: LossItem) => {
    if (i.why === 'absent') return `${lossDates(i.days)}. Could be a missed clock-in`;
    return `${lossDates(i.days)}, ${late?.items.includes(i) ? `added after ${monthName(late.month.month)} was locked` : 'approved'}`;
  };
  return (
    <div className="mt-3 rounded-lg border border-[var(--amber)] bg-[var(--amber-light)]/40 p-3" role="group" aria-label="Loss of pay to consider">
      <p className="text-sm font-semibold text-[var(--ink)]">Loss of pay to consider</p>
      {items.length > 0 && (
        <p className="text-xs text-[var(--muted)]">
          One day is {formatAmount(roundToRupeeHalfUp(dayRatePaise(salaryPaise, month)))} ({formatAmount(salaryPaise)} ÷ {Number(monthDateRange(month).to.slice(8))} days in {monthName(month.month)}).
        </p>
      )}
      {handTypedPaise > 0 && <p className="mt-1 text-xs text-[var(--amber-strong)]">Loss of pay of {formatAmount(handTypedPaise as Paise)} was already added by hand this month.</p>}
      <div className="mt-2 divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {all.map((i) => (
          <label key={i.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 py-1.5 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 shrink-0 cursor-pointer rounded accent-[var(--teal)]"
              checked={isOn(i)}
              disabled={busy}
              onChange={(e) => setPicked((p) => ({ ...p, [i.id]: e.target.checked }))}
            />
            <span className="min-w-0 flex-1 text-[var(--muted)]">
              <span className="font-medium text-[var(--ink)]">{lossCountText(i.count, i.why)}{i.why === 'absent' ? ', no leave' : ''}</span> · {hint(i)}
            </span>
            <span className="font-num shrink-0 text-[var(--ink)]">{formatAmount(i.amountPaise)}</span>
          </label>
        ))}
      </div>
      {!absencesRead && <p className="mt-2 text-xs text-[var(--muted)]">Absences couldn’t be read.</p>}
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button type="button" className={pillSmPrimary} disabled={busy || chosen.length === 0} onClick={() => onDeduct(chosen)}>
          Deduct {formatAmount(lossTotal(chosen))}
        </button>
        <button type="button" className={pillSmNeutral} disabled={busy} onClick={onSkip}>Skip</button>
      </div>
    </div>
  );
}

/** A locked month whose unpaid leave grew afterwards: the pay stands, and the days can go to the next open month. */
export function ChangedAfterLock({
  clinicId, month, items, busy, onAdd,
}: {
  clinicId: string;
  month: FyMonth;
  items: LossItem[];
  busy: boolean;
  onAdd: (to: FyMonth, items: LossItem[]) => void;
}) {
  const [next, setNext] = useState<FyMonth | null>(null);
  const [error, setError] = useState(false);
  const { year, month: m } = month;
  useEffect(() => {
    let live = true;
    setNext(null);
    setError(false);
    therapistPayService.nextOpenMonth(clinicId, { year, month: m }).then((n) => live && setNext(n), () => live && setError(true));
    return () => { live = false; };
  }, [clinicId, year, m]);
  const amount = formatAmount(lossTotal(items));
  return (
    <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-3">
      <p className="text-sm font-semibold text-[var(--ink)]">Changed after this month was locked</p>
      <p className="mt-0.5 text-sm text-[var(--muted)]">
        {`${lossNote(items.flatMap((i) => i.days))} (${amount}). This pay has not changed. Unlock the month to deduct it${next ? `, or add it to ${monthName(next.month)}` : ''}.`}
      </p>
      {next && (
        <button type="button" className={`mt-2.5 ${pillSmAccent}`} disabled={busy} onClick={() => onAdd(next, items)}>
          Add {amount} to {monthName(next.month)}
        </button>
      )}
      {error && <ErrorNote message="The next month couldn’t be read, so this can’t be added to it now." />}
    </div>
  );
}
