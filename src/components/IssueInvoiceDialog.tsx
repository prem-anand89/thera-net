import { INSURANCE_PAYMENT_NOTE, invoiceModeLabel } from '@/domain/invoicePaymentLedger';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { syncStatus } from '@/sync/status';
import { useLiveQuery } from 'dexie-react-hooks';
import type {
  ConsultationNote,
  Invoice,
  InvoiceClinicalSnapshot,
  PaymentMethod,
  PaymentMode,
} from '@/domain/types';
import type { CoreAssessmentPayload } from '@/domain/coreAssessment';
import { btnPrimary, btnSecondary, ErrorNote, filterChip, segOption, segTrack } from '@/components/ui';
import { notify } from '@/lib/notify';
import { invoiceService, paymentService, repos } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import { INVOICE_PAYMENT_MODES } from '@/domain/paymentMethods';
import { BillReadyActions } from '@/features/invoices/BillReadyActions';
import { usePermissions } from '@/app/usePermissions';
import { ClinicAddressPrompt } from '@/components/ClinicAddressPrompt';
import { admissionBlockFor, admissionRows, pickReferralNote, placeOfServiceFor, placeOfServiceLabel, treatmentsFor } from '@/domain/invoiceClinical';
import { formatDateDMY } from '@/domain/fiscalYear';
import { clinicCareLocations } from '@/domain/careLocations';
import type { InvoicePrintBackTarget } from '@/app/router';
import { formatAmount } from '@/domain/money';
import { toLocalDateStr } from '@/domain/schedule';
import { billMixesPlaces, linePlaceLabel, sessionCountLabel, treatmentPeriodOf } from '@/domain/invoiceLine';
import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { RECENT_UNBILLED_DAYS, unbilledVisitsFor } from '@/domain/unbilledVisits';
import {
  EMPTY_CLINICAL_FIELDS,
  InvoiceClinicalFieldsForm,
  type ClinicalFields,
  hasClinicalContent,
} from '@/components/InvoiceClinicalFields';

// UPI first — the most common collection method at an Indian clinic front
// desk, so it's both the default selection below and the top option here
// rather than making staff scroll past Cash on every single bill.
// The invoice's payment mode is also how it was paid; the payment record
// uses the (wider) PaymentMethod vocabulary. Insurance settles by transfer.
const METHOD_FOR_MODE: Record<PaymentMode, PaymentMethod> = {
  UPI: 'upi',
  Cash: 'cash',
  Card: 'card',
  Insurance: 'bank_transfer',
};

export interface IssueInvoiceTarget {
  visitId: string;
  /** Several visits billed on one invoice (Patient Profile's bulk select). `visitId` stays the first of them, used for the clinical pre-fill. */
  visitIds?: string[];
  /** Added for the clinical-snapshot pre-fill (Billing & Notes Rebuild
   *  Phase 1, 1.4) — both call sites already have it on the row. */
  patientId: string;
  patientLabel: string;
  serviceLabel: string;
  isPackage: boolean;
  /** Visit already has a direct payment covering the bill (paymentState
   *  'collected_no_receipt') — pre-selects "Collected now" so staff aren't
   *  asked a question that's already been answered. Issuing the invoice
   *  itself never touches the existing direct payment either way. */
  alreadyCollected?: boolean;
}

/** The referral block of a note `pickReferralNote` chose (it only ever returns a heavy note that has one). */
function noteReferral(note: ConsultationNote | undefined): CoreAssessmentPayload['referral'] | undefined {
  return (note?.assessmentPayload as CoreAssessmentPayload | null)?.referral;
}

