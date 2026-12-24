import { useMemo } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, therapistPayService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { publicLogoUrl } from '@/lib/supabase';
import { monthName } from '@/domain/fiscalYear';
import { hasPayslipContent } from '@/domain/payRegister';
import type { TherapistPayRow } from '@/services/therapistPayService';
import { btnPrimary, btnSecondary, ErrorNote } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { toFriendlyMessage } from '@/lib/errors';
import { Payslip } from './PayslipView';
import { planAndAbove } from '@/domain/plans';

/**
 * Payslips for a locked month (plan 2026-12-11, step 6): one therapist's slip when `therapistId` is given; otherwise a
 * list to choose from (anyone with nothing on the month is left out), never everyone's pay in one document. A month that
 * is not locked has no payslips: the figures are not final until it is. The slip carries no payment details.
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
      ]).then(
        ([status, rows, lines]) => ({ status, rows, lines, error: null as string | null }),
        (e: unknown) => ({ status: null, rows: [] as TherapistPayRow[], lines: [], error: toFriendlyMessage(e) })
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
      .map((r) => ({ row: r, planText: planByTherapist.get(r.therapistId) ?? null }));
  }, [data, locked, therapistId]);
  // Without a chosen therapist the page lists people to pick from; it never prints everyone's pay in one document.
  const picking = !therapistId;

  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{`@page { size: A4 portrait; margin: 10mm; } @media print { .payslip + .payslip { break-before: page; } }`}</style>
      <div className={`no-print mx-auto flex max-w-3xl flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        {therapistId ? (
          <Link to="/insights/payslip-print" search={{ year, month }} className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}>
            ← All payslips
          </Link>
        ) : (
          <Link to="/insights" search={{ tab: 'payouts' }} className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}>
            ← Back
          </Link>
        )}
        <button type="button" className={`${btnPrimary} ml-auto`} disabled={picking || slips.length === 0} onClick={() => window.print()}>
          Print / Save PDF
        </button>
      </div>
      <div className="mx-auto max-w-3xl space-y-6 print:max-w-[190mm] print:space-y-0">
        {!canViewTeamPay ? (
          <p className="p-4 text-sm text-[var(--muted)]">Payslips are visible to admins on {planAndAbove('teamPay')}.</p>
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
          picking ? (
            <section className="p-4" aria-label="Choose a therapist">
              <h1 className="text-base font-semibold text-[var(--ink)]">Payslips · {monthName(month)} {year}</h1>
              <p className="mt-1 text-sm text-[var(--muted)]">Each payslip is its own document, so you can share one person's pay without showing anyone else's.</p>
              <ul className="mt-3 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                {slips.map((s) => (
                  <li key={s.row.therapistId}>
                    <Link to="/insights/payslip-print" search={{ year, month, therapistId: s.row.therapistId }} className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm">
                      <span className="font-medium text-[var(--ink)]">{s.row.name}</span>
                      <span className="text-[var(--teal)]">Open payslip ›</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            slips.map((s) => (
              <Payslip key={s.row.therapistId} clinic={clinic} row={s.row} planText={s.planText} year={year} month={month} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} />
            ))
          )
        )}
      </div>
    </div>
  );
}
