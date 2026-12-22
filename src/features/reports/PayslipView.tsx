import { formatAmount, type Paise } from '@/domain/money';
import { monthName } from '@/domain/fiscalYear';
import { isGstIndia } from '@/domain/clinicRegion';
import { adjustmentLabel, isEarningKind, type AdjustmentLine } from '@/domain/payAdjustments';
import type { Clinic } from '@/domain/types';
import type { TherapistPayRow } from '@/services/therapistPayService';
import { PrintLetterhead } from '@/features/invoices/printChrome';
import { earningsLineText } from './TherapistEarningsCard';

const signed = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));

/**
 * One therapist's payslip for a locked month: what was earned and deducted, and the net pay. It says nothing about
 * payment (that changes after the slip is issued; payments are shown beside it, not on it). Not a statutory payslip (no
 * PF, ESI or Form 16): the footer says so.
 */
export function Payslip({
  clinic,
  row,
  planText,
  year,
  month,
  logoUrl,
  partnerLogoUrl,
}: {
  clinic: Clinic;
  row: TherapistPayRow;
  planText: string | null;
  year: number;
  month: number;
  logoUrl: string | null;
  partnerLogoUrl: string | null;
}) {
  const india = isGstIndia(clinic);
  const earnedAdjustments = row.adjustments.filter((a) => isEarningKind(a.kind));
  const deductions = row.adjustments.filter((a) => !isEarningKind(a.kind));
  const lineTotal = row.lines.reduce((n, l) => n + l.amountPaise, 0);
  const earnings = lineTotal + earnedAdjustments.reduce((n, a) => n + a.amountPaise, 0);
  const adjustmentRow = (a: AdjustmentLine, minus: boolean, i: number) => (
    <tr key={`${a.kind}${i}`} className="border-b border-[var(--border)]">
      <td className="py-1.5 pr-2">
        {adjustmentLabel(a.kind, india)}
        {a.note && <span className="text-[var(--muted)]"> — {a.note}</span>}
      </td>
      <td className="font-num py-1.5 text-right">{minus ? '−' : ''}{formatAmount(a.amountPaise)}</td>
    </tr>
  );
  const shownDeductions = deductions.filter((a) => a.amountPaise !== 0);
  const tile = (label: string, value: string, tone = 'text-[var(--ink)]') => (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">{label}</p>
      <p className={`font-num mt-0.5 text-lg font-bold ${tone}`}>{value}</p>
    </div>
  );
  return (
    <section className="payslip bg-[var(--surface)] p-4 sm:p-8 print:p-0">
      <PrintLetterhead clinic={clinic} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} hideGst />
      <h2 className="mt-4 text-2xl font-bold uppercase tracking-wide text-[var(--ink)]">Payslip</h2>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-[var(--ink)]">{row.name}</p>
          {(row.designation || planText) && (
            <p className="text-xs text-[var(--muted)]">
              {row.designation}
              {row.designation && planText ? ' · ' : ''}
              {planText && `Pay plan: ${planText}`}
            </p>
          )}
          {row.visits !== null && (
            <p className="text-xs text-[var(--muted)]">
              {Number.isInteger(row.visits) ? row.visits : row.visits.toFixed(1)} visit{row.visits === 1 ? '' : 's'}
              {!Number.isInteger(row.visits) ? ' (shared sessions count in part)' : ''}
              {row.netRevenuePaise ? ` · ${formatAmount(row.netRevenuePaise as Paise)} net revenue` : ''}
            </p>
          )}
        </div>
        <div className="text-right">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Payment period</p>
          <p className="text-lg font-semibold text-[var(--ink)]">{monthName(month)} {year}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        {tile('Total earnings', signed(earnings))}
        {tile('Total deductions', formatAmount(row.deductionsPaise))}
      </div>

      <div className="mt-5 grid gap-5 sm:grid-cols-2 print:grid-cols-2">
        <div>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Earnings</h3>
          <table className="w-full text-sm">
            <tbody>
              {row.lines.flatMap((l, i) =>
                l.kind === 'salary' && l.parts?.length
                  ? l.parts.map((p, j) => (
                      <tr key={`${i}-${j}`} className="border-b border-[var(--border)]">
                        <td className="py-1.5 pr-2">{p.label}</td>
                        <td className="font-num py-1.5 text-right">{signed(p.amountPaise)}</td>
                      </tr>
                    ))
                  : [
                      <tr key={i} className="border-b border-[var(--border)]">
                        <td className="py-1.5 pr-2">{earningsLineText(l)}</td>
                        <td className="font-num py-1.5 text-right">{signed(l.amountPaise)}</td>
                      </tr>,
                    ]
              )}
              {earnedAdjustments.map((a, i) => adjustmentRow(a, false, i))}
              {row.lines.length === 0 && earnedAdjustments.length === 0 && (
                <tr><td className="py-1.5 text-[var(--muted)]" colSpan={2}>Nothing earned this month</td></tr>
              )}
            </tbody>
            <tfoot>
              <tr><td className="py-1.5 font-semibold">Total earnings</td><td className="font-num py-1.5 text-right font-semibold">{signed(earnings)}</td></tr>
            </tfoot>
          </table>
          {row.lines.some((l) => l.kind === 'salary' && l.parts?.length) && (
            <p className="mt-1 text-xs text-[var(--muted)]">
              {row.lines
                .filter((l) => l.kind === 'salary' && l.parts?.length)
                .map((l) => `${l.parts!.map((p) => p.label).join(', ')} together are the ${formatAmount(l.amountPaise)} fixed pay.`)
                .join(' ')}
            </p>
          )}
        </div>
        <div>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Deductions</h3>
          <table className="w-full text-sm">
            <tbody>
              {shownDeductions.map((a, i) => adjustmentRow(a, true, i))}
              {shownDeductions.length === 0 && <tr><td className="py-1.5 text-[var(--muted)]" colSpan={2}>No deductions this month</td></tr>}
            </tbody>
            <tfoot>
              <tr><td className="py-1.5 font-semibold">Total deductions</td><td className="font-num py-1.5 text-right font-semibold">{formatAmount(row.deductionsPaise)}</td></tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="mt-5 flex items-baseline justify-between rounded-lg border-2 border-[var(--ink)] px-4 py-3">
        <span className="text-sm font-bold uppercase tracking-wide text-[var(--ink)]">Net pay</span>
        <span className="font-num text-2xl font-bold text-[var(--ink)]">{signed(row.totalPaise)}</span>
      </div>

      <p className="mt-6 border-t border-[var(--border)] pt-2 text-center text-[11px] text-[var(--muted)]">
        This is a record of pay worked out from the pay plan above. It is not a statutory payslip
        {india ? ': it does not cover PF, ESI or Form 16.' : '.'}
      </p>
    </section>
  );
}
