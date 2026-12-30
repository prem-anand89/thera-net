import { db, type OutboxEntry, type UnsentDetail } from '@/lib/db';
import { changedFields, unsentText, type UnsentRow } from '@/domain/unsentChange';

export type { UnsentDetail };

/** Everything the "Not sent yet" list says about one refused change, read from this device only. */
export async function loadUnsentDetail(entry: OutboxEntry): Promise<UnsentDetail> {
  if (entry.detail) return entry.detail;
  const row = (entry.mine ?? (await db.table(entry.table).get(entry.rowId)) ?? null) as UnsentRow | null;
  if (!row) return { patientName: null, visitDate: null, changed: [], isNew: false, text: null };
  const visit = entry.table === 'visits' ? row : typeof row.visitId === 'string' ? ((await db.visits.get(row.visitId)) as UnsentRow | undefined) : undefined;
  const patientId = entry.table === 'patients' ? null : (row.patientId ?? visit?.patientId);
  const patient = entry.table === 'patients' ? row : typeof patientId === 'string' ? ((await db.patients.get(patientId)) as UnsentRow | undefined) : undefined;
  const treatmentIds = Array.isArray(row.treatmentIds) ? (row.treatmentIds as string[]) : [];
  const treatments = (await db.treatment_catalog.bulkGet(treatmentIds)).flatMap((t) => (t ? [t.name] : []));
  return {
    patientName: typeof patient?.name === 'string' ? patient.name : null,
    visitDate: typeof visit?.visitDate === 'string' ? visit.visitDate : null,
    changed: changedFields(entry.table, row, entry.base),
    isNew: entry.base === null,
    text: unsentText(entry.table, row, entry.base, treatments),
  };
}
