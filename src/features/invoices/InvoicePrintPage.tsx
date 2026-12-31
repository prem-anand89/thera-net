import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import type { InvoicePrintBackTarget } from '@/app/router';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { formatDateDMY } from '@/domain/fiscalYear';
import { hasHospitalSlip } from '@/domain/hospitalSlip';
import { btnPrimary, btnSecondary, KebabMenu } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_EARLY_RETURN_SAFE, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { AmendInvoiceDialog } from '@/components/AmendInvoiceDialog';
import { VoidInvoiceDialog } from '@/components/VoidInvoiceDialog';
import { CorrectInvoiceDialog } from '@/components/CorrectInvoiceDialog';
import { EditInvoiceDetailsDialog } from '@/components/EditInvoiceDetailsDialog';
import { openWhatsAppWithText } from '@/lib/pdfShare';
import { BillDocument } from './BillDocument';
import { useBill } from './useBill';
import { useSendBill } from './useSendBill';
import { ShareBillDialog } from './ShareBillDialog';
import { useBillShare } from './useBillShare';

/** Non-printing prompt above the bill when the clinic has not entered an address yet. */
export function MissingClinicAddressNotice({
  address,
  canEditSettings = true,
}: {
  address: string | null | undefined;
  /** Only people who can open Settings see the link; for anyone else it would lead nowhere. */
  canEditSettings?: boolean;
}) {
  if (!canEditSettings || (address ?? '').trim()) return null;
  return (
    <div className="no-print print:hidden mx-auto max-w-3xl px-4 pb-2">
      <Link
        to="/settings"
        search={{ tab: 'general' }}
        className="inline-flex items-center text-xs font-medium text-[var(--teal)] hover:underline"
      >
        Add your clinic address and logo so they appear on bills →
      </Link>
    </div>
  );
}