export function IssueInvoiceDialog({
  clinicId,
  target,
  onClose,
  returnTo,
  offerUnbilled = false,
}: {
  clinicId: string;
  target: IssueInvoiceTarget;
  /** The visit was just saved (New Visit's "Give bill"): offer the patient's other unbilled visits in the same place on
   *  the same bill, all of the last RECENT_UNBILLED_DAYS ticked by default, older ones unticked. */
  offerUnbilled?: boolean;
  onClose: () => void;
  /** Where the print page's own "← Back" should return to — this dialog
   *  opens from both Ledger and Workspace. */
  returnTo: InvoicePrintBackTarget;
}) {
  const dialogRef = useDialogBehavior<HTMLDivElement>(true, onClose, () => !busy);
  const sync = useSyncExternalStore(syncStatus.subscribe, () => syncStatus.get());
  const notSynced = !sync.online || (sync.pending ?? 0) > 0;
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  // null until the biller picks: the default depends on what is being billed (see `collectedNow` below).
  const [collectChoice, setCollectedNow] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ invoiceId: string; invoiceNo: string } | null>(null);
  // The invoice itself is already issued (the number is spent) even when its
  // paid/outstanding flag could not be saved; keep it so that can be retried.
  const [issuedInvoice, setIssuedInvoice] = useState<Invoice | null>(null);
  const [statusProblem, setStatusProblem] = useState(false);

  // Clinical pre-fill (1.4) — degrades silently to empty fields whenever
  // the source data isn't cached locally (e.g. an offline device that
  // never synced this patient's notes); it never blocks issuance either
  // way, since every field here stays editable and is entirely optional
  // server-side (`p_clinical_snapshot` defaults to null).
  // Every visit on the invoice, including the package sessions issuing pulls in: the details printed on it come from all of them.
  const clinicRow = useLiveQuery(() => repos.clinics.get(clinicId), [clinicId]);
  const offer = offerUnbilled && !target.visitIds;
  const loadSuggestions = async () => {
    // Still loading: undefined holds the Review button until the list is known.
    if (!clinicRow) return undefined;
    const anchor = await repos.visits.get(target.visitId);
    if (!anchor) return null;
    const all = await repos.visits.list({ clinicId, patientId: target.patientId });
    const open = all.filter((v) => !v.invoiceId && !v.deleted);
    const pays = await Promise.all(open.map((v) => repos.payments.listByVisit(v.id)));
    const partnerPaid = new Map<string, number>();
    const paid = new Map<string, number>();
    open.forEach((v, i) => {
      for (const p of pays[i]) {
        const into = p.method === 'partner' ? partnerPaid : paid;
        into.set(v.id, (into.get(v.id) ?? 0) + p.amountPaise);
      }
    });
    const names = new Map<string, string[]>();
    for (const it of await repos.visitItems.listByVisitIds(open.map((v) => v.id))) {
      if (it.deleted) continue;
      names.set(it.visitId, [...(names.get(it.visitId) ?? []), it.serviceName]);
    }
    const { recent, older } = unbilledVisitsFor({ anchor, visits: all, partnerPaidByVisit: partnerPaid, today: clinicToday(clinicRow) });
    const row = (v: typeof anchor) => ({
      id: v.id,
      date: v.visitDate,
      billPaise: v.actualBillPaise,
      paidPaise: paid.get(v.id) ?? 0,
      label: [...new Set(names.get(v.id) ?? [])].join(', '),
    });
    return { recent: recent.map(row), older: older.map(row) };
  };
  // Not offering (every other caller): no query at all, so nothing changes for them.
  const suggestions = useLiveQuery(() => (offer ? loadSuggestions() : null), [offer, target.visitId, target.patientId, clinicId, clinicRow]);
  // Default: every recent unbilled visit (the biller confirms the list); "This visit only" bills the one just saved.
  const [scope, setScope] = useState<'all' | 'one'>('all');
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [olderPicked, setOlderPicked] = useState<Set<string>>(new Set());
  const [showOlder, setShowOlder] = useState(false);
  const otherCount = suggestions ? suggestions.recent.length - 1 + suggestions.older.length : 0;
  const offering = offer && suggestions != null && otherCount > 0;
  const picked = offering && scope === 'all'
    ? [
        ...suggestions.recent.filter((r) => r.id === target.visitId || !unticked.has(r.id)),
        ...suggestions.older.filter((r) => olderPicked.has(r.id)),
      ].sort((a, b) => a.date.localeCompare(b.date))
    : null;
  const combining = picked !== null && picked.length > 1;
  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  // What the picked visits still owe after what was paid on them. Combining a month of visits where only today's was
  // paid must not default to "Collected now": that would record the whole rest as received today.
  const pickedOutstandingPaise = picked ? picked.reduce((n, r) => n + Math.max(0, r.billPaise - r.paidPaise), 0) : 0;
  const liveVisitIds = combining ? picked.map((r) => r.id) : (target.visitIds ?? [target.visitId]);
  // While the bill is being made the list no longer moves (a sync can add or bill a visit meanwhile).
  const [givingIds, setGivingIds] = useState<string[] | null>(null);
  const visitIds = givingIds ?? liveVisitIds;
  const visitIdsKey = visitIds.join(',');
  // The lines the bill will carry, from the same build the issuing uses, so what is shown never drifts from what is
  // issued. Kept with the visits it is for: until it matches the ticked ones the bill can't be given.
  const previewed = useLiveQuery(
    () =>
      invoiceService.previewLineItems(visitIds).then(
        (lines) => ({ key: visitIdsKey, lines, problem: null }),
        (e: unknown) => ({ key: visitIdsKey, lines: null, problem: toFriendlyMessage(e) })
      ),
    [visitIdsKey]
  );
  const preview = previewed?.key === visitIdsKey ? previewed.lines : null;
  const previewProblem = previewed?.key === visitIdsKey ? previewed.problem : null;
  const visits = useLiveQuery(
    // A visit taken by another bill meanwhile: nothing to pre-fill from, and the review step reports it.
    () => invoiceService.visitsOnInvoice(visitIds).catch(() => []),
    [visitIdsKey]
  );
  const recordedPayments = useLiveQuery(
    async () => (await Promise.all((visits ?? []).map((v) => repos.payments.listByVisit(v.id)))).flat(),
    [visits]
  );
  const billedPaise = (visits ?? []).reduce((n, v) => n + v.actualBillPaise, 0);
  // Paid in full before the bill: nothing to ask, the bill lists the payments already recorded.
  const settled = billedPaise > 0 && (recordedPayments ?? []).reduce((n, p) => n + p.amountPaise, 0) >= billedPaise;
  const paidBeforePaise = Math.min(billedPaise, (recordedPayments ?? []).reduce((n, p) => n + p.amountPaise, 0));
  const dueNowPaise = billedPaise - paidBeforePaise;
  // Part-paid before the bill: the rest is left due unless the biller says it was received too.
  const partPaid = paidBeforePaise > 0 && dueNowPaise > 0;
  const collectNow =
    collectChoice ?? (combining ? pickedOutstandingPaise === 0 : partPaid ? false : (target.alreadyCollected ?? true));
  const settledBy = settled ? invoiceModeLabel(recordedPayments ?? [], { paymentMode }, 'paid', clinicRow ?? {}) : '';
  const paidBeforeBy = partPaid ? invoiceModeLabel(recordedPayments ?? [], { paymentMode }, 'paid', clinicRow ?? {}) : '';
  const collectedNow = settled || collectNow;
  // The mode saved on the invoice only stands in when no payment is on record; keep it true to the payments all the same.
  const modeToSave: PaymentMode = settled
    ? (INVOICE_PAYMENT_MODES.find((m) => m !== 'Insurance' && recordedPayments?.some((p) => p.method === METHOD_FOR_MODE[m])) ?? paymentMode)
    : paymentMode;
  const billedIdsKey = (visits ?? []).map((v) => v.id).join(',');
  // An inpatient bill carries a copy of its stay (IPD no, ward/bed, doctor, dates), frozen with the clinical details.
  const stayIdsKey = [...new Set((visits ?? []).map((v) => v.admissionId).filter(Boolean))].join(',');
  const stays = useLiveQuery(
    async () => new Map((await Promise.all(stayIdsKey.split(',').filter(Boolean).map((id) => repos.admissions.get(id)))).filter((a): a is NonNullable<typeof a> => Boolean(a)).map((a) => [a.id, a])),
    [stayIdsKey]
  );
  // Until the sessions and their stay are loaded the bill could go out without its stay block, and an issued bill cannot be edited.
  const clinicalLoading = visits === undefined || (stayIdsKey !== '' && stays === undefined);
  const admissionBlock = useMemo(() => (visits && stays ? admissionBlockFor(visits, stays) : null), [visits, stays]);
  const patientNotes = useLiveQuery(
    () => repos.consultationNotes.listByPatient(clinicId, target.patientId),
    [clinicId, target.patientId]
  );
  const treatmentCatalog = useLiveQuery(
    () => repos.treatmentCatalog.list(clinicId, true),
    [clinicId]
  );

  // The note written for these visits, else the latest completed one up to the last visit (see pickReferralNote).
  const sourceNote = useMemo(
    () => (visits ? pickReferralNote(patientNotes ?? [], visits, clinicTimezone(clinicRow)) : undefined),
    [visits, patientNotes, clinicRow]
  );

  // Front desk has no notes on the device; the server hands over just the referral block instead.
  const { canViewClinicalNotes, isAdmin } = usePermissions();
  // The address is optional at sign-up but prints on every bill: prompt for it here instead of failing later.
  const addressMissing = clinicRow !== undefined && !clinicRow.address?.trim();
  const [serverReferral, setServerReferral] = useState<CoreAssessmentPayload['referral'] | null>(null);
  useEffect(() => {
    if (canViewClinicalNotes || !visits || visits.length === 0) return;
    let live = true;
    void invoiceService.referralForVisits(visits.map((v) => v.id)).then((r) => {
      if (live && r) {
        setServerReferral({
          diagnosis: r.diagnosis ?? '',
          diagnosisIcdCode: r.diagnosisIcdCode ?? undefined,
          referringPhysician: r.referringPhysician ?? '',
          physicianRegistrationNo: r.physicianRegistrationNo ?? '',
        });
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canViewClinicalNotes, billedIdsKey]);

  const referral = canViewClinicalNotes ? noteReferral(sourceNote) : (serverReferral ?? undefined);

  const prefill: ClinicalFields = useMemo(() => {
    if (!visits || visits.length === 0) return EMPTY_CLINICAL_FIELDS;
    const place = placeOfServiceFor(visits);
    return {
      diagnosis: referral?.diagnosis ?? '',
      referringPhysician: referral?.referringPhysician ?? '',
      physicianRegistrationNo: referral?.physicianRegistrationNo ?? '',
      placeOfService: place.place,
      locations: place.locations,
      treatmentPerformed: treatmentsFor(visits, treatmentCatalog ?? []),
    };
  }, [visits, referral, treatmentCatalog]);

  const period = preview ? treatmentPeriodOf(preview.lineItems) : null;
  const [fields, setFields] = useState<ClinicalFields>(EMPTY_CLINICAL_FIELDS);
  const [touched, setTouched] = useState(false);

  // Keep syncing from the (async, live-queried) pre-fill until the biller
  // actually edits a field — not just once `visit` resolves. `visit`,
  // `visitNote`/`patientNotes`, and `treatmentCatalog` are four independent
  // live queries with no ordering guarantee between them; syncing only on
  // `visit`'s own resolution risked locking in a blank prefill if the
  // others were still loading at that moment. Re-running on every `prefill`
  // change instead means whichever query resolves last still lands
  // correctly, and `touched` is what stops a later resolution from
  // clobbering something the biller already typed.
  useEffect(() => {
    if (!touched) setFields(prefill);
  }, [prefill, touched]);

  function updateField<K extends keyof ClinicalFields>(key: K, value: ClinicalFields[K]) {
    setTouched(true);
    setFields((f) => ({ ...f, [key]: value }));
  }

  function clinicalSnapshotFromFields(): InvoiceClinicalSnapshot | null {
    if (!hasClinicalContent(fields) && !admissionBlock) return null;
    return {
      diagnosis: fields.diagnosis.trim() || null,
      // The code belongs to the diagnosis the note gave: once the biller changes that text it no longer applies.
      diagnosisIcdCode: fields.diagnosis.trim() === prefill.diagnosis.trim() ? (referral?.diagnosisIcdCode ?? null) : null,
      referringPhysician: fields.referringPhysician.trim() || null,
      physicianRegistrationNo: fields.physicianRegistrationNo.trim() || null,
      placeOfService: fields.placeOfService,
      ...(fields.placeOfService === 'mixed' && fields.locations ? { locations: fields.locations } : {}),
      treatmentPerformed: fields.treatmentPerformed.trim() || null,
      ...(admissionBlock ? { admission: admissionBlock } : {}),
      sourceNoteId: sourceNote?.id ?? null,
      editedByBiller:
        fields.diagnosis !== prefill.diagnosis ||
        fields.referringPhysician !== prefill.referringPhysician ||
        fields.physicianRegistrationNo !== prefill.physicianRegistrationNo ||
        fields.placeOfService !== prefill.placeOfService ||
        fields.treatmentPerformed !== prefill.treatmentPerformed,
    };
  }

  async function recordPaymentStatus(invoice: Invoice) {
    // Safe direction first: an invoice with no status row reads as PAID, so mark
    // it outstanding before anything that can fail. If recording the cash then
    // fails (or the dialog is closed), the invoice still shows what is owed.
    await paymentService.setStatus(invoice.id, clinicId, 'outstanding');
    if (collectedNow) {
      await paymentService.collectInvoiceNow(
        clinicId,
        invoice,
        METHOD_FOR_MODE[paymentMode],
        toLocalDateStr(new Date()),
        paymentMode === 'Insurance' ? INSURANCE_PAYMENT_NOTE : null
      );
    }
  }

  async function retryPaymentStatus() {
    if (!issuedInvoice) return;
    setBusy(true);
    try {
      await recordPaymentStatus(issuedInvoice);
      setStatusProblem(false);
    } catch (e) {
      console.error('Could not record payment status', e);
      notify.error(`Still could not record the payment: ${toFriendlyMessage(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function issue() {
    setBusy(true);
    setError(null);
    setGivingIds(visitIds);
    try {
      const invoice =
        visitIds.length > 1
          ? await invoiceService.issueForVisits(visitIds, modeToSave, clinicalSnapshotFromFields())
          : await invoiceService.issueForVisit(target.visitId, modeToSave, clinicalSnapshotFromFields());
      setIssuedInvoice(invoice);
      try {
        await recordPaymentStatus(invoice);
      } catch (statusError) {
        console.error('Could not record payment status', statusError);
        setStatusProblem(true);
      }
      setIssued({ invoiceId: invoice.id, invoiceNo: invoice.invoiceNo });
    } catch (e) {
      setError(toFriendlyMessage(e));
      setGivingIds(null);
    } finally {
      setBusy(false);
    }
  }

  const [showDetails, setShowDetails] = useState(false);
  const waiting = !preview || clinicalLoading || recordedPayments === undefined || (offer && suggestions === undefined);
  // What will print in the bill's details, said while they are folded: an issued bill can't take back its number.
  const detailsLine = hasClinicalContent(fields)
    ? [
        placeOfServiceLabel({ placeOfService: fields.placeOfService, locations: fields.locations }),
        fields.treatmentPerformed.trim(),
        fields.diagnosis.trim(),
        fields.referringPhysician.trim(),
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Optional';

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[var(--ink)]/40 sm:items-center sm:p-4">
      <div
        ref={dialogRef} role="dialog"
        aria-modal="true"
        aria-labelledby="issue-invoice-title"
        className="max-h-[92dvh] w-full sm:max-w-sm space-y-4 overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] p-4 sm:p-5 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {issued ? (
          <>
            <div>
              <h2 id="issue-invoice-title" className="text-sm font-semibold text-[var(--ink)]">
                Bill {issued.invoiceNo} is ready
              </h2>
              <p className="text-sm text-[var(--muted)]">{target.patientLabel}</p>
            </div>
            {statusProblem && (
              <div role="alert" className="space-y-2 rounded-lg border border-[var(--amber)]/50 bg-[var(--amber-light,var(--paper))] p-3 text-sm text-[var(--ink)]">
                <p>
                  The bill was made, but the payment could not be recorded, so it may still show as
                  unpaid. Tap Retry to record it.
                </p>
                <button type="button" className={btnSecondary} disabled={busy} onClick={() => void retryPaymentStatus()}>
                  {busy ? 'Retrying…' : 'Retry'}
                </button>
              </div>
            )}
            <BillReadyActions invoiceId={issued.invoiceId} returnTo={returnTo} doneLabel={statusProblem ? 'Close anyway' : 'Done'} onDone={onClose} />
          </>
        ) : (
          <>
            <div>
              <h2 id="issue-invoice-title" className="text-sm font-semibold text-[var(--ink)]">
                Give bill
              </h2>
              <p className="text-sm text-[var(--muted)]">
                {target.patientLabel} · {combining ? `${picked.length} visits` : target.serviceLabel}
                {!combining && target.isPackage && ', all sessions of this package'}
              </p>
            </div>
            {notSynced && (
              <p
                data-testid="invoice-wait-synced-tip"
                className="rounded-lg border border-[var(--amber)]/40 bg-[var(--amber-light,var(--paper))] px-3 py-2 text-xs text-[var(--amber-strong)]"
              >
                Visits save offline, but bill numbers need a connection. Wait for Synced before giving the bill.
              </p>
            )}
            {offering && (
              <fieldset className="min-w-0 space-y-2 rounded-lg border border-[var(--border)] p-3" data-testid="bill-scope">
                <legend className="px-1 text-xs font-medium uppercase tracking-wide text-[var(--muted)]">What to bill</legend>
                <label className="flex items-start gap-2 text-sm text-[var(--ink)]">
                  <input type="radio" name="bill-scope" className="mt-1" checked={scope === 'all'} onChange={() => setScope('all')} />
                  <span>
                    <span className="font-semibold">All unbilled visits</span>
                    {picked && (
                      <span className="text-[var(--muted)]">
                        {' '}· {picked.length} {picked.length === 1 ? 'visit' : 'visits'} · {formatAmount(picked.reduce((n, r) => n + r.billPaise, 0))}
                      </span>
                    )}
                  </span>
                </label>
                {scope === 'all' && (
                  <div className="space-y-1 pl-6" data-testid="bill-scope-list">
                    <p className="text-xs text-[var(--muted)]">Check the list: untick any visit that should not be on this bill.</p>
                    <ul className="space-y-0.5">
                      {suggestions.recent.map((r) => (
                        <li key={r.id}>
                          <label className="flex min-h-9 items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={r.id === target.visitId || !unticked.has(r.id)}
                              disabled={r.id === target.visitId}
                              onChange={() => setUnticked((u) => toggle(u, r.id))}
                            />
                            <span className="min-w-0 flex-1 break-words">
                              {formatDateDMY(r.date)}
                              {r.label && <span className="text-[var(--muted)]"> · {r.label}</span>}
                              {r.id === target.visitId && <span className="text-[var(--muted)]"> · just saved</span>}
                            </span>
                            <span className="font-num shrink-0">{formatAmount(r.billPaise)}</span>
                          </label>
                        </li>
                      ))}
                      {showOlder &&
                        suggestions.older.map((r) => (
                          <li key={r.id}>
                            <label className="flex min-h-9 items-center gap-2 text-sm">
                              <input type="checkbox" checked={olderPicked.has(r.id)} onChange={() => setOlderPicked((o) => toggle(o, r.id))} />
                              <span className="min-w-0 flex-1 break-words">
                                {formatDateDMY(r.date)}
                                {r.label && <span className="text-[var(--muted)]"> · {r.label}</span>}
                              </span>
                              <span className="font-num shrink-0">{formatAmount(r.billPaise)}</span>
                            </label>
                          </li>
                        ))}
                    </ul>
                    {suggestions.older.length > 0 && !showOlder && (
                      <button type="button" className="min-h-9 text-xs font-medium text-[var(--teal)] hover:underline" onClick={() => setShowOlder(true)}>
                        + {suggestions.older.length} older unbilled {suggestions.older.length === 1 ? 'visit' : 'visits'} (over {RECENT_UNBILLED_DAYS} days), not included
                      </button>
                    )}
                    {picked && picked.some((r) => r.paidPaise > 0) && (
                      <p className="text-xs text-[var(--muted)]">
                        {formatAmount(picked.reduce((n, r) => n + Math.min(r.paidPaise, r.billPaise), 0))} of this is already paid; it stays recorded against those visits.
                      </p>
                    )}
                  </div>
                )}
                <label className="flex items-start gap-2 text-sm text-[var(--ink)]">
                  <input type="radio" name="bill-scope" className="mt-1" checked={scope === 'one'} onChange={() => setScope('one')} />
                  <span>
                    <span className="font-semibold">This visit only</span>
                    <span className="text-[var(--muted)]"> · {formatAmount(suggestions.recent.find((r) => r.id === target.visitId)?.billPaise ?? 0)}</span>
                  </span>
                </label>
              </fieldset>
            )}
            {addressMissing && <ClinicAddressPrompt clinicId={clinicId} canEdit={isAdmin} />}
            {preview && (
              <div>
                <table className="w-full text-sm" data-testid="bill-lines">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                      <th className="py-1.5">Service</th>
                      <th className="py-1.5">Sessions</th>
                      <th className="py-1.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.lineItems.map((li, i) => {
                      const place = linePlaceLabel(li, billMixesPlaces(preview.lineItems));
                      return (
                        <tr key={i} className="border-b border-[var(--border)] align-top">
                          <td className="py-1.5 font-medium text-[var(--ink)]">
                            {li.serviceName}
                            {place && <div className="text-xs font-normal text-[var(--muted)]">{place}</div>}
                          </td>
                          <td className="py-1.5 text-[var(--muted)]">{sessionCountLabel(li)}</td>
                          <td className="font-num py-1.5 text-right">{formatAmount(li.totalPaise)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2} className="py-2 text-right font-semibold text-[var(--ink)]">
                        Total
                      </td>
                      <td className="font-num py-2 text-right text-base font-bold text-[var(--ink)]">{formatAmount(preview.totalPaise)}</td>
                    </tr>
                  </tfoot>
                </table>
                <div className="space-y-0.5 text-xs text-[var(--muted)]">
                  {admissionRows(admissionBlock).map((r) => (
                    <p key={r.label}>
                      {r.label}: {r.value}
                    </p>
                  ))}
                  {period && (
                    <p>
                      Treatment period: {formatDateDMY(period.from)} – {formatDateDMY(period.to)}
                    </p>
                  )}
                </div>
              </div>
            )}

            {settled ? (
              <p className="rounded-lg bg-[var(--moss-light)] px-3 py-2 text-sm text-[var(--moss-strong)]" data-testid="already-paid">
                Already paid {formatAmount(billedPaise)} by {settledBy}.
              </p>
            ) : (
              <div className="space-y-2.5">
                {partPaid && (
                  <p className="text-sm text-[var(--ink)]" data-testid="part-paid">
                    Already paid {formatAmount(paidBeforePaise)} by {paidBeforeBy}. Due <span className="font-semibold">{formatAmount(dueNowPaise)}</span>.
                  </p>
                )}
                <div className={`${segTrack} w-full`} role="group" aria-label="Payment">
                  <button type="button" aria-pressed={collectedNow} className={`${segOption(collectedNow)} min-h-9 flex-1 justify-center`} onClick={() => setCollectedNow(true)}>
                    {dueNowPaise > 0 ? `${formatAmount(dueNowPaise)} received now` : 'Received now'}
                  </button>
                  <button type="button" aria-pressed={!collectedNow} className={`${segOption(!collectedNow)} min-h-9 flex-1 justify-center`} onClick={() => setCollectedNow(false)}>
                    Pay later
                  </button>
                </div>
                {collectedNow && (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Payment mode">
                    {INVOICE_PAYMENT_MODES.map((m) => (
                      <button key={m} type="button" aria-pressed={paymentMode === m} className={filterChip(paymentMode === m)} onClick={() => setPaymentMode(m)}>
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="rounded-lg border border-[var(--border)]">
              <button
                type="button"
                aria-expanded={showDetails}
                className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left"
                onClick={() => setShowDetails((v) => !v)}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--ink)]">Insurance details</span>
                  {!showDetails && <span className="line-clamp-2 text-xs text-[var(--muted)]">{detailsLine}</span>}
                </span>
                <span aria-hidden="true" className="shrink-0 text-xs text-[var(--muted)]">{showDetails ? '▴' : '▾'}</span>
              </button>
              {showDetails && (
                <div className="border-t border-[var(--border)] p-3">
                  <InvoiceClinicalFieldsForm
                    fields={fields}
                    onChange={updateField}
                    placeOptions={clinicCareLocations(clinicRow)}
                    hints={{
                      diagnosis: referral?.diagnosis
                        ? "From patient's note — edit if needed"
                        : undefined,
                      referringPhysician: referral?.referringPhysician
                        ? "From patient's note — edit if needed"
                        : undefined,
                      treatmentPerformed: prefill.treatmentPerformed
                        ? visitIds.length > 1
                          ? "From these visits' records — edit if needed"
                          : "From this visit's record — edit if needed"
                        : undefined,
                    }}
                  />
                </div>
              )}
            </div>

            <ErrorNote message={error ?? previewProblem} />
            <p className="text-xs text-[var(--muted)]">The bill number can&apos;t be changed afterwards.</p>
            <div className="flex justify-end gap-2">
              <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className={btnPrimary}
                // An admin can fix a missing address on the spot, so it holds up the bill; anyone else cannot, so it
                // does not (they see who to ask).
                disabled={busy || waiting || (addressMissing && isAdmin)}
                onClick={() => void issue()}
              >
                {busy ? 'Making the bill…' : preview ? `Give bill · ${formatAmount(preview.totalPaise)}` : 'Give bill'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
