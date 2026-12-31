import { Link } from '@tanstack/react-router';
import type { InvoicePrintBackTarget } from '@/app/router';
import { btnPrimary, btnSecondary } from '@/components/ui';
import { useBill } from './useBill';
import { useSendBill } from './useSendBill';

/** What to do with a bill that was just given: send it, look at it or print it, or be done. */
export function BillReadyActions({
  invoiceId,
  returnTo,
  doneLabel = 'Done',
  onDone,
}: {
  invoiceId: string;
  returnTo: InvoicePrintBackTarget;
  doneLabel?: string;
  onDone: () => void;
}) {
  const bill = useBill(invoiceId);
  const { canSend, sending, sent, send, phoneSheet, hasPhone } = useSendBill(bill, { prepare: true });
  return (
    <div className="space-y-2">
      <button type="button" className={`${btnPrimary} w-full`} disabled={!canSend || sending} onClick={() => void send()}>
        {sending ? 'Opening WhatsApp…' : sent ? 'Send on WhatsApp again' : 'Send on WhatsApp'}
      </button>
      {bill.ready && !hasPhone && <p className="text-xs text-[var(--muted)]">No phone number on file. You can add it when you send.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Link to="/invoices/$invoiceId/print" params={{ invoiceId }} search={{ from: returnTo }} className={`${btnSecondary} text-center`}>
          View or print
        </Link>
        <button type="button" className={btnSecondary} onClick={onDone}>
          {doneLabel}
        </button>
      </div>
      {phoneSheet}
    </div>
  );
}
