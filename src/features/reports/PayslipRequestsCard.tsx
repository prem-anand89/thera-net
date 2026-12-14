import { useCallback, useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { therapistPayService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { monthName } from '@/domain/fiscalYear';
import type { PayslipRequest } from '@/domain/payAdjustments';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote, inputCls, pillSmAccent, pillSmNeutral, pillSmPrimary } from '@/components/ui';

/**
 * Payouts › Therapist pay: the payslips therapists have asked for (payslip_requests). Issuing opens that month's slip
 * on the therapist's "My payslips" page (drawn from the locked month, no stored PDF); declining can carry a short note.
 * Shows nothing when there is no pending request. Admin only: the server refuses anyone else.
 */
export function PayslipRequestsCard() {
  const clinic = useClinic();
  const [requests, setRequests] = useState<PayslipRequest[]>([]);
  const [declining, setDeclining] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRequests(await therapistPayService.payslipRequests(clinic.id));
    } catch {
      setRequests([]); // the pay screen itself reports a connection problem
    }
  }, [clinic.id]);
  useEffect(() => {
    void load();
    // A request can arrive while this screen is open (the push opens the app here): look again when it comes back into view.
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [load]);

  async function decide(id: string, issue: boolean) {
    setBusy(id);
    setError(null);
    try {
      await therapistPayService.decidePayslipRequest(id, issue, issue ? undefined : note.trim() || undefined);
      setDeclining(null);
      setNote('');
      await load();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(null);
    }
  }

  if (requests.length === 0) return null;
  return (
    <section data-testid="payslip-requests" className="mt-3 rounded-xl border border-[var(--amber)] bg-[var(--amber-light)] p-3">
      <h3 className="text-sm font-semibold">Payslip requests ({requests.length})</h3>
      <ul className="mt-2 space-y-2">
        {requests.map((r) => (
          <li key={r.id} className="rounded-lg bg-[var(--surface)] p-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-sm">
                <span className="font-medium">{r.therapistName}</span> · {monthName(r.month)} {r.year}
              </p>
              <Link to="/insights/payslip-print" search={{ year: r.year, month: r.month, therapistId: r.therapistId }} className={pillSmAccent}>
                Preview
              </Link>
              <button type="button" className={pillSmPrimary} disabled={busy === r.id} onClick={() => void decide(r.id, true)}>
                Issue
              </button>
              <button type="button" className={pillSmNeutral} disabled={busy === r.id} onClick={() => setDeclining(declining === r.id ? null : r.id)}>
                Decline
              </button>
            </div>
            {declining === r.id && (
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  className={`${inputCls} min-w-0 flex-1`}
                  aria-label="Reason for declining (optional)"
                  placeholder="Reason (optional)"
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <button type="button" className={pillSmPrimary} disabled={busy === r.id} onClick={() => void decide(r.id, false)}>
                  Confirm decline
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <ErrorNote message={error} />
    </section>
  );
}
