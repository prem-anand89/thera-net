import { useLiveQuery } from 'dexie-react-hooks';
import { advanceService, repos, paymentService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { clinicToday } from '@/domain/clinicRegion';
import { departmentOf } from '@/domain/departments';
import { printedSignature } from '@/domain/documentIdentity';
import { isV2Line } from '@/domain/invoiceLine';
import { buildInvoicePaymentLedger } from '@/domain/invoicePaymentLedger';
import type { Invoice, Therapist } from '@/domain/types';
import { billShareText } from './billShareText';
import { buildBillView } from './billView';
import { useIsClinicAdmin } from './useIsClinicAdmin';

/** One issued bill as it prints and is sent, live from this device: shared by the bill page and the "Bill ready" window. */
export function useBill(invoiceId: string) {
  const clinic = useClinic();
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

  // The patient as they are now, like the feedback button: the bill keeps the number it was issued with.
  const current = useLiveQuery(async () => {
    const patientId = invoice ? (await repos.visits.listByInvoiceId(invoice.id))[0]?.patientId : undefined;
    return patientId ? ((await repos.patients.get(patientId)) ?? null) : null;
  }, [invoice?.id]);

  // Who signs: the clinic's authorised signatory, or — when the clinic lets partners sign — the bill's one therapist if
  // they are an admin with their own signature (documentIdentity.ts).
  const singleBillTherapist = invoice && therapists ? soleBillTherapist(invoice, therapists) : null;
  const partnerIsAdmin = useIsClinicAdmin(clinic.id, singleBillTherapist?.userId, clinic.invoiceSignatory === 'partners');
  const signer = printedSignature(clinic, singleBillTherapist, 'bill', { therapistIsAdmin: partnerIsAdmin });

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

  const shareSummary = invoice
    ? billShareText({
        invoiceNo: invoice.invoiceNo,
        patientName: invoice.patientSnapshot.name,
        clinicName: clinic.name,
        totalPaise: invoice.totalPaise,
        ledger: isVoid ? undefined : paymentLedger,
        today: clinicToday(clinic),
      })
    : '';

  const patientPhone = current?.phone || view?.patient.phone || null;

  return { invoice, invoicePayment, balance, supersededBy, supersedes, isVoid, view, ready, shareSummary, patientPhone, patient: current ?? null };
}

export type Bill = ReturnType<typeof useBill>;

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
