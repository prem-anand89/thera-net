import type { Visit } from '@/domain/types';

/**
 * A visit was edited on this device while another device billed it. The server refuses the whole row then, because its
 * bill is frozen, even when only the notes changed. The two versions are put together here: the billed row as the server
 * has it, with this device's clinical fields on top.
 */

/** Raised by `protect_invoiced_visit`. It has no code of its own, so the text is the only way to tell. */
export function isBilledVisitRefusal(error: { message: string }): boolean {
  return /visit is on issued invoice/i.test(error.message);
}

/** What may still change once a visit is billed: the same fields the edit window leaves open, and the note's own marks. */
const CLINICAL_FIELDS = [
  'condition',
  'treatmentNotes',
  'treatmentIds',
  'patientConsentConfirmed',
  'patientSignatureUrl',
  'clinicalStatus',
  'consultationNoteId',
  'reauthorizationRequired',
] as const satisfies readonly (keyof Visit)[];

/** Changes a person makes knowingly that a billed visit can't take, in the words shown to them. */
const REFUSED_FIELDS: readonly [keyof Visit, string][] = [
  ['deleted', 'removing the visit'],
  ['visitDate', 'the date'],
  ['therapistId', 'the therapist'],
  ['serviceCatalogId', 'the service'],
  ['actualBillPaise', 'the amount'],
  ['adjustmentReason', 'the discount reason'],
  ['pendingPaymentNote', 'the payment note'],
  ['location', 'the place'],
  ['sharedTherapistId', 'the shared therapist'],
];

type Row = Record<string, unknown>;

/** Same value, where "never set", null, an empty text and an empty list all mean nothing. */
function same(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => (v == null || v === '' || v === false || (Array.isArray(v) && v.length === 0) ? null : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

export interface BilledVisitMerge {
  /** The row to send and keep: the server's, with this device's clinical changes. */
  merged: Row;
  /** False when the server's row already says all of it, so there is nothing to send. */
  changed: boolean;
  /** Changes made here that the billed visit can't take. */
  refused: string[];
}

export function mergeBilledVisit(server: Row, mine: Row, base: Row | null | undefined): BilledVisitMerge {
  const merged: Row = { ...server };
  let changed = false;
  for (const field of CLINICAL_FIELDS) {
    // Without a base (queued by an older version) an empty field can't be told from one never filled in, so it is left.
    const editedHere = base ? !same(base[field], mine[field]) : !same(mine[field], null) && mine[field] !== 'pending';
    if (!editedHere || same(server[field], mine[field])) continue;
    merged[field] = mine[field];
    changed = true;
  }
  const refused = base ? REFUSED_FIELDS.filter(([field]) => !same(base[field], mine[field]) && !same(server[field], mine[field])).map(([, label]) => label) : [];
  return { merged, changed, refused };
}

/** The code on the notice for changes to a bill that were not saved. Not a database code: it never reached one. */
export const BILLED_ELSEWHERE = 'billed_elsewhere';

export function billedElsewhereMessage(refused: string[]): string {
  const list = refused.length > 1 ? `${refused.slice(0, -1).join(', ')} and ${refused[refused.length - 1]}` : refused[0];
  return `This visit was billed on another device first, so ${list} could not be changed. Notes, condition and treatments were saved.`;
}
