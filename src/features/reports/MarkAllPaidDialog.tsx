import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { btnPrimary, btnSecondary, ErrorNote, Field, inputCls } from '@/components/ui';
import { clinicToday, isGstIndia } from '@/domain/clinicRegion';
import { monthName, type FyMonth } from '@/domain/fiscalYear';
import { formatAmount, type Paise } from '@/domain/money';
import { PAY_METHOD_LABELS, payMethodsFor } from '@/domain/payAdjustments';
import type { PayMethod } from '@/domain/types';
import { toFriendlyMessage } from '@/lib/errors';
import { therapistPayService } from '@/services';
import { useInFlight } from './useInFlight';

export interface UnpaidTherapist {
  therapistId: string;
  name: string;
  duePaise: number;
}

/**
 * Confirmation dialog for marking every unpaid therapist on a locked month as paid in full in one go.
 * Records one payment per unpaid therapist via `therapistPayService.addPayment`, guarded against double submits.
 */
export function MarkAllPaidDialog({
  clinicId,
  month,
  unpaid,
  onClose,
  onSaved,
}: {
  clinicId: string;
  month: FyMonth;
  unpaid: UnpaidTherapist[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const clinic = useClinic();
  const india = isGstIndia(clinic);
  const [date, setDate] = useState(() => clinicToday(clinic));
  const [method, setMethod] = useState<PayMethod | ''>('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useInFlight();
  const dialogRef = useDialogBehavior<HTMLDivElement>(true, onClose, () => !busy);

  const totalPaise = unpaid.reduce((sum, r) => sum + r.duePaise, 0) as Paise;
  const label = `${monthName(month.month)} ${month.year}`;

  const submit = () =>
    run(async () => {
      setError(null);
      let recorded = 0;
      try {
        for (const r of unpaid) {
          await therapistPayService.addPayment(clinicId, r.therapistId, month.year, month.month, {
            amountPaise: r.duePaise as Paise,
            paidDate: date || null,
            notes: null,
            method: method || null,
            reference: reference.trim() || null,
          });
          recorded += 1;
        }
        onSaved();
        onClose();
      } catch (e) {
        if (recorded > 0) onSaved();
        const prefix = recorded > 0 ? `Recorded ${recorded} of ${unpaid.length} payments before an error: ` : '';
        setError(`${prefix}${toFriendlyMessage(e)}`);
      }
    });

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[var(--ink)]/40 sm:items-center sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mark-all-paid-title"
        className="max-h-[92dvh] w-full sm:max-w-md space-y-4 overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] p-4 sm:p-5 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div>
          <h2 id="mark-all-paid-title" className="text-sm font-semibold text-[var(--ink)]">
            Mark all paid — {label}
          </h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Record full balance payments for{' '}
            <span className="font-medium text-[var(--ink)]">
              {unpaid.length} {unpaid.length === 1 ? 'therapist' : 'therapists'}
            </span>{' '}
            totalling{' '}
            <span className="font-num font-semibold text-[var(--ink)]">{formatAmount(totalPaise)}</span>.
          </p>
        </div>

        <ul className="max-h-40 divide-y divide-[var(--border)] overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--paper)] text-sm">
          {unpaid.map((r) => (
            <li key={r.therapistId} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="truncate text-[var(--ink)]">{r.name}</span>
              <span className="font-num shrink-0 font-medium text-[var(--ink)]">{formatAmount(r.duePaise as Paise)}</span>
            </li>
          ))}
        </ul>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Paid on">
            <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} disabled={busy} />
          </Field>
          <Field label="Method (optional)">
            <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as PayMethod | '')} disabled={busy}>
              <option value="">—</option>
              {payMethodsFor(india).map((m) => (
                <option key={m} value={m}>
                  {PAY_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Reference (optional)">
              <input
                type="text"
                className={inputCls}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Transaction or batch reference"
                disabled={busy}
              />
            </Field>
          </div>
        </div>

        <ErrorNote message={error} />

        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void submit()} disabled={busy || unpaid.length === 0}>
            {busy ? 'Recording…' : 'Mark all paid'}
          </button>
        </div>
      </div>
    </div>
  );
}