export function InvoicePrintPage() {
  const clinic = useClinic();
  const { canBill, canEditSettings, invoicingOnPlan, entitlementsLoading, role } = usePermissions();
  // Voiding is admin / front desk only on the server (void_invoice()), whatever
  // invoicing access says; a therapist can issue and amend but not void.
  const canVoid = canBill && (role === 'admin' || role === 'front_desk');
  const { invoiceId } = useParams({ strict: false }) as { invoiceId: string };
  const { from: backTo, tab: backTab, patient: backPatient } = useSearch({ strict: false }) as {
    from?: InvoicePrintBackTarget;
    tab?: 'invoices';
    patient?: string;
  };
  const bill = useBill(invoiceId);
  const { invoice, invoicePayment, balance, supersededBy, supersedes, isVoid, view, ready, shareSummary, patientPhone } = bill;
  const sendBill = useSendBill(bill);

  const [paper, setPaper] = useState<'A4' | 'A5'>('A4');
  const [amending, setAmending] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  // "Save as PDF" in the browser's print dialog names the file after
  // document.title, which is otherwise stuck on the app-wide "TheraNet" — useless for a document staff hand to a patient
  // or file with a claim. Restored on unmount so navigating away doesn't
  // leave the browser tab mistitled.
  useEffect(() => {
    if (!invoice) return;
    const previousTitle = document.title;
    document.title = `${invoice.patientSnapshot.name} - ${invoice.patientSnapshot.mrno}`;
    return () => {
      document.title = previousTitle;
    };
  }, [invoice]);

  // Anything printed on the bill is in this key, so a PDF prepared earlier is never sent after one of them changes.
  const billShare = useBillShare({
    contentRef,
    fileName: `${(invoice?.invoiceNo ?? 'bill').replace(/\//g, '-')}.pdf`,
    title: `Bill ${invoice?.invoiceNo ?? ''}`,
    paper,
    ready,
    freshnessKey: JSON.stringify([view, paper]),
  });

  if (!invoice || !view) {
    return (
      <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>Invoice not found (or not yet synced).</div>
    );
  }

  /** Neither voided nor replaced: the bill the patient holds. */
  const current = !isVoid && !supersededBy;
  const changes = [
    { label: 'Edit insurance details', hint: 'Diagnosis, doctor, place or treatment. The bill number stays.', open: () => setEditingDetails(true) },
    { label: 'Add a missed visit', hint: 'Makes a new bill that replaces this one.', open: () => setAmending(true) },
    ...(canVoid
      ? [
          { label: 'Fix a wrong visit', hint: 'Cancels this bill, corrects the visit, then bills it again.', open: () => setCorrecting(true) },
          { label: 'Cancel this bill', hint: 'Marks it VOID. Its number stays in the series.', open: () => setVoiding(true) },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{`@page { size: ${paper}; margin: ${paper === 'A5' ? '10mm' : '12mm'}; }`}</style>

      <div className={`no-print mx-auto flex max-w-3xl flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        {backTo === '/patients' && backPatient ? (
          <Link
            to="/patients/$patientId"
            params={{ patientId: backPatient }}
            search={{ view: 'invoices' }}
            className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}
          >
            ← Back
          </Link>
        ) : (
          <Link
            to={backTo ?? '/ledger'}
            search={backTab ? { tab: backTab } : undefined}
            className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}
          >
            ← Back
          </Link>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Opens the patient's own chat with a private link; a file can't be put into a chosen chat, so the PDF has its own button. */}
          {current && (
            <button type="button" className={btnPrimary} disabled={!sendBill.canSend || sendBill.sending} onClick={() => void sendBill.send()}>
              {sendBill.sending ? 'Opening WhatsApp…' : 'Send on WhatsApp'}
            </button>
          )}
          <button type="button" className={current ? btnSecondary : btnPrimary} onClick={() => window.print()}>
            Print
          </button>
          <button type="button" className={btnSecondary} onClick={() => void billShare.send()}>
            Share PDF
          </button>
          {hasHospitalSlip(invoice) && (
            <Link
              to="/invoices/$invoiceId/slip"
              params={{ invoiceId }}
              search={{ ...(backTo ? { from: backTo } : {}), ...(backPatient ? { patient: backPatient } : {}) }}
              className={btnSecondary}
            >
              Hospital slip
            </Link>
          )}
          <div className="flex space-x-1 rounded-md bg-[var(--surface)] p-1 border border-[var(--border)]">
            <button
              type="button"
              className={`rounded px-3 py-1 text-sm font-medium transition-colors ${paper === 'A4' ? 'bg-[var(--paper)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--ink)]'}`}
              onClick={() => setPaper('A4')}
            >
              A4
            </button>
            <button
              type="button"
              className={`rounded px-3 py-1 text-sm font-medium transition-colors ${paper === 'A5' ? 'bg-[var(--paper)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--ink)]'}`}
              onClick={() => setPaper('A5')}
            >
              A5 (Receipt)
            </button>
          </div>
          {/* update_invoice_clinical_details() / amend_invoice() refuse a plain therapist when invoicingAccess is
              'billing_staff'; canBill mirrors that rule (usePermissions.ts), so nobody gets a choice that can only fail. */}
          {current && canBill && (
            <KebabMenu wide trigger={{ label: 'Change bill ▾', className: btnSecondary }}>
              {(close) =>
                changes.map(({ label, hint, open }) => (
                  <button
                    key={label}
                    type="button"
                    className="block w-full px-3 py-2 text-left hover:bg-[var(--paper)]"
                    onClick={() => {
                      close();
                      open();
                    }}
                  >
                    <span className={`block text-sm font-medium ${label === 'Cancel this bill' ? 'text-[var(--rust-text)]' : 'text-[var(--ink)]'}`}>{label}</span>
                    <span className="block text-xs text-[var(--muted)]">{hint}</span>
                  </button>
                ))
              }
            </KebabMenu>
          )}
        </div>
      </div>
      {sendBill.phoneSheet}

      {billShare.phase !== 'closed' && (
        <ShareBillDialog
          phase={billShare.phase}
          patientName={invoice.patientSnapshot.name}
          patientPhone={patientPhone}
          onSend={() => void billShare.send()}
          onDownload={billShare.download}
          onOpenChat={() => openWhatsAppWithText(shareSummary, patientPhone)}
          onSendTextOnly={() => {
            openWhatsAppWithText(shareSummary, patientPhone);
            billShare.close();
          }}
          onClose={billShare.close}
        />
      )}

      {!entitlementsLoading && !invoicingOnPlan && (
        <div className="no-print mx-auto max-w-3xl px-4" data-testid="no-invoicing-note">
          <p className="mb-3 rounded-md bg-[var(--paper)] p-3 text-xs text-[var(--muted)]">
            Your plan doesn&apos;t issue new invoices. Invoices you already issued stay here to print or share.
          </p>
        </div>
      )}

      {isVoid && (
        <div className="no-print mx-auto max-w-3xl px-4">
          <div className="mb-3 rounded-md border-l-4 border-[var(--rust)] bg-[var(--rust-light)] p-3 text-xs text-[var(--ink)]">
            <strong>Void.</strong> This invoice was voided
            {invoicePayment?.voidedAt ? ` on ${formatDateDMY(invoicePayment.voidedAt)}` : ''}
            {invoicePayment?.voidReason ? `: ${invoicePayment.voidReason}` : '.'} Its number stays in the series.
            The visit can be corrected and billed again.
          </div>
        </div>
      )}

      {(supersededBy || supersedes) && (
        <div className="no-print mx-auto max-w-3xl px-4">
          {supersededBy && (
            <div className="mb-3 rounded-md border-l-4 border-[var(--rust)] bg-[var(--rust-light)] p-3 text-xs text-[var(--ink)]">
              Superseded by{' '}
              <Link
                to="/invoices/$invoiceId/print"
                params={{ invoiceId: supersededBy.id }}
                search={{ from: backTo, tab: backTab, patient: backPatient }}
                className="font-medium underline"
              >
                {supersededBy.invoiceNo}
              </Link>{' '}
              — that invoice is the current version of this bill.
            </div>
          )}
          {supersedes && (
            <div className="mb-3 rounded-md border-l-4 border-[var(--teal)] bg-[var(--teal-light)] p-3 text-xs text-[var(--ink)]">
              Amendment to{' '}
              <Link
                to="/invoices/$invoiceId/print"
                params={{ invoiceId: supersedes.id }}
                search={{ from: backTo, tab: backTab, patient: backPatient }}
                className="font-medium underline"
              >
                {supersedes.invoiceNo}
              </Link>
            </div>
          )}
        </div>
      )}

      {amending && (
        <AmendInvoiceDialog
          clinicId={clinic.id}
          invoice={invoice}
          onClose={() => setAmending(false)}
          returnTo={backTo ?? '/ledger'}
          returnTab={backTab}
        />
      )}

      {correcting && (
        <CorrectInvoiceDialog
          invoice={invoice}
          receivedPaise={balance?.paidPaise ?? 0}
          onClose={() => setCorrecting(false)}
          returnTo={backTo ?? '/ledger'}
        />
      )}

      {voiding && (
        <VoidInvoiceDialog
          invoice={invoice}
          receivedPaise={balance?.paidPaise ?? 0}
          onClose={() => setVoiding(false)}
        />
      )}

      {editingDetails && (
        <EditInvoiceDetailsDialog
          clinicId={clinic.id}
          invoice={invoice}
          onClose={() => setEditingDetails(false)}
        />
      )}

      <MissingClinicAddressNotice address={clinic.address} canEditSettings={canEditSettings} />

      <BillDocument view={view} paper={paper} contentRef={contentRef} />
    </div>
  );
}
