import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { therapistPayService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { publicLogoUrl } from '@/lib/supabase';
import { toFriendlyMessage } from '@/lib/errors';
import type { MyPayslipMonth } from '@/domain/payAdjustments';
import { formatAmount, type Paise } from '@/domain/money';
import { formatDateDMY, monthName } from '@/domain/fiscalYear';
import { PAY_METHOD_LABELS } from '@/domain/payAdjustments';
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
                      {m.status === 'issued' && m.revisedAt ? ` · revised ${formatDateDMY(m.revisedAt.slice(0, 10))}` : ''}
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
            {data.issued.map((m) => {
              const paid = m.payments.reduce((n, p) => n + p.amountPaise, 0);
              const balance = m.row.totalPaise - paid;
              return (
                <div key={`${m.year}-${m.month}`}>
                  <Payslip clinic={clinic} row={m.row} planText={m.planText} year={m.year} month={m.month} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} />
                  <section className="no-print mx-3 mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3" aria-label={`Payments for ${monthName(m.month)} ${m.year}`}>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Payments received · {monthName(m.month)} {m.year}</h3>
                    {m.payments.length === 0 ? (
                      <p className="mt-1 text-sm text-[var(--muted)]">No payment recorded yet.</p>
                    ) : (
                      <ul className="mt-1 divide-y divide-[var(--border)] text-sm">
                        {m.payments.map((p) => (
                          <li key={p.id} className="flex justify-between gap-3 py-1.5">
                            <span>
                              {p.paidDate ? formatDateDMY(p.paidDate) : 'Date not recorded'}
                              {p.method && <span className="text-[var(--muted)]"> · {PAY_METHOD_LABELS[p.method]}</span>}
                              {p.reference && <span className="text-[var(--muted)]"> · {p.reference}</span>}
                            </span>
                            <span className="font-num">{formatAmount(p.amountPaise)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className={`mt-2 flex justify-between text-sm font-semibold ${balance > 0 ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>
                      <span>{balance > 0 ? 'Balance to pay' : balance < 0 ? 'Paid more than net pay by' : 'Paid in full'}</span>
                      <span className="font-num">{formatAmount(Math.abs(balance) as Paise)}</span>
                    </p>
                  </section>
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
