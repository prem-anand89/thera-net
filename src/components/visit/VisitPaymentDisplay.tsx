import { Link } from '@tanstack/react-router';
import { Pill, pillSmDue, pillSmOverdue } from '@/components/ui';
import { formatAmount } from '@/domain/money';
import type { PaymentBadgeKind } from '@/domain/paymentState';
import { hasDue, isPackageContinuation, paymentActions, paymentBadge } from '@/domain/paymentState';
import { useClinic } from '@/app/clinicContext';
import { isFullyPartnerCollected, paymentMethodLabel } from '@/domain/paymentMethods';
import type { VisitCardData } from './types';

/** The pill for a visit whose whole bill the partner collected: slate, so it never reads as cash in hand. */
export function PartnerCollectedPill() {
  const clinic = useClinic();
  return (
    <Pill tone="slate">
      <span className="whitespace-nowrap" title="The partner took this payment at its counter">
        {paymentMethodLabel('partner', clinic)}
      </span>
    </Pill>
  );
}

/**
 * Pill/button color per `paymentBadge()` kind (Billing & Notes Rebuild
 * Phase 1, D2) — re-keyed from the raw 6-state `VisitPaymentState` to the
 * 4-state display collapse, since "Due" and "Overdue" need visually
 * distinct tones and the raw state alone can't tell them apart (that's
 * `paymentBadge`'s job, using visitDate/issuedAt age). Label is computed
 * by `paymentBadge` itself, not stored here.
 */
export const PAYMENT_CHIP: Record<
  PaymentBadgeKind,
  { tone: 'green' | 'amber' | 'rust' | 'slate' }
> = {
  paid: { tone: 'green' },
  overpaid: { tone: 'amber' },
  partial: { tone: 'amber' },
  due: { tone: 'amber' },
  overdue: { tone: 'rust' },
  none: { tone: 'slate' },
};

/**
 * Payment-status chip/action + invoiced lock marker — the table's status
 * cell (Bill is already its own column, so no amount here). Was also
 * nominally "shared" with the card's vertical stack per its old doc
 * comment, but confirmed that never actually happened — `SharedVisitCard`
 * has always had its own independent inline block; this function has
 * exactly one caller, `VisitTable`'s status cell.
 *
 * Billing & Notes Rebuild Phase 1, 1.1/1.2: the passive status Pill is
 * *replaced* by a filled `Collect ₹X` button whenever `take_payment` is
 * available — not shown alongside it. `issue_invoice` moved entirely into
 * `RowActionsMenu`'s kebab (see that component), so this no longer takes
 * an `onInvoice` prop; the non-`compact` rendering (dead — no caller ever
 * passed `compact={false}`) is gone along with the prop itself.
 */
export function PaymentStatusDisplay({
  data,
  onTakePayment,
  canInvoice,
  canCollect = canInvoice,
}: {
  data: VisitCardData;
  onTakePayment?: () => void;
  canInvoice: boolean;
  /** Recording a payment against the visit. Wider than `canInvoice`: a plan without invoicing still collects. */
  canCollect?: boolean;
}) {
  const isInpatient = Boolean(data.inpatientBilling);
  const effectiveCanCollect = !isInpatient && (data.canCollect ?? canCollect);
  const actions = effectiveCanCollect ? paymentActions(data.paymentState) : [];
  const badge = paymentBadge({
    state: data.paymentState,
    billPaise: data.billPaise,
    collectedPaise: data.collectedPaise,
    visitDate: data.visitDate,
    issuedAt: data.issuedAt,
    isPackageSession: isPackageContinuation(data.sessionIndex, data.packageTotal),
  });
  const showCollect = effectiveCanCollect && actions.includes('take_payment');

  // Billing fields freeze the moment a visit is invoiced (see
  // EditVisitModal's `frozen` check), independent of whether it's since
  // been collected — but only 'outstanding'/'partially_collected' chips
  // read ambiguously about that ("Due"/"Partial" say nothing about billing
  // being locked). 'paid' already says "Invoiced" in its own label.
  const billingLocked = Boolean(data.invoiceId) && data.paymentState !== 'paid';

  const hasSecondaryRow =
    (!isInpatient && !canCollect && paymentActions(data.paymentState).length > 0) ||
    data.packageInvoicePending ||
    Boolean(data.invoiceId && data.invoiceNo);

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-1">
        {billingLocked && (
          <span className="text-[10px]" title="Billing locked — this visit is invoiced">
            🔒
          </span>
        )}
        {showCollect ? (
          <button
            type="button"
            className={badge.kind === 'overdue' ? pillSmOverdue : pillSmDue}
            onClick={onTakePayment}
            title={badge.title}
          >
            Collect {formatAmount(data.billPaise - data.collectedPaise)}
          </button>
        ) : data.inpatientBilling === 'partner_billed' ? (
          <Pill tone="slate">
            <span className="whitespace-nowrap" title="Logged for hospital / partner billing">
              Logged
            </span>
          </Pill>
        ) : data.inpatientBilling === 'stay_bill' && !data.invoiceId ? (
          <Pill tone="slate">
            <span className="whitespace-nowrap" title="Included on the inpatient stay / discharge bill">
              IP Bill
            </span>
          </Pill>
        ) : badge.kind === 'paid' && isFullyPartnerCollected(data.billPaise, data.partnerCollectedPaise) ? (
          <PartnerCollectedPill />
        ) : (
          <Pill tone={PAYMENT_CHIP[badge.kind].tone}>
            <span className="whitespace-nowrap" title={badge.title}>
              {badge.label}
            </span>
          </Pill>
        )}
      </div>
      {hasSecondaryRow && (
        <div className="flex flex-wrap items-center gap-1">
          {!canCollect && paymentActions(data.paymentState).length > 0 && (
            <Pill tone="slate">
              <span className="whitespace-nowrap">Ask billing</span>
            </Pill>
          )}
          <VisitBillLink data={data} />
          {data.packageInvoicePending && (
            <Pill tone="amber">
              <span
                className="whitespace-nowrap"
                title="This session isn't on the package's invoice yet — amend the invoice to include it."
              >
                Not invoiced
              </span>
            </Pill>
          )}
        </div>
      )}
      <PaymentNote data={data} />
    </div>
  );
}

/** "Will pay next Monday", for as long as the visit owes something. */
export function PaymentNote({ data }: { data: VisitCardData }) {
  const note = data.paymentNote?.trim();
  if (!note || data.inpatientBilling || !hasDue(data.paymentState)) return null;
  return (
    <p className="max-w-[14rem] break-words text-[11px] text-[var(--muted)]" data-testid="payment-note">
      Payment note: {note}
    </p>
  );
}

/** The visit's bill number as a link that opens the bill (Back returns to this patient's Invoices tab). Nothing without a number. */
export function VisitBillLink({ data }: { data: VisitCardData }) {
  if (!data.invoiceId || !data.invoiceNo) return null;
  return (
    <Link
      to="/invoices/$invoiceId/print"
      params={{ invoiceId: data.invoiceId }}
      search={{ from: '/patients', patient: data.patientId }}
      className="whitespace-nowrap text-[10px] font-medium text-[var(--teal)] hover:underline"
      title="Open the bill"
    >
      {data.invoiceNo}
    </Link>
  );
}
