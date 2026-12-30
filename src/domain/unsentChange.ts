import { toFriendlyMessage } from '@/lib/errors';

/** A row waiting in the outbox, as plain fields: the list handles every table the same way. */
export type UnsentRow = Record<string, unknown>;

/** Field → the words the form uses. Fields the app fills in by itself (shares, rates, stamps) are left out on purpose. */
const LABELS: Record<string, readonly (readonly [string, string])[]> = {
  visits: [
    ['treatmentNotes', 'Notes'],
    ['condition', 'Condition'],
    ['treatmentIds', 'Treatments'],
    ['visitDate', 'Date'],
    ['therapistId', 'Therapist'],
    ['serviceCatalogId', 'Service'],
    ['actualBillPaise', 'Amount'],
    ['adjustmentReason', 'Discount reason'],
    ['pendingPaymentNote', 'Payment note'],
    ['location', 'Place'],
    ['sharedTherapistId', 'Shared therapist'],
    ['deleted', 'Removed'],
  ],
  patients: [
    ['name', 'Name'],
    ['mrno', 'Patient ID'],
    ['phone', 'Phone'],
    ['altPhone', 'Other phone'],
    ['email', 'Email'],
    ['address', 'Address'],
    ['age', 'Age'],
    ['dateOfBirth', 'Date of birth'],
    ['sex', 'Sex'],
    ['primaryCondition', 'Condition'],
    ['referringSourceId', 'Referred by'],
    ['referringSourceDetail', 'Referral detail'],
    ['athleteProfile', 'Athlete details'],
    ['doNotMessage', 'Do not message'],
    ['deletedAt', 'Hidden'],
  ],
};

/** The fields that hold something a person typed. */
const TYPED: Record<string, readonly string[]> = {
  visits: ['condition', 'treatmentNotes', 'adjustmentReason', 'pendingPaymentNote'],
  patients: ['name', 'mrno', 'phone', 'altPhone', 'email', 'address', 'dateOfBirth', 'primaryCondition', 'referringSourceDetail'],
};

const empty = (v: unknown) => v == null || v === '' || v === false || (Array.isArray(v) && v.length === 0);
const differs = (a: unknown, b: unknown) => (empty(a) && empty(b) ? false : JSON.stringify(a) !== JSON.stringify(b));

/** What was changed on this device, as form labels. Empty for a new row, or when the row from before is not known. */
export function changedFields(table: string, row: UnsentRow, base: UnsentRow | null | undefined): string[] {
  if (!base) return [];
  return (LABELS[table] ?? []).filter(([field]) => differs(base[field], row[field])).map(([, label]) => label);
}

/**
 * What was typed, one "Label: text" a line, so it can be pasted into the record later. Only what was changed here when
 * that is known, else all of it. Null when there is nothing worth copying (a table without typed text included).
 */
export function unsentText(table: string, row: UnsentRow, base: UnsentRow | null | undefined, treatments: string[] = []): string | null {
  if (table === 'consultation_notes') return typeof row.notesText === 'string' && row.notesText.trim() ? row.notesText.trim() : null;
  const lines: string[] = [];
  for (const [field, label] of LABELS[table] ?? []) {
    if (base && !differs(base[field], row[field])) continue;
    if (field === 'treatmentIds') {
      if (treatments.length > 0) lines.push(`${label}: ${treatments.join(', ')}`);
    } else if ((TYPED[table] ?? []).includes(field) && typeof row[field] === 'string' && (row[field] as string).trim()) {
      lines.push(`${label}: ${(row[field] as string).trim()}`);
    }
  }
  return lines.length > 0 ? lines.join('\n') : null;
}

/** A change that was waiting when the person lost access to its clinic. */
export const REMOVED_FROM_CLINIC = 'removed_from_clinic';
/** The same change after they were added back, when the clinic already holds that record. */
export const REMOVED_THEN_CHANGED = 'removed_then_changed';
export const removedMessage = (clinicName: string) =>
  `You no longer have access to ${clinicName}, so this was not sent. If you are added again, new records go by themselves.`;
export const RETURNED_MESSAGE =
  'You were removed from this clinic before this was sent, and the record may have changed since. Copy anything you still need into it.';

/** Two people changed the same thing at the same time; the other version was saved first. */
export const EDITED_ELSEWHERE = 'edited_elsewhere';
export const EDITED_MESSAGE = 'Someone else changed this at the same time, and theirs was saved first. Your other changes are saved.';
export const REMOVED_ELSEWHERE_MESSAGE = 'Someone else removed this visit before your change arrived, so it was not saved.';

/** Why a change is still here, and what happens next. */
export function whyNotSent(entry: { error?: string; errorCode?: string }): string {
  if (entry.errorCode === 'billed_elsewhere' || entry.errorCode === REMOVED_FROM_CLINIC || entry.errorCode === REMOVED_THEN_CHANGED || entry.errorCode === EDITED_ELSEWHERE) return entry.error ?? '';
  // The row it belongs to (its patient or visit) is not on the server yet.
  if (entry.errorCode === '23503') return 'It is waiting for another change on this list to be sent first, then goes by itself.';
  return toFriendlyMessage({ message: entry.error ?? 'Unknown error', code: entry.errorCode });
}
