import type { Clinic, Therapist } from './types';

/**
 * Who a printed document names and who signs it (owner, 2026-11-26). The one place these rules live; every print page
 * (invoice, advance receipt, note, Assessment, session log, insurer packet) asks here instead of reading the columns.
 *
 * Registration number (`clinic.registrationPrint`, every document):
 *   therapist (default) — the therapist's own number in the signature block
 *   clinic              — the clinic's number in its place
 *   both                — the clinic's number under the letterhead, the therapist's in the signature block
 *
 * Signature:
 *   clinical (Assessment, note) — always the treating therapist's own signature, or a blank line; never the clinic's
 *   bill (invoice, receipt)     — the clinic's authorised signatory, unless the clinic lets partners sign
 *                                 (`invoiceSignatory = 'partners'`) and the bill's single therapist is an admin with
 *                                 their own signature
 *   session log                 — the clinic's authorised signatory (unchanged)
 */

export type DocKind = 'clinical' | 'bill' | 'sessionLog';

type ClinicIdentity = Pick<Clinic, 'registrationNo' | 'registrationPrint' | 'invoiceSignatory' | 'signaturePath' | 'signatoryName'>;
type TherapistIdentity = Pick<Therapist, 'name' | 'registrationNo' | 'qualification' | 'designation' | 'signaturePath'>;

const clean = (s: string | null | undefined): string | undefined => {
  const t = s?.trim();
  return t ? t : undefined;
};

export interface PrintedRegistration {
  /** Printed under the clinic name ("Reg. No. …"), or absent. */
  letterhead?: string;
  /** Printed with the signer ("… · Reg. No. …"), or absent. */
  signature?: string;
}

export function printedRegistrationNo(
  clinic: ClinicIdentity,
  therapist: Pick<Therapist, 'registrationNo'> | null | undefined
): PrintedRegistration {
  const clinicNo = clean(clinic.registrationNo);
  const own = clean(therapist?.registrationNo);
  switch (clinic.registrationPrint ?? 'therapist') {
    case 'clinic':
      // A clinic that chose its own number but left it empty still prints the therapist's rather than nothing.
      return { signature: clinicNo ?? own };
    case 'both':
      return { letterhead: clinicNo, signature: own };
    default:
      return { signature: own };
  }
}

/** The therapist's designation as printed: their own, or "Physiotherapist" when blank. */
export function printedDesignation(therapist: Pick<Therapist, 'designation'> | null | undefined): string {
  return clean(therapist?.designation) ?? 'Physiotherapist';
}

/** "Dheeraj Davis, MPT (Ortho)" — the name with the qualification, when there is one. */
export function nameWithQualification(therapist: Pick<Therapist, 'name' | 'qualification'>): string {
  const q = clean(therapist.qualification);
  return q ? `${therapist.name}, ${q}` : therapist.name;
}

export interface PrintedSignature {
  /** Who the signature block belongs to. */
  signer: 'therapist' | 'clinic';
  /** Signature image path in `clinic-assets`; absent = a blank line to sign by hand. */
  imagePath?: string;
  /** Bold line under the signature (the person's name). */
  name?: string;
  /** Lighter line under the name ("Senior Physiotherapist · Reg. No. …"). */
  detail?: string;
}

export interface SignatureContext {
  /** The bill's single therapist is a clinic admin (a partner). Unknown (offline) counts as false. */
  therapistIsAdmin?: boolean;
}

export function printedSignature(
  clinic: ClinicIdentity,
  therapist: TherapistIdentity | null | undefined,
  kind: DocKind,
  ctx: SignatureContext = {}
): PrintedSignature {
  const therapistBlock = (t: TherapistIdentity): PrintedSignature => {
    const reg = printedRegistrationNo(clinic, t).signature;
    return {
      signer: 'therapist',
      imagePath: clean(t.signaturePath),
      name: nameWithQualification(t),
      detail: [printedDesignation(t), reg ? `Reg. No. ${reg}` : null].filter(Boolean).join(' · '),
    };
  };
  const clinicBlock: PrintedSignature = {
    signer: 'clinic',
    imagePath: clean(clinic.signaturePath),
    name: clean(clinic.signatoryName),
  };

  if (kind === 'clinical') {
    // Never the clinic's signature on a clinical record: no treating therapist means a blank line.
    return therapist ? therapistBlock(therapist) : { signer: 'therapist' };
  }
  if (
    kind === 'bill' &&
    clinic.invoiceSignatory === 'partners' &&
    therapist &&
    ctx.therapistIsAdmin === true &&
    clean(therapist.signaturePath)
  ) {
    return therapistBlock(therapist);
  }
  return clinicBlock;
}
