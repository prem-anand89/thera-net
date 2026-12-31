import { useDialogBehavior } from '@/components/dialogBehavior';
import { useState } from 'react';
import type { Invoice, InvoiceClinicalSnapshot } from '@/domain/types';
import { invoiceService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { clinicCareLocations } from '@/domain/careLocations';
import { toFriendlyMessage } from '@/lib/errors';
import { btnPrimary, btnSecondary, ErrorNote } from '@/components/ui';
import {
  EMPTY_CLINICAL_FIELDS,
  InvoiceClinicalFieldsForm,
  type ClinicalFields,
  hasClinicalContent,
} from '@/components/InvoiceClinicalFields';

function fieldsFromSnapshot(snapshot: InvoiceClinicalSnapshot | null | undefined): ClinicalFields {
  if (!snapshot) return EMPTY_CLINICAL_FIELDS;
  return {
    diagnosis: snapshot.diagnosis ?? '',
    referringPhysician: snapshot.referringPhysician ?? '',
    physicianRegistrationNo: snapshot.physicianRegistrationNo ?? '',
    placeOfService: snapshot.placeOfService ?? 'clinic',
    locations: snapshot.locations,
    treatmentPerformed: snapshot.treatmentPerformed ?? '',
  };
}

/**
 * Corrects an already-issued invoice's clinical-context snapshot in place —
 * diagnosis, referring physician, place of service, treatment performed.
 * The amount, line items, and invoice number are never touched here (that's
 * AmendInvoiceDialog's job, which issues a whole new invoice number); this
 * is for the case where the bill is right but a detail on it — a
 * misspelled diagnosis, a physician's registration number — needs fixing
 * without reopening the financial record. See migration 20260827000004 for
 * why only this one field can move on an issued invoice.
 */
export function EditInvoiceDetailsDialog({
  clinicId,
  invoice,
  onClose,
}: {
  clinicId: string;
  invoice: Invoice;
  onClose: () => void;
}) {
  const clinic = useClinic();
  const dialogRef = useDialogBehavior<HTMLDivElement>(true, onClose, () => !busy);
  const [fields, setFields] = useState<ClinicalFields>(
    fieldsFromSnapshot(invoice.clinicalSnapshot)
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  function updateField<K extends keyof ClinicalFields>(key: K, value: ClinicalFields[K]) {
    setFields((f) => ({ ...f, [key]: value }));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      // The stay copied at issue is not editable here: correcting the diagnosis or place never drops it.
      const keptAdmission = invoice.clinicalSnapshot?.admission ?? null;
      const clinicalSnapshot: InvoiceClinicalSnapshot | null = hasClinicalContent(fields) || keptAdmission
        ? {
            diagnosis: fields.diagnosis.trim() || null,
            // The code belongs to the diagnosis it came with: once that text changes it no longer applies.
            diagnosisIcdCode:
              fields.diagnosis.trim() === (invoice.clinicalSnapshot?.diagnosis ?? '').trim()
                ? (invoice.clinicalSnapshot?.diagnosisIcdCode ?? null)
                : null,
            referringPhysician: fields.referringPhysician.trim() || null,
            physicianRegistrationNo: fields.physicianRegistrationNo.trim() || null,
            placeOfService: fields.placeOfService,
            ...(fields.placeOfService === 'mixed' && fields.locations ? { locations: fields.locations } : {}),
            treatmentPerformed: fields.treatmentPerformed.trim() || null,
            ...(keptAdmission ? { admission: keptAdmission } : {}),
            sourceNoteId: invoice.clinicalSnapshot?.sourceNoteId ?? null,
            editedByBiller: true,
          }
        : null;

      await invoiceService.updateClinicalDetails(invoice.id, clinicId, clinicalSnapshot);
      setSaved(true);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[var(--ink)]/40 sm:items-center sm:p-4">
      <div
        ref={dialogRef} role="dialog"
        aria-modal="true"
        aria-labelledby="edit-invoice-details-title"
        className="max-h-[92dvh] w-full sm:max-w-sm space-y-4 overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] p-4 sm:p-5 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {saved ? (
          <>
            <h2 id="edit-invoice-details-title" className="text-sm font-semibold text-[var(--ink)]">
              Details updated
            </h2>
            <p className="text-sm text-[var(--ink)]">
              {invoice.invoiceNo}'s clinical details have been updated. The amount and line items
              are unchanged.
            </p>
            <div className="flex justify-end">
              <button type="button" className={btnPrimary} onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="edit-invoice-details-title" className="text-sm font-semibold text-[var(--ink)]">
              Edit details — {invoice.invoiceNo}
            </h2>
            <p className="text-sm text-[var(--muted)]">
              Corrects diagnosis, referring physician, place of service, and treatment performed on
              this bill. The amount and line items stay exactly as issued — to change those, amend
              the invoice instead.
            </p>

            <InvoiceClinicalFieldsForm fields={fields} onChange={updateField} placeOptions={clinicCareLocations(clinic)} />

            <ErrorNote message={error} />
            <div className="flex justify-end gap-2">
              <button type="button" className={btnSecondary} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className={btnPrimary}
                disabled={busy}
                onClick={() => void save()}
              >
                {busy ? 'Saving…' : 'Save details'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
