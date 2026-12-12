import { useMemo } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, therapistPayService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { publicLogoUrl } from '@/lib/supabase';
import { monthName } from '@/domain/fiscalYear';
import { hasPayslipContent } from '@/domain/payRegister';
import type { TherapistPayPayment } from '@/domain/types';
import type { TherapistPayRow } from '@/services/therapistPayService';
import { btnPrimary, btnSecondary, ErrorNote } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { toFriendlyMessage } from '@/lib/errors';
import { Payslip } from './PayslipView';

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
