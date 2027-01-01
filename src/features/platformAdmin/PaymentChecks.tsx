import { useState } from 'react';
import { btnPrimary, btnSecondary, ConfirmDialog, ErrorNote } from '@/components/ui';
import { formatAmount } from '@/domain/money';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { ago } from './clinicStage';
import { platformAdminService, type PaymentCheck } from '@/services/platformAdminService';


const spaced = (reference: string) => reference.replace(/(\d{4})(?=\d)/g, '$1 ');

/** Clinics that pressed "I have paid", each with the owner's two answers. Nothing when there are none. */
export function PaymentChecks({ checks, now, onAnswered, onOpen }: { checks: PaymentCheck[]; now: number; onAnswered: () => Promise<void>; onOpen?: (clinicId: string) => void }) {
  const [asking, setAsking] = useState<{ check: PaymentCheck; received: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer({ check, received }: { check: PaymentCheck; received: boolean }) {
    setAsking(null);
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await platformAdminService.answerCheck(check.id, received);
      await onAnswered();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (checks.length === 0) return null;
  return (
    <section aria-label="Payments to check" className="space-y-2">
      <ErrorNote message={error} />
      {checks.map((c) => (
        <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--amber)] bg-[var(--amber-light)] px-4 py-3 text-sm text-[var(--amber-strong)]">
          <div className="min-w-0">
            <p className="font-semibold break-words">
              {onOpen ? (
                <button type="button" className="text-left hover:text-[var(--teal)]" onClick={() => onOpen(c.clinicId)}>
                  {c.clinic}
                </button>
              ) : (
                c.clinic
              )}{' '}
              says it has paid {formatAmount(c.amountPaise)} {c.renewal ? 'to renew' : 'for'} {PLAN_TIER_LABELS[c.tier]}, {c.period === 'year' ? 'yearly' : 'monthly'}
            </p>
            <p>
              UPI reference <span className="font-num font-medium tabular-nums">{spaced(c.reference)}</span> · {ago(c.at, now)} · the plan is on while you check
            </p>
          </div>
          <span className="flex w-full gap-2 tab:w-auto">
            <button type="button" className={`${btnPrimary} flex-1 tab:flex-none`} disabled={busy} onClick={() => setAsking({ check: c, received: true })}>
              Received
            </button>
            <button type="button" className={`${btnSecondary} flex-1 whitespace-nowrap tab:flex-none`} disabled={busy} onClick={() => setAsking({ check: c, received: false })}>
              Not received
            </button>
          </span>
        </div>
      ))}
      <ConfirmDialog
        open={asking !== null}
        title={asking?.received ? `Received ${formatAmount(asking.check.amountPaise)}?` : 'Payment not received?'}
        message={
          !asking
            ? ''
            : asking.received
              ? `The payment from ${asking.check.clinic} is confirmed and the receipt is emailed. If another amount arrived, confirm it, then undo it on the clinic’s page and record what came.`
              : `${asking.check.clinic} goes back to the plan it had, and gets an email that you could not find the payment. None of its records are deleted.`
        }
        confirmLabel={asking?.received ? 'Received' : 'Not received'}
        onCancel={() => setAsking(null)}
        onConfirm={() => asking && void answer(asking)}
      />
    </section>
  );
}
