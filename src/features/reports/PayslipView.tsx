import { formatAmount, type Paise } from '@/domain/money';
import { formatDateDMY, monthName } from '@/domain/fiscalYear';
import { isGstIndia } from '@/domain/clinicRegion';
import { adjustmentLabel, isEarningKind, PAY_METHOD_LABELS, type AdjustmentLine } from '@/domain/payAdjustments';
import type { Clinic, TherapistPayPayment } from '@/domain/types';
import type { TherapistPayRow } from '@/services/therapistPayService';
import { PrintLetterhead } from '@/features/invoices/printChrome';
import { earningsLineText } from './TherapistEarningsCard';

/** The parts of a payment a payslip shows (a therapist's own copy has no notes). */
export type PayslipPayment = Pick<TherapistPayPayment, 'id' | 'amountPaise' | 'paidDate' | 'method' | 'reference'>;

const signed = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));

/** One therapist's payslip for a locked month. Not a statutory payslip (no PF, ESI or Form 16): the footer says so. */
export function Payslip({
  clinic,
  row,
  planText,
  payments,
  year,
  month,
  logoUrl,
  partnerLogoUrl,
}: {
  clinic: Clinic;
  row: TherapistPayRow;
  planText: string | null;
  payments: PayslipPayment[];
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
  const paid = payments.reduce((n, p) => n + p.amountPaise, 0);
  const balance = row.totalPaise - paid;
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
  const status = row.totalPaise <= 0 && paid <= 0 ? 'No payment due' : balance <= 0 ? 'Paid' : paid > 0 ? 'Part paid' : 'Payment due';
  const statusTone = balance <= 0 && paid > 0 ? 'text-[var(--moss)]' : balance > 0 ? 'text-[var(--amber-strong)]' : 'text-[var(--muted)]';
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
              {Math.round(row.visits * 100) / 100} visit{row.visits === 1 ? '' : 's'}
              {row.netRevenuePaise ? ` · ${formatAmount(row.netRevenuePaise as Paise)} net revenue` : ''}
            </p>
          )}
        </div>
        <div className="text-right">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Payment period</p>
          <p className="text-lg font-semibold text-[var(--ink)]">{monthName(month)} {year}</p>
          <p className={`text-xs font-medium ${statusTone}`}>{status}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3 print:grid-cols-3">
        {tile('Total earnings', signed(earnings))}
        {tile('Total deductions', formatAmount(row.deductionsPaise))}
        {tile('Paid so far', formatAmount(paid as Paise))}
      </div>

      <div className="mt-5 grid gap-5 sm:grid-cols-2 print:grid-cols-2">
        <div>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Earnings</h3>
          <table className="w-full text-sm">
            <tbody>
              {row.lines.map((l, i) => (
                <tr key={i} className="border-b border-[var(--border)]">
                  <td className="py-1.5 pr-2">{earningsLineText(l)}</td>
                  <td className="font-num py-1.5 text-right">{signed(l.amountPaise)}</td>
                </tr>
              ))}
              {earnedAdjustments.map((a, i) => adjustmentRow(a, false, i))}
              {row.lines.length === 0 && earnedAdjustments.length === 0 && (
                <tr><td className="py-1.5 text-[var(--muted)]" colSpan={2}>Nothing earned this month</td></tr>
              )}
            </tbody>
            <tfoot>
              <tr><td className="py-1.5 font-semibold">Total earnings</td><td className="font-num py-1.5 text-right font-semibold">{signed(earnings)}</td></tr>
            </tfoot>
          </table>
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

      <div className="mt-5">
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Payment details</h3>
        {payments.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No payment recorded yet.</p>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} className="border-b border-[var(--border)]">
                  <td className="py-1.5 pr-2">
                    {p.paidDate ? formatDateDMY(p.paidDate) : 'Date not recorded'}
                    {p.method && <span className="text-[var(--muted)]"> · {PAY_METHOD_LABELS[p.method]}</span>}
                    {p.reference && <span className="text-[var(--muted)]"> · {p.reference}</span>}
                  </td>
                  <td className="font-num py-1.5 text-right">{formatAmount(p.amountPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className={`mt-2 flex justify-between text-sm font-semibold ${balance > 0 ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>
          <span>{balance > 0 ? 'Balance to pay' : balance < 0 ? 'Paid more than net pay by' : 'Paid in full'}</span>
          <span className="font-num">{formatAmount(Math.abs(balance) as Paise)}</span>
        </p>
      </div>
      <p className="mt-6 border-t border-[var(--border)] pt-2 text-center text-[11px] text-[var(--muted)]">
        This is a record of pay worked out from the pay plan above. It is not a statutory payslip
        {india ? ': it does not cover PF, ESI or Form 16.' : '.'}
      </p>
    </section>
  );
}
