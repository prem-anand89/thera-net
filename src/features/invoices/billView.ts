import type { Clinic, Invoice, InvoiceLineItem, Therapist } from '@/domain/types';
import type { InvoiceLedger } from '@/domain/invoicePaymentLedger';
import { printedBillStatus } from '@/domain/invoicePaymentLedger';
import { clinicDateOf, clinicToday } from '@/domain/clinicRegion';
import { tidyPhone } from '@/domain/countryCodes';
import { formatDateDMY } from '@/domain/fiscalYear';
import { admissionRows, placeOfServiceLabel } from '@/domain/invoiceClinical';
import { treatmentPeriodOf } from '@/domain/invoiceLine';
import { printedRegistrationNo, type PrintedSignature } from '@/domain/documentIdentity';

type Row = { label: string; value: string };

/**
 * Everything a bill prints, as plain data: `BillDocument` draws it in the clinic's app, and on the patient's own page from
 * the copy kept with a bill link. So nothing goes in here that the bill doesn't print.
 */
export interface BillView {
  invoiceNo: string;
  totalPaise: number;
  /** Clinic days, YYYY-MM-DD. */
  issuedOn: string;
  /** The day the balance is true for; absent on a void bill. */
  asOf?: string;
  /** Null until payments have loaded. */
  status: 'paid' | 'partial' | 'due' | 'void' | 'superseded' | null;
  clinic: Pick<Clinic, 'name' | 'tagline' | 'address' | 'phone' | 'email' | 'gstNo' | 'hasPartner' | 'partnerHospitalName' | 'refundPolicy'>;
  registrationNo?: string;
  /** Paths in the public `clinic-assets` bucket, turned into addresses where the bill is drawn. */
  logoPath: string | null;
  partnerLogoPath: string | null;
  signaturePath: string | null;
  signerName: string | null;
  signerDetail: string | null;
  patient: { name: string; mrno: string; ageSex: string | null; phone: string | null };
  therapists: string[];
  clinicalLeft: Row[];
  clinicalRight: Row[];
  /** Without the reasons for an adjustment and the therapists' ids, which stay in the clinic. */
  lines: InvoiceLineItem[];
  ledger?: InvoiceLedger;
}

export function buildBillView({
  invoice,
  clinic,
  ledger,
  statusLoaded,
  isVoid,
  isSuperseded,
  therapists,
  signer,
}: {
  invoice: Invoice;
  clinic: Clinic;
  ledger: InvoiceLedger | undefined;
  statusLoaded: boolean;
  isVoid: boolean;
  isSuperseded: boolean;
  /** Everyone the bill names (`billTherapists`). */
  therapists: readonly Therapist[];
  signer: PrintedSignature;
}): BillView {
  const { patientSnapshot: patient, clinicalSnapshot: snap } = invoice;
  const placeLabel = placeOfServiceLabel(snap);
  const period = treatmentPeriodOf(invoice.lineItems);
  const printed = printedBillStatus(ledger, isVoid);
  return {
    invoiceNo: invoice.invoiceNo,
    totalPaise: invoice.totalPaise,
    issuedOn: clinicDateOf(invoice.issuedAt, clinic),
    ...(isVoid ? {} : { asOf: clinicToday(clinic) }),
    status: isVoid ? 'void' : isSuperseded ? 'superseded' : !statusLoaded ? null : printed === 'paid' ? 'paid' : printed === 'partial' ? 'partial' : 'due',
    clinic: {
      name: clinic.name,
      tagline: clinic.tagline ?? null,
      address: clinic.address,
      phone: clinic.phone,
      email: clinic.email,
      gstNo: clinic.gstNo,
      hasPartner: clinic.hasPartner,
      // Kept in Settings with partner mode off, but only a clinic with it on prints it.
      partnerHospitalName: clinic.hasPartner ? clinic.partnerHospitalName : null,
      refundPolicy: clinic.refundPolicy,
    },
    registrationNo: printedRegistrationNo(clinic, null).letterhead,
    logoPath: clinic.logoPath,
    partnerLogoPath: clinic.hasPartner ? clinic.partnerHospitalLogoPath : null,
    signaturePath: signer.imagePath ?? null,
    signerName: signer.name ?? null,
    signerDetail: signer.signer === 'therapist' ? (signer.detail ?? null) : null,
    patient: {
      name: patient.name,
      mrno: patient.mrno,
      ageSex: [patient.age != null ? `${patient.age} Y` : null, patient.sex].filter(Boolean).join(' / ') || null,
      phone: patient.phone ? tidyPhone(patient.phone) : null,
    },
    therapists: therapists.map((t) => {
      const reg = printedRegistrationNo(clinic, t).signature;
      return `${t.name}${reg ? ` · Reg. ${reg}` : ''}`;
    }),
    // Left: where and what was done (on every bill); right: what was found and who referred (only some bills have
    // these). With the common ones on the left, a bill with no diagnosis or referral reads without a gap.
    clinicalLeft: [
      ...(placeLabel ? [{ label: 'Place of service', value: placeLabel }] : []),
      ...admissionRows(snap?.admission),
      ...(snap?.treatmentPerformed ? [{ label: 'Treatment', value: snap.treatmentPerformed }] : []),
      // A bill covering several days says which: first to last session.
      ...(period ? [{ label: 'Treatment period', value: `${formatDateDMY(period.from)} – ${formatDateDMY(period.to)}` }] : []),
    ],
    clinicalRight: [
      ...(snap?.diagnosis ? [{ label: 'Diagnosis', value: `${snap.diagnosis}${snap.diagnosisIcdCode ? ` (${snap.diagnosisIcdCode})` : ''}` }] : []),
      ...(snap?.referringPhysician
        ? [{ label: 'Ref. Physician', value: `${snap.referringPhysician}${snap.physicianRegistrationNo ? ` (Reg. No. ${snap.physicianRegistrationNo})` : ''}` }]
        : []),
    ],
    lines: invoice.lineItems.map((li) => ({ ...li, adjustmentReason: null, adjustmentReasons: undefined, therapistIds: undefined })),
    ledger,
  };
}
