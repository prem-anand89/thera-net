import { useMemo } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, therapistPayService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { publicLogoUrl } from '@/lib/supabase';
import { formatAmount, type Paise } from '@/domain/money';
import { formatDateDMY, monthName } from '@/domain/fiscalYear';
import { isGstIndia } from '@/domain/clinicRegion';
import { adjustmentLabel, isEarningKind, PAY_METHOD_LABELS, type AdjustmentLine } from '@/domain/payAdjustments';
import { hasPayslipContent } from '@/domain/payRegister';
import type { TherapistPayPayment, Clinic } from '@/domain/types';
import type { TherapistPayRow } from '@/services/therapistPayService';
import { btnPrimary, btnSecondary, ErrorNote } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { toFriendlyMessage } from '@/lib/errors';
import { PrintLetterhead } from '@/features/invoices/printChrome';
import { earningsLineText } from './TherapistEarningsCard';

const signed = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));

/** One therapist's payslip for a locked month. Not a statutory payslip (no PF, ESI or Form 16): the footer says so. */
function Payslip({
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
  payments: TherapistPayPayment[];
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
          <span>{row.totalPaise - paid <= 0 ? 'Paid in full' : 'Balance to pay'}</span>
          <span className="font-num">{signed(row.totalPaise - paid)}</span>
        </p>
      </div>
      <p className="mt-6 text-[11px] text-[var(--muted)]">
        This is a record of pay worked out from the pay plan above. It is not a statutory payslip: it does not cover PF, ESI or Form 16.
      </p>
    </section>
  );
}

/**
 * Payslips for a locked month (plan 2026-12-11, step 6): one therapist when `therapistId` is given, otherwise every
 * therapist, one per page, skipping anyone with nothing on the month. A month that is not locked has no payslips: the
 * figures are not final until it is. Payments are read live, so a slip moves to "Paid in full" without unlocking.
 */
export function PayslipPrintPage() {
  const clinic = useClinic();
  const { canViewTeamPay } = usePermissions();
  const { year, month, therapistId } = useSearch({ strict: false }) as { year: number; month: number; therapistId?: string };
  const data = useLiveQuery(
    () =>
      Promise.all([
        therapistPayService.monthStatus(clinic.id, year, month),
        therapistPayService.earnings(clinic.id, year, month),
        repos.payMonths.lines(clinic.id, year, month),
        therapistPayService.listPayments(clinic.id, year, month),
      ]).then(
        ([status, rows, lines, payments]) => ({ status, rows, lines, payments, error: null as string | null }),
        (e: unknown) => ({ status: null, rows: [] as TherapistPayRow[], lines: [], payments: [] as TherapistPayPayment[], error: toFriendlyMessage(e) })
      ),
    [clinic.id, year, month]
  );
  const logoUrl = useMemo(() => publicLogoUrl(clinic.logoPath), [clinic.logoPath]);
  const partnerLogoUrl = useMemo(() => publicLogoUrl(clinic.partnerHospitalLogoPath), [clinic.partnerHospitalLogoPath]);

  const locked = data?.status?.status === 'locked';
  const slips = useMemo(() => {
    if (!data || !locked) return [];
    const planByTherapist = new Map(data.lines.map((l) => [l.therapistId, l.planText]));
    return data.rows
      .filter((r) => (therapistId ? r.therapistId === therapistId : hasPayslipContent({ netPayPaise: r.totalPaise, visits: r.visits, adjustmentCount: r.adjustments.length, earningsLineCount: r.lines.length })))
      .map((r) => ({ row: r, planText: planByTherapist.get(r.therapistId) ?? null, payments: data.payments.filter((p) => p.therapistId === r.therapistId) }));
  }, [data, locked, therapistId]);

  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{`@page { size: A4 portrait; margin: 10mm; } @media print { .payslip + .payslip { break-before: page; } }`}</style>
      <div className={`no-print mx-auto flex max-w-3xl flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        <Link to="/insights" search={{ tab: 'payouts' }} className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}>
          ← Back
        </Link>
        <button type="button" className={`${btnPrimary} ml-auto`} disabled={slips.length === 0} onClick={() => window.print()}>
          Print / Save PDF
        </button>
      </div>
      <div className="mx-auto max-w-3xl space-y-6 print:max-w-[190mm] print:space-y-0">
        {!canViewTeamPay ? (
          <p className="p-4 text-sm text-[var(--muted)]">Payslips are visible to admins on the Clinic plan and above.</p>
        ) : !data ? (
          <p className="p-4 text-sm text-[var(--muted)]">Loading…</p>
        ) : data.error ? (
          <div className="p-4"><ErrorNote message={data.error} /></div>
        ) : !locked ? (
          <p className="p-4 text-sm text-[var(--muted)]">
            {monthName(month)} {year} is not locked yet. Payslips are made from the locked month, so lock it first.
          </p>
        ) : slips.length === 0 ? (
          <p className="p-4 text-sm text-[var(--muted)]">Nobody has pay to show for {monthName(month)} {year}.</p>
        ) : (
          slips.map((s) => (
            <Payslip key={s.row.therapistId} clinic={clinic} row={s.row} planText={s.planText} payments={s.payments} year={year} month={month} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} />
          ))
        )}
      </div>
    </div>
  );
}
