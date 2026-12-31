import { clinicToday } from '@/domain/clinicRegion';
import { departmentOf } from '@/domain/departments';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import type { InvoicePrintBackTarget } from '@/app/router';
import { useLiveQuery } from 'dexie-react-hooks';
import { advanceService, repos, paymentService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { formatDateDMY } from '@/domain/fiscalYear';
import { billShareText } from './billShareText';
import { buildInvoicePaymentLedger } from '@/domain/invoicePaymentLedger';
import { hasHospitalSlip } from '@/domain/hospitalSlip';
import { isV2Line } from '@/domain/invoiceLine';
import type { Invoice, Therapist } from '@/domain/types';
import { printedSignature } from '@/domain/documentIdentity';
import { useIsClinicAdmin } from './useIsClinicAdmin';
import { btnPrimary, btnSecondary } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_EARLY_RETURN_SAFE, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { AmendInvoiceDialog } from '@/components/AmendInvoiceDialog';
import { VoidInvoiceDialog } from '@/components/VoidInvoiceDialog';
import { CorrectInvoiceDialog } from '@/components/CorrectInvoiceDialog';
import { EditInvoiceDetailsDialog } from '@/components/EditInvoiceDetailsDialog';
import { openPatientWhatsAppChat, openWhatsAppWithText } from '@/lib/pdfShare';
import { notify } from '@/lib/notify';
import { billLinkMessage, billLinkService } from '@/services/billLinkService';
import { BillDocument } from './BillDocument';
import { buildBillView } from './billView';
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
  const invoice = useLiveQuery(() => repos.invoices.get(invoiceId), [invoiceId]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  // Missing row reads as paid, matching computeVisitPaymentState's convention
  // (issuing an invoice and recording its initial payment status are two
  // separate writes — the invoice is still real if the second one lags).
  // Wrapped so "still loading" (undefined) differs from "no row" (row: null) —
  // otherwise a not-yet-loaded status read as paid and a due bill flashed PAID.
  const invoicePaymentQuery = useLiveQuery(
    async () =>
      invoice ? { row: (await repos.invoicePayments.getByInvoiceId(invoice.id)) ?? null } : undefined,
    [invoice?.id]
  );
  const invoicePayment = invoicePaymentQuery?.row ?? undefined;
  // What's been received so far, so a part-paid bill says so (and the balance).
  const balance = useLiveQuery(
    () => (invoice ? paymentService.invoiceBalance(clinic.id, invoice) : undefined),
    [clinic.id, invoice?.id]
  );
  const allInvoices = useLiveQuery(() => repos.invoices.list(clinic.id), [clinic.id]);
  const supersededBy = (allInvoices ?? []).find((inv) => inv.supersedesInvoiceId === invoice?.id);
  const supersedes = useLiveQuery(
    () =>
      invoice?.supersedesInvoiceId ? repos.invoices.get(invoice.supersedesInvoiceId) : undefined,
    [invoice?.supersedesInvoiceId]
  );

  const paymentLedger = useLiveQuery(async () => {
    if (!invoice) return undefined;
    const visits = await repos.visits.listByInvoiceId(invoice.id);
    const payments = (await Promise.all(visits.map((v) => repos.payments.listByVisit(v.id)))).flat();
    const ip = await repos.invoicePayments.getByInvoiceId(invoice.id);
    const advanceIds = Array.from(new Set(payments.map((p) => p.advanceId).filter((id): id is string => Boolean(id))));
    const advances = (await Promise.all(advanceIds.map((id) => repos.patientAdvances.get(id)))).filter(
      (a): a is NonNullable<typeof a> => a !== undefined
    );
    const ledger = buildInvoicePaymentLedger(invoice, visits, payments, ip ?? undefined, new Map(advances.map((a) => [a.id, a])), clinic);
    if (advanceIds.length === 0 || visits.length === 0) return ledger;
    const open = await advanceService.openAdvancesWithBalance(clinic.id, visits[0].patientId, departmentOf(visits[0]));
    return {
      ...ledger,
      advanceLeft: { amountPaise: open.reduce((n, a) => n + a.remainingPaise, 0), asOf: clinicToday(clinic) },
    };
  }, [invoice?.id, invoice?.totalPaise, invoice?.issuedAt, invoice?.paymentMode, clinic]);

  // The patient's number as it is now, like the feedback button; the bill keeps the one it was issued with.
  const currentPhone = useLiveQuery(async () => {
    const patientId = invoice ? (await repos.visits.listByInvoiceId(invoice.id))[0]?.patientId : undefined;
    return patientId ? ((await repos.patients.get(patientId))?.phone ?? null) : null;
  }, [invoice?.id]);

  const [sendingLink, setSendingLink] = useState(false);
  const [paper, setPaper] = useState<'A4' | 'A5'>('A4');
  const [amending, setAmending] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  // Who signs: the clinic's authorised signatory, or — when the clinic lets partners sign — the bill's one therapist if
  // they are an admin with their own signature (documentIdentity.ts).
  const singleBillTherapist = invoice && therapists ? soleBillTherapist(invoice, therapists) : null;
  const partnerIsAdmin = useIsClinicAdmin(clinic.id, singleBillTherapist?.userId, clinic.invoiceSignatory === 'partners');
  const signer = printedSignature(clinic, singleBillTherapist, 'bill', { therapistIsAdmin: partnerIsAdmin });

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

  const isVoid = invoicePayment?.status === 'void';
  const view = invoice
    ? buildBillView({
        invoice,
        clinic,
        ledger: paymentLedger,
        statusLoaded: invoicePaymentQuery !== undefined && paymentLedger !== undefined,
        isVoid,
        isSuperseded: Boolean(supersededBy),
        therapists: billTherapists(invoice, therapists ?? []),
        signer,
      })
    : null;
  const ready = Boolean(invoice) && invoicePaymentQuery !== undefined && paymentLedger !== undefined && balance !== undefined && therapists !== undefined;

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

  const shareSummary = billShareText({
    invoiceNo: invoice.invoiceNo,
    patientName: invoice.patientSnapshot.name,
    clinicName: clinic.name,
    totalPaise: invoice.totalPaise,
    ledger: isVoid ? undefined : paymentLedger,
    today: clinicToday(clinic),
  });

  const patientPhone = currentPhone || view.patient.phone;
  const sendLink = async () => {
    if (sendingLink) return;
    if (!patientPhone) {
      notify.error('Patient has no phone number on file');
      return;
    }
    setSendingLink(true);
    try {
      const link = await billLinkService.create(invoice.id, view);
      openPatientWhatsAppChat(billLinkMessage(shareSummary, link.token, link.expiresAt), patientPhone);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'Could not send the bill. Try again.');
    }
    setSendingLink(false);
  };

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
          <div className="flex space-x-1 rounded-md bg-[var(--surface)] p-1 border border-[var(--border)] mr-2">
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
          <button type="button" className={btnPrimary} onClick={() => window.print()}>
            Print / Save PDF
          </button>
          {/* Opens the patient's own chat with a private link; a file can't be put into a chosen chat, so the PDF has its own button. */}
          {!isVoid && !supersededBy && (
            <button type="button" className={btnSecondary} disabled={!ready || sendingLink} onClick={() => void sendLink()}>
              {sendingLink ? 'Opening WhatsApp…' : 'Send on WhatsApp'}
            </button>
          )}
          <button type="button" className={btnSecondary} onClick={() => void billShare.send()}>
            Share PDF
          </button>
          {/* update_invoice_clinical_details()/amend_invoice() both reject a
              plain therapist when invoicingAccess is 'billing_staff' — canBill
              mirrors that exact rule (see usePermissions.ts). Without this
              gate, the buttons rendered fully clickable for every role and
              only failed with an opaque RPC error once submitted. */}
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
          {!supersededBy && !isVoid && canBill && (
            <button type="button" className={btnSecondary} onClick={() => setEditingDetails(true)}>
              Edit details
            </button>
          )}
          {!supersededBy && !isVoid && canBill && (
            <button type="button" className={btnSecondary} onClick={() => setAmending(true)}>
              Amend this invoice
            </button>
          )}
          {!supersededBy && !isVoid && canVoid && (
            <button type="button" className={btnSecondary} onClick={() => setCorrecting(true)}>
              Correct this invoice
            </button>
          )}
          {!supersededBy && !isVoid && canVoid && (
            <button type="button" className={`${btnSecondary} !text-[var(--rust)]`} onClick={() => setVoiding(true)}>
              Void invoice
            </button>
          )}
        </div>
      </div>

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

/**
 * The therapists a bill names. v2: every distinct therapist across every line (a merged group can span more than one) —
 * fixes a pre-existing bug where a multi-line invoice's single `therapistId` column was arbitrarily whichever group was
 * processed last. Legacy: unchanged, the one `invoice.therapistId`.
 */
function billTherapists(invoice: Invoice, therapists: readonly Therapist[]): Therapist[] {
  const isV2 = invoice.lineItems.length > 0 && invoice.lineItems.every(isV2Line);
  const ids = isV2 ? Array.from(new Set(invoice.lineItems.flatMap((li) => li.therapistIds ?? []))) : [invoice.therapistId];
  return ids.map((id) => therapists.find((t) => t.id === id)).filter((t): t is Therapist => t !== undefined);
}

/** The bill's one therapist, or null for a shared bill (several therapists) or none. */
function soleBillTherapist(invoice: Invoice, therapists: readonly Therapist[]): Therapist | null {
  const list = billTherapists(invoice, therapists);
  return list.length === 1 ? list[0] : null;
}
