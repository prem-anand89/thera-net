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
  return (
    <section className="payslip bg-[var(--surface)] p-4 sm:p-8 print:p-0">
      <PrintLetterhead clinic={clinic} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} hideGst />
      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-[var(--ink)]">Payslip</h2>
        <p className="text-sm text-[var(--muted)]">{monthName(month)} {year}</p>
      </div>
      <p className="mt-1 text-base font-semibold text-[var(--ink)]">{row.name}</p>
      {planText && <p className="text-xs text-[var(--muted)]">Pay plan: {planText}</p>}
      {row.visits !== null && (
        <p className="text-xs text-[var(--muted)]">
          {Math.round(row.visits * 100) / 100} visit{row.visits === 1 ? '' : 's'}
          {row.netRevenuePaise ? ` · ${formatAmount(row.netRevenuePaise as Paise)} net revenue` : ''}
        </p>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2 print:grid-cols-2">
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
              {deductions.map((a, i) => adjustmentRow(a, true, i))}
              {deductions.length === 0 && <tr><td className="py-1.5 text-[var(--muted)]" colSpan={2}>None</td></tr>}
            </tbody>
            <tfoot>
              <tr><td className="py-1.5 font-semibold">Total deductions</td><td className="font-num py-1.5 text-right font-semibold">{formatAmount(row.deductionsPaise)}</td></tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="mt-4 flex items-baseline justify-between rounded-lg border border-[var(--border)] bg-[var(--paper)] px-4 py-3">
        <span className="text-sm font-semibold text-[var(--ink)]">Net pay</span>
        <span className="font-num text-xl font-bold text-[var(--ink)]">{signed(row.totalPaise)}</span>
      </div>

      <div className="mt-4">
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Payments made</h3>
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
        <p className="mt-2 flex justify-between text-sm font-semibold text-[var(--ink)]">
          <span>{balance > 0 ? 'Balance to pay' : balance < 0 ? 'Paid more than net pay by' : 'Paid in full'}</span>
          <span className="font-num">{formatAmount(Math.abs(balance) as Paise)}</span>
        </p>
      </div>
      <p className="mt-6 text-[11px] text-[var(--muted)]">
        This is a record of pay worked out from the pay plan above. It is not a statutory payslip
        {india ? ': it does not cover PF, ESI or Form 16.' : '.'}
      </p>
    </section>
  );
}

