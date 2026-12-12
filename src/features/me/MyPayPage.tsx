import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { therapistPayService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { publicLogoUrl } from '@/lib/supabase';
import { toFriendlyMessage } from '@/lib/errors';
import { btnPrimary, btnSecondary, ErrorNote } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { Payslip } from '@/features/reports/PayslipView';

/**
 * A therapist's own pay (plan 2026-12-11, step 6b): the locked months for the signed-in login, newest first, each as
 * the same payslip the admin prints. The server (`list_my_pay`) works out whose pay this is from the login, so there
 * is nothing in the page to change to see someone else's. Needs a connection, like all pay data.
 */
export function MyPayPage() {
  const clinic = useClinic();
  const data = useLiveQuery(
    () =>
      therapistPayService.myPay(clinic.id).then(
        (months) => ({ months, error: null as string | null }),
        (e: unknown) => ({ months: [], error: toFriendlyMessage(e) })
      ),
    [clinic.id]
  );
  const logoUrl = useMemo(() => publicLogoUrl(clinic.logoPath), [clinic.logoPath]);
  const partnerLogoUrl = useMemo(() => publicLogoUrl(clinic.partnerHospitalLogoPath), [clinic.partnerHospitalLogoPath]);

  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{`@page { size: A4 portrait; margin: 10mm; } @media print { .payslip + .payslip { break-before: page; } }`}</style>
      <div className={`no-print mx-auto flex max-w-3xl flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        <Link to="/workspace" className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}>← Back</Link>
        <h1 className="text-lg font-bold text-[var(--ink)]">My pay</h1>
        <button type="button" className={`${btnPrimary} ml-auto`} disabled={!data?.months.length} onClick={() => window.print()}>
          Print / Save PDF
        </button>
      </div>
      <div className="mx-auto max-w-3xl space-y-6 print:max-w-[190mm] print:space-y-0">
        {!data ? (
          <p className="p-4 text-sm text-[var(--muted)]">Loading…</p>
        ) : data.error ? (
          <div className="p-4"><ErrorNote message={data.error} /></div>
        ) : data.months.length === 0 ? (
          <p className="p-4 text-sm text-[var(--muted)]">
            Nothing to show yet. A month appears here once your clinic has locked it.
          </p>
        ) : (
          data.months.map((m) => (
            <Payslip key={`${m.year}-${m.month}`} clinic={clinic} row={m.row} planText={m.planText} payments={m.payments} year={m.year} month={m.month} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} />
          ))
        )}
      </div>
    </div>
  );
}
