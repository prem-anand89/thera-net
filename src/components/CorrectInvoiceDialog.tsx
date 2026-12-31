import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { IssueInvoiceDialog } from '@/components/IssueInvoiceDialog';
import { EditVisitModal } from '@/features/visits/EditVisitModal';
import type { InvoicePrintBackTarget } from '@/app/router';
import type { Invoice } from '@/domain/types';
import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import { invoiceService, repos } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import { btnPrimary, btnSecondary, ErrorNote, Field, inputCls } from '@/components/ui';

/**
 * "Fix a wrong visit": the whole fix for a wrong date, therapist, note or a missed day, in one place. It voids the
 * invoice (the number stays in the series, marked VOID; money already received stays recorded), then lists the same
 * visits so each can be edited, and finally bills those visits again together on a new invoice. It only strings together
 * what already exists (void, edit a visit, give a bill); nothing here skips the server's rules.
 */
export function CorrectInvoiceDialog({
  invoice,
  receivedPaise,
  onClose,
  returnTo,
}: {
  invoice: Invoice;
  /** Money already recorded against this invoice's visits (stays recorded). */
  receivedPaise: number;
  onClose: () => void;
  returnTo: InvoicePrintBackTarget;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set once the invoice is void: the visits it carried, now editable.
  const [visitIds, setVisitIds] = useState<string[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [billing, setBilling] = useState(false);
  const dialogRef = useDialogBehavior<HTMLDivElement>(true, onClose, () => !busy && !editing && !billing);

  const state = useLiveQuery(async () => {
    if (!visitIds) return undefined;
    const visits = (await Promise.all(visitIds.map((id) => repos.visits.get(id)))).filter((v) => v && !v.deleted);
    const items = await repos.visitItems.listByVisitIds(visitIds);
    const pays = await Promise.all(visits.map((v) => repos.payments.listByVisit(v!.id)));
    const rows = visits.map((v, i) => ({
      visit: v!,
      label: [...new Set(items.filter((it) => it.visitId === v!.id && !it.deleted).map((it) => it.serviceName))].join(', '),
      paidPaise: pays[i].reduce((n, p) => n + p.amountPaise, 0),
    }));
    const billablePatientIds = [...new Set(rows.filter((r) => !r.visit.invoiceId).map((r) => r.visit.patientId))];
    const patientName =
      billablePatientIds.length === 1
        ? (await repos.patients.get(billablePatientIds[0]))?.name ?? invoice.patientSnapshot.name
        : null;
    return { rows, billablePatientIds, patientName };
  }, [visitIds?.join(',')]);

  async function voidAndCorrect() {
    setBusy(true);
    setError(null);
    try {
      // Read the visits first: once void they no longer point at this invoice.
      const carried = (await repos.visits.listByInvoiceId(invoice.id)).filter((v) => !v.deleted).map((v) => v.id);
      await invoiceService.voidInvoice(invoice.id, reason);
      setVisitIds(carried);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  // Billable again: still live, not on another invoice, and still belonging to one patient.
  const rows = state?.rows;
  const billable = (rows ?? []).filter((r) => !r.visit.invoiceId);
  const splitAcrossPatients = (state?.billablePatientIds.length ?? 0) > 1;
  const canBillTogether = billable.length > 0 && !splitAcrossPatients;
  const allPaid = billable.every((r) => r.paidPaise >= r.visit.actualBillPaise);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[var(--ink)]/40 sm:items-center sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="correct-invoice-title"
        className="max-h-[92dvh] w-full sm:max-w-lg space-y-4 overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] p-4 sm:p-5 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {visitIds === null ? (
          <>
            <h2 id="correct-invoice-title" className="text-sm font-semibold text-[var(--ink)]">
              Fix a wrong visit on {invoice.invoiceNo}
            </h2>
            <p className="text-sm text-[var(--ink)]">Use this when a date, the therapist, a note or a day is wrong or missing. It takes three steps:</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-[var(--ink)]">
              <li>This invoice is voided. It keeps its number, marked VOID, and can't be undone.</li>
              <li>You fix the visits (date, therapist, note, services, or add a missed day from the visit list).</li>
              <li>You give one new bill for those visits.</li>
            </ol>
            {receivedPaise > 0 && (
              <p className="text-xs text-[var(--muted)]">The {formatAmount(receivedPaise)} already received stays recorded against the visits. Nothing is refunded or lost.</p>
            )}
            <Field label="Reason (kept on the record)">
              <textarea className={inputCls} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Wrong dates" autoFocus />
            </Field>
            <ErrorNote message={error} />
            <div className="flex justify-end gap-2">
              <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>Keep invoice</button>
              <button
                type="button"
                className="min-h-11 rounded-lg bg-[var(--rust)] px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                disabled={busy || !reason.trim()}
                onClick={() => void voidAndCorrect()}
              >
                {busy ? 'Voiding…' : 'Void and correct'}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="correct-invoice-title" className="text-sm font-semibold text-[var(--ink)]">
              {invoice.invoiceNo} is void. Fix the visits, then bill them again.
            </h2>
            {rows === undefined ? (
              <p className="text-sm text-[var(--muted)]">Loading…</p>
            ) : (
              <ul className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)]" data-testid="correct-visits">
                {rows.map((r) => (
                  <li key={r.visit.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 break-words">
                      {formatDateDMY(r.visit.visitDate)}
                      {r.label && <span className="text-[var(--muted)]"> · {r.label}</span>}
                    </span>
                    <span className="font-num shrink-0">{formatAmount(r.visit.actualBillPaise)}</span>
                    <button
                      type="button"
                      className="min-h-11 shrink-0 px-2 text-xs font-medium text-[var(--teal)] hover:underline"
                      onClick={() => {
                        setError(null);
                        setEditing(r.visit.id);
                      }}
                    >
                      Edit
                    </button>
                  </li>
                ))}
                {rows.length === 0 && <li className="px-3 py-2 text-sm text-[var(--muted)]">No visits left to bill.</li>}
              </ul>
            )}
            {splitAcrossPatients && (
              <p className="text-xs text-[var(--rust)]" role="status">
                These visits now belong to different patients, so they cannot be billed together on one invoice. Bill each patient separately from their visit list.
              </p>
            )}
            <p className="text-xs text-[var(--muted)]">
              To add a missed day: close this, log the day in New Visit (same patient and place). Its Give bill then offers all of the patient's unbilled visits, these ones included.
            </p>
            <ErrorNote message={error} />
            <div className="flex justify-end gap-2">
              <button type="button" className={btnSecondary} onClick={onClose}>Close</button>
              <button type="button" className={btnPrimary} disabled={!canBillTogether} onClick={() => setBilling(true)}>
                Bill these visits again
              </button>
            </div>
          </>
        )}
      </div>

      {editing && <EditVisitModal visitId={editing} onClose={() => setEditing(null)} setError={setError} />}
      {billing && canBillTogether && (
        <IssueInvoiceDialog
          clinicId={invoice.clinicId}
          target={{
            visitId: billable[0].visit.id,
            visitIds: billable.map((r) => r.visit.id),
            patientId: billable[0].visit.patientId,
            patientLabel: state?.patientName ?? invoice.patientSnapshot.name,
            serviceLabel: `${billable.length} visit${billable.length === 1 ? '' : 's'}`,
            isPackage: false,
            alreadyCollected: allPaid,
          }}
          onClose={() => setBilling(false)}
          returnTo={returnTo}
        />
      )}
    </div>
  );
}
