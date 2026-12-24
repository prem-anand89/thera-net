import { Button } from '@/components/Button';
import { inputCls } from '@/components/ui';
import { currencySymbol, formatAmount, paiseToRupees, type Paise } from '@/domain/money';
import { paymentReferenceField } from '@/domain/paymentMethods';
import { splitTotals, type SplitMethod, type SplitRow } from '@/domain/splitPayment';

const link = 'min-h-9 text-xs font-medium text-[var(--teal)] hover:underline disabled:opacity-50';

/** Amount and method per part. With two rows, typing the first fills an untouched second with the rest of the bill. */
export function SplitPaymentFields({
  rows,
  onChange,
  onClose,
  options,
  billPaise,
  disabled,
}: {
  rows: SplitRow[];
  onChange: (rows: SplitRow[]) => void;
  onClose: () => void;
  options: { value: SplitMethod; label: string }[];
  billPaise: Paise;
  disabled?: boolean;
}) {
  const { totalPaise, duePaise } = splitTotals(rows, billPaise);
  const over = totalPaise > billPaise;
  const patch = (i: number, p: Partial<SplitRow>) => onChange(rows.map((r, idx) => (idx === i ? { ...r, ...p } : r)));

  function setAmount(i: number, amountRupees: string) {
    const next = rows.map((r, idx) => (idx === i ? { ...r, amountRupees } : r));
    if (rows.length === 2 && i === 0) {
      const restBefore = splitTotals([rows[0]], billPaise).duePaise;
      const second = rows[1].amountRupees;
      // Only ever overwrite the figure this field filled in itself.
      if (second === '' || second === String(paiseToRupees(restBefore))) {
        const rest = splitTotals([next[0]], billPaise).duePaise;
        next[1] = { ...next[1], amountRupees: amountRupees.trim() && rest > 0 ? String(paiseToRupees(rest)) : '' };
      }
    }
    onChange(next);
  }

  return (
    <div className="space-y-2" data-testid="split-payment">
      {rows.map((r, i) => {
        const ref = r.method === 'advance' ? null : paymentReferenceField(r.method);
        return (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              aria-label={`Amount ${i + 1}`}
              placeholder={`${currencySymbol()} amount`}
              className={`${inputCls} !w-28`}
              value={r.amountRupees}
              disabled={disabled}
              onChange={(e) => setAmount(i, e.target.value)}
            />
            <select
              aria-label={`Method ${i + 1}`}
              className={`${inputCls} !w-auto min-w-0 flex-1 sm:flex-none`}
              value={r.method}
              disabled={disabled}
              onChange={(e) => patch(i, { method: e.target.value as SplitMethod })}
            >
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {rows.length > 1 && (
              <Button type="button" aria-label={`Remove payment ${i + 1}`} className={link} disabled={disabled} onClick={() => onChange(rows.filter((_, idx) => idx !== i))}>
                Remove
              </Button>
            )}
            {ref && (
              <input
                aria-label={`Reference ${i + 1}`}
                placeholder={ref.label}
                className={`${inputCls} w-full sm:min-w-[14rem] sm:flex-1`}
                value={r.reference}
                disabled={disabled}
                onChange={(e) => patch(i, { reference: e.target.value })}
              />
            )}
          </div>
        );
      })}
      <p role="status" className={`text-xs ${over ? 'text-[var(--rust)]' : 'text-[var(--muted)]'}`}>
        {formatAmount(totalPaise)} of {formatAmount(billPaise)}
        {over
          ? ` · ${formatAmount(totalPaise - billPaise)} too much`
          : duePaise > 0
            ? ` · ${formatAmount(duePaise)} stays due`
            : ' · paid in full'}
      </p>
      <div className="flex flex-wrap gap-4">
        <Button type="button" className={link} disabled={disabled} onClick={() => onChange([...rows, { method: options.find((o) => !rows.some((r) => r.method === o.value))?.value ?? 'cash', amountRupees: '', reference: '' }])}>
          + Add another method
        </Button>
        <Button type="button" className={link} disabled={disabled} onClick={onClose}>
          Use one method
        </Button>
      </div>
    </div>
  );
}
