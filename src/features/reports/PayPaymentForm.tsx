import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { formatAmount, type Paise } from '@/domain/money';
import type { FyMonth } from '@/domain/fiscalYear';
import { PAY_METHOD_LABELS, payMethodsFor } from '@/domain/payAdjustments';
import type { PayMethod, TherapistPayPayment } from '@/domain/types';
import { clinicToday, isGstIndia } from '@/domain/clinicRegion';
import { therapistPayService } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import { btnPrimary, btnSecondary, ErrorNote, Field, inputCls, RupeeInput } from '@/components/ui';
import { useInFlight } from './useInFlight';

/**
 * Records a payment against a therapist's month, or corrects one (`existing`). "Pay balance" fills in what is still
 * owed so the admin does not retype it; the method and reference let the month be matched to a bank statement.
 */
export function PayPaymentForm({
  clinicId, therapistId, month, duePaise, existing, onDone, onSaved,
}: {
  clinicId: string; therapistId: string; month: FyMonth; duePaise: number; existing?: TherapistPayPayment; onDone: () => void; onSaved: () => void;
}) {
  const clinic = useClinic();
  const india = isGstIndia(clinic);
  const [amount, setAmount] = useState<Paise | null>(existing?.amountPaise ?? (duePaise > 0 ? (duePaise as Paise) : null));
  const [date, setDate] = useState(existing ? (existing.paidDate ?? '') : clinicToday(clinic));
  const [method, setMethod] = useState<PayMethod | ''>(existing?.method ?? '');
  const [reference, setReference] = useState(existing?.reference ?? '');
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useInFlight();
  const submit = () => run(submitNow);
  async function submitNow() {
    setError(null);
    try {
      if (existing) {
        await therapistPayService.editPayment(existing, { amountPaise: (amount ?? 0) as Paise, paidDate: date || null, method: method || null, reference: reference || null });
      } else {
        await therapistPayService.addPayment(clinicId, therapistId, month.year, month.month, {
          amountPaise: (amount ?? 0) as Paise, paidDate: date || null, notes: null, method: method || null, reference: reference || null,
        });
      }
      onSaved();
      onDone();
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }
  return (
    <div className="mt-2 rounded-md bg-[var(--paper)] p-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount paid">
          <RupeeInput valuePaise={amount} onChange={setAmount} />
          {duePaise > 0 && !existing && (
            <button type="button" className="mt-1 text-xs font-medium text-[var(--teal)] hover:underline" onClick={() => setAmount(duePaise as Paise)}>
              Pay balance {formatAmount(duePaise as Paise)}
            </button>
          )}
        </Field>
        <Field label="Paid on"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Method (optional)">
          <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as PayMethod | '')}>
            <option value="">—</option>
            {payMethodsFor(india).map((m) => <option key={m} value={m}>{PAY_METHOD_LABELS[m]}</option>)}
          </select>
        </Field>
        <Field label="Reference (optional)"><input className={inputCls} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Transaction or cheque no." /></Field>
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" className={btnPrimary} onClick={() => void submit()} disabled={busy}>{existing ? 'Save payment' : 'Add payment'}</button>
        <button type="button" className={btnSecondary} onClick={onDone}>Cancel</button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}
