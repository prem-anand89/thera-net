import type { SyncedTable } from '@/lib/db';

/**
 * Two people changed the same visit or patient, one of them on a device that had not heard of the other's change yet.
 * What each of them changed is known, because the row from before this device's edit is kept (`OutboxEntry.base`). Different
 * things are put together. Where both changed the same thing, the version already on the server stays and this
 * device's one is handed back to its author.
 */

type Row = Record<string, unknown>;

/** Things that only make sense together. `by` are the fields that say a person changed it; the rest follow along. */
interface Unit {
  label: string;
  by: readonly string[];
  with?: readonly string[];
}

const VISIT_UNITS: readonly Unit[] = [
  {
    label: 'Service and amount',
    by: ['serviceCatalogId', 'catalogPricePaise', 'actualBillPaise', 'adjustmentReason', 'packageGroupId', 'packageTotal', 'sharedTherapistId', 'sharedPct', 'serviceLinesCount', 'creditsMode'],
    with: ['adjustmentPaise', 'sessionIndex', 'packageValidityDays', 'clinicSplitPct', 'taxPct', 'tdsBasis', 'clinicSharePaise', 'postTaxPaise', 'tdsPaise', 'partnerSharePaise'],
  },
  { label: 'Notes', by: ['treatmentNotes'] },
  { label: 'Condition', by: ['condition'] },
  { label: 'Treatments', by: ['treatmentIds'] },
  { label: 'Date', by: ['visitDate'] },
  { label: 'Therapist', by: ['therapistId'] },
  { label: 'Payment note', by: ['pendingPaymentNote'] },
  { label: 'Place', by: ['location', 'admissionId'] },
];

const PATIENT_UNITS: readonly Unit[] = [
  { label: 'Name', by: ['name'] },
  { label: 'Patient ID', by: ['mrno'], with: ['mrnoSource'] },
  { label: 'Phone', by: ['phone'] },
  { label: 'Other phone', by: ['altPhone'] },
  { label: 'Email', by: ['email'] },
  { label: 'Address', by: ['address'] },
  { label: 'Age', by: ['age', 'dateOfBirth'] },
  { label: 'Sex', by: ['sex'] },
  { label: 'Condition', by: ['primaryCondition'] },
  { label: 'Referred by', by: ['referringSourceId', 'referringSource', 'referringSourceDetail', 'referredByPatientId'] },
  { label: 'Athlete details', by: ['athleteProfile'] },
  { label: 'Do not message', by: ['doNotMessage'] },
  { label: 'Follow-up', by: ['followUpOn', 'followUpNote', 'followUpTherapistId'], with: ['followUpSetOn'] },
];

const UNITS: Partial<Record<SyncedTable, readonly Unit[]>> = { visits: VISIT_UNITS, patients: PATIENT_UNITS };
/** Whether rows of this table are put together field by field before they are sent. */
export const mergesEdits = (table: SyncedTable): boolean => table in UNITS;

/** Never a change a person made: the row's own identity and stamps. The bill link is the server's alone. */
const NOT_EDITS = new Set(['id', 'clinicId', 'patientId', 'createdBy', 'updatedBy', 'updatedAt', 'createdAt']);
const SERVER_ONLY = new Set(['invoiceId']);

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
/** One spelling per value: key order, "+00:00" against "Z", and the many ways of saying nothing. */
function canon(v: unknown): unknown {
  if (v == null || v === '' || v === false || (Array.isArray(v) && v.length === 0)) return null;
  if (typeof v === 'string' && TIMESTAMP.test(v) && !Number.isNaN(Date.parse(v))) return Date.parse(v);
  if (Array.isArray(v)) return v.map(canon);
  if (typeof v === 'object') {
    return Object.fromEntries(Object.entries(v as Row).map(([k, x]) => [k, canon(x)] as const).filter(([, x]) => x !== null).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  return v;
}
const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

export interface EditConflict {
  label: string;
  fields: string[];
}
export interface MergedEdit {
  /** The row to keep and send. */
  merged: Row;
  /** Nothing of this device's edit is left to send: the server's row already says it, or it could not be taken. */
  nothingToSend: boolean;
  /** The row to send is this device's own: nobody else changed anything that matters here. */
  asIs: boolean;
  /** Both changed these, differently. The server's version is in `merged`. */
  conflicts: EditConflict[];
  /** The visit's service and amount are the server's, so service lines and shares queued here do not belong to it. */
  keptServerBill: boolean;
  /** Someone else removed the visit meanwhile. */
  removedElsewhere: boolean;
}

export function mergeEdit(table: SyncedTable, server: Row, mine: Row, base: Row): MergedEdit {
  const merged: Row = { ...server };
  const conflicts: EditConflict[] = [];
  let sends = false;
  let keptServerBill = false;
  const handled = new Set<string>([...NOT_EDITS, ...SERVER_ONLY]);

  const settle = (by: readonly string[], fields: readonly string[], label: string | null) => {
    fields.forEach((f) => handled.add(f));
    // A count or a mode the older row never had is filled in by saving, not by a person.
    const filledIn = (f: string) => (f === 'serviceLinesCount' || f === 'creditsMode') && base[f] == null;
    const here = by.some((f) => !filledIn(f) && !same(base[f], mine[f]));
    const there = by.some((f) => !filledIn(f) && !same(base[f], server[f]));
    const take = here && (!there || by.every((f) => filledIn(f) || same(server[f], mine[f])));
    if (take) {
      for (const f of fields) {
        if (f in mine) merged[f] = mine[f];
        if (!same(server[f], mine[f])) sends = true;
      }
    } else if (here && label) conflicts.push({ label, fields: by.filter((f) => !same(server[f], mine[f])) });
    else if (!here && !there) {
      // Follow-along values worked out again on this device (a filled-in count): harmless either way, keep this device's.
      for (const f of fields) if (f in mine && !same(server[f], mine[f]) && same(server[f], base[f])) { merged[f] = mine[f]; sends = true; }
    }
    return there && !take;
  };

  for (const unit of UNITS[table] ?? []) {
    const keptTheirs = settle(unit.by, [...unit.by, ...(unit.with ?? [])], unit.label);
    if (unit === VISIT_UNITS[0]) keptServerBill = keptTheirs;
  }
  for (const f of new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(server)])) if (!handled.has(f)) settle([f], [f], null);

  merged.updatedAt = mine.updatedAt;
  return {
    merged,
    nothingToSend: !sends,
    asIs: conflicts.length === 0 && Object.keys(merged).every((f) => f === 'updatedAt' || f === 'updatedBy' || f === 'createdBy' || same(merged[f], mine[f])),
    conflicts,
    keptServerBill,
    removedElsewhere: table === 'visits' && server.deleted === true && base.deleted !== true && mine.deleted !== true,
  };
}
