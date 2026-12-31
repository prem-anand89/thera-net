import { formatAmount } from '@/domain/money';
import { btnPrimary, btnSecondary, Pill } from '@/components/ui';

/** What the save will record as received, in the words the visit itself will carry afterwards. */
export type SavePayment = {
  /** Received with this save, over every visit being saved. */
  receivedPaise: number;
  /** Left to collect. */
  duePaise: number;
  /** "UPI", or empty when it comes in several methods. */
  methodLabel: string;
};

export function savePaymentLabel(payment: SavePayment): { text: string; tone: 'green' | 'amber' } {
  if (payment.duePaise <= 0) return { text: ['Paid', payment.methodLabel].filter(Boolean).join(' · '), tone: 'green' };
  if (payment.receivedPaise <= 0) return { text: 'Pay later', tone: 'amber' };
  return { text: `${formatAmount(payment.duePaise)} due`, tone: 'amber' };
}

/**
 * The foot of Log visit, always in view on phones, iPads and computers: the total, how it will be recorded, and Save. The
 * form opens on "Paid in full", so what Save records has to be seen without scrolling to Payment.
 */
export function VisitSaveBar({
  totalPaise,
  serviceCount,
  visitCount = 1,
  payment,
  busy,
  onSave,
  onCancel,
}: {
  /** Over every visit being saved. */
  totalPaise: number;
  serviceCount: number;
  /** More than one with "Also on other dates". */
  visitCount?: number;
  /** Null when this save records no payment at all (a ward stay, or someone who cannot take one). */
  payment: SavePayment | null;
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const label = payment && totalPaise > 0 ? savePaymentLabel(payment) : null;
  const saveLabel = busy ? 'Saving…' : visitCount > 1 ? `Save ${visitCount} visits` : 'Save visit';
  return (
    <div
      data-testid="visit-save-bar"
      className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_8px_rgba(38,38,36,0.06)]"
    >
      <div className="mx-auto flex max-w-5xl items-center gap-2.5 px-4 py-2.5">
        {serviceCount === 0 ? (
          <span className="text-sm text-[var(--muted)]">Choose a service to save</span>
        ) : (
          <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="font-num text-xl font-bold tabular-nums text-[var(--ink)]">{formatAmount(totalPaise)}</span>
            {label ? <Pill tone={label.tone}>{label.text}</Pill> : totalPaise === 0 ? <Pill tone="slate">No charge</Pill> : null}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2.5">
          <button type="button" className={`${btnSecondary} hidden sm:block`} disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            title="Save visit (⌘ + Enter)"
            className={`${btnPrimary} whitespace-nowrap px-5`}
            disabled={busy || serviceCount === 0}
            onClick={onSave}
          >
            {saveLabel}
          </button>
        </span>
      </div>
    </div>
  );
}
