import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { therapistPayService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { publicLogoUrl } from '@/lib/supabase';
import { toFriendlyMessage } from '@/lib/errors';
import { monthName } from '@/domain/fiscalYear';
import type { MyPayslipMonth } from '@/domain/payAdjustments';
import { btnPrimary, btnSecondary, ErrorNote, pillSmPrimary } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { Payslip } from '@/features/reports/PayslipView';

type Issued = Awaited<ReturnType<typeof therapistPayService.myPay>>;

const STATUS_TEXT: Record<MyPayslipMonth['status'], string> = {
  none: 'Not requested',
  pending: 'Requested, waiting for your clinic',
  issued: 'Issued',
  declined: 'Declined',
};

/**
 * "My payslips": each locked month of the signed-in login, with a Request button. Once the clinic admin issues a month,
 * its payslip appears here to print or save as PDF. The server (`list_my_payslips`, `list_my_pay`) works out whose pay
 * this is from the login and returns payslip figures only for issued months. Needs a connection, like all pay data.
 */
export function MyPayPage() {
  const clinic = useClinic();
  const [data, setData] = useState<{ months: MyPayslipMonth[]; issued: Issued; error: string | null } | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [months, issued] = await Promise.all([therapistPayService.myPayslips(clinic.id), therapistPayService.myPay(clinic.id)]);
      setData({ months, issued, error: null });
    } catch (e) {
      setData({ months: [], issued: [], error: toFriendlyMessage(e) });
    }
  }, [clinic.id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function request(m: MyPayslipMonth) {
    const key = `${m.year}-${m.month}`;
    setBusy(key);
    setError(null);
    try {
      await therapistPayService.requestPayslip(clinic.id, m.year, m.month);
      await load();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const logoUrl = useMemo(() => publicLogoUrl(clinic.logoPath), [clinic.logoPath]);
  const partnerLogoUrl = useMemo(() => publicLogoUrl(clinic.partnerHospitalLogoPath), [clinic.partnerHospitalLogoPath]);
  const hasIssued = (data?.issued.length ?? 0) > 0;

  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{`@page { size: A4 portrait; margin: 10mm; } @media print { .payslip + .payslip { break-before: page; } }`}</style>
      <div className={`no-print mx-auto flex max-w-3xl flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        <Link to="/workspace" className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}>← Back</Link>
        <h1 className="text-lg font-bold text-[var(--ink)]">My payslips</h1>
        <button type="button" className={`${btnPrimary} ml-auto`} disabled={!hasIssued} onClick={() => window.print()}>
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
            Nothing to show yet. A month appears here once your clinic has locked it. Then you can ask for its payslip.
          </p>
        ) : (
          <>
            <ul className="no-print mx-3 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]" data-testid="payslip-months">
              {data.months.map((m) => (
                <li key={`${m.year}-${m.month}`} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{monthName(m.month)} {m.year}</p>
                    <p className="text-xs text-[var(--muted)]">
                      {STATUS_TEXT[m.status]}
                      {m.status === 'declined' && m.declineNote ? `: ${m.declineNote}` : ''}
                    </p>
                  </div>
                  {(m.status === 'none' || m.status === 'declined') && (
                    <button type="button" className={pillSmPrimary} disabled={busy === `${m.year}-${m.month}`} onClick={() => void request(m)}>
                      {m.status === 'declined' ? 'Ask again' : 'Request payslip'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {error && <div className="no-print px-3"><ErrorNote message={error} /></div>}
            {data.issued.map((m) => (
              <Payslip key={`${m.year}-${m.month}`} clinic={clinic} row={m.row} planText={m.planText} payments={m.payments} year={m.year} month={m.month} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} />
            ))}
          </>
        )}
      </div>
    </div>
  );
}
