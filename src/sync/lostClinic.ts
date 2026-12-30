import type { SupabaseClient } from '@supabase/supabase-js';
import { ALL_SYNCED_TABLES, db, type OutboxEntry, type SyncedTable } from '@/lib/db';
import { removedMessage, REMOVED_FROM_CLINIC, REMOVED_THEN_CHANGED, RETURNED_MESSAGE } from '@/domain/unsentChange';
import { loadUnsentDetail } from './unsentDetail';

/**
 * Someone was removed from a clinic: its records must leave their device, not only stop updating.
 *
 * Clearing is only ever done on a positive answer from the server about this person and this clinic. A clinic missing
 * from a list is never enough: a request sent without a valid sign-in is answered as "nobody", which reads as an empty
 * list with no error. Work that had not been sent is kept with its reason (see `clearClinic`).
 */

const REMOVED_META_KEY = 'removedFromClinics';
export interface RemovedClinic {
  id: string;
  name: string;
}

const clinicIdOf = (table: string, row: Record<string, unknown> | null | undefined): string | null => {
  const id = table === 'clinics' ? row?.id : row?.clinicId;
  return typeof id === 'string' ? id : null;
};

/** Clinics this device holds something of (records, or work waiting to be sent) that are not in the person's list. */
export async function clinicsToAskAbout(memberOf: ReadonlySet<string>, knownBefore: string[]): Promise<string[]> {
  const held = new Set<string>([...((await db.clinics.toCollection().primaryKeys()) as string[]), ...knownBefore]);
  for (const e of await db.outbox.toArray()) {
    if (e.settled) continue;
    const id = clinicIdOf(e.table, await db.table(e.table).get(e.rowId));
    if (id) held.add(id);
  }
  return [...held].filter((id) => id && !memberOf.has(id));
}

/** Which of these clinics the server says, for this signed-in person, they are not a member of. Any doubt = left out. */
export async function confirmRemoved(supabase: SupabaseClient, userId: string, clinicIds: string[]): Promise<string[]> {
  if (clinicIds.length === 0) return [];
  try {
    const before = (await supabase.auth.getSession()).data.session;
    if (!before || before.user.id !== userId) return [];
    const removed: string[] = [];
    for (const id of clinicIds) {
      const { data, error } = await supabase.rpc('is_clinic_member', { p_clinic: id });
      if (!error && data === false) removed.push(id);
    }
    if (removed.length === 0) return [];
    // The answers count only if they were given to this person: the same sign-in all along, and one the server accepts.
    const after = (await supabase.auth.getSession()).data.session;
    if (after?.access_token !== before.access_token) return [];
    const { data, error } = await supabase.auth.getUser(before.access_token);
    return !error && data.user?.id === userId ? removed : [];
  } catch {
    return []; // the next sync asks again
  }
}

/**
 * Removes one clinic's records from this device, in one step. Each change that was still waiting becomes a notice under
 * "Not sent yet" holding what was typed; it is never pushed unless the person is added back.
 */
export async function clearClinic(clinicId: string): Promise<{ name: string; unsent: number }> {
  const tables = ALL_SYNCED_TABLES.map((t) => db.table(t));
  return db.transaction('rw', [...tables, db.outbox, db.meta], async () => {
    const name = (await db.clinics.get(clinicId))?.name || 'this clinic';
    const notices = new Set<string>();
    for (const entry of await db.outbox.orderBy('seq').toArray()) {
      if (entry.settled) continue;
      const row = (await db.table(entry.table).get(entry.rowId)) as Record<string, unknown> | undefined;
      if (!row || clinicIdOf(entry.table, row) !== clinicId) continue;
      const key = `${entry.table}:${entry.rowId}`;
      if (notices.has(key)) {
        await db.outbox.delete(entry.seq!);
        continue;
      }
      notices.add(key);
      // Read before the patient and visit go, so the notice can still say whose it is.
      const detail = await loadUnsentDetail(entry);
      await db.outbox.update(entry.seq!, { settled: true, mine: row, detail, error: removedMessage(name), errorCode: REMOVED_FROM_CLINIC });
    }
    for (const table of ALL_SYNCED_TABLES) {
      if (table === 'clinics') await db.clinics.delete(clinicId);
      else await db.table(table).where('clinicId').equals(clinicId).delete();
    }
    await db.meta.filter((m) => m.key.includes(clinicId)).delete();
    const before = await readRemoved();
    if (!before.some((c) => c.id === clinicId)) await db.meta.put({ key: REMOVED_META_KEY, value: JSON.stringify([...before, { id: clinicId, name }]) });
    return { name, unsent: notices.size };
  });
}

/**
 * Added back: what the server never received is queued again. A change to a record the server does have stays as a
 * notice to copy from, because others may have changed that record since.
 */
export async function restoreReturned(supabase: SupabaseClient, memberOf: ReadonlySet<string>): Promise<void> {
  const removed = await readRemoved();
  if (removed.some((c) => memberOf.has(c.id))) {
    await db.meta.put({ key: REMOVED_META_KEY, value: JSON.stringify(removed.filter((c) => !memberOf.has(c.id))) });
  }
  const waiting = (await db.outbox.orderBy('seq').toArray()).filter(
    (e): e is OutboxEntry & { mine: Record<string, unknown> } =>
      e.errorCode === REMOVED_FROM_CLINIC && Boolean(e.mine) && memberOf.has(clinicIdOf(e.table, e.mine) ?? '')
  );
  for (const entry of waiting) {
    const { data, error } = await supabase.from(entry.table).select('id').eq('id', entry.rowId).maybeSingle();
    if (error) continue; // the next sync asks again
    if (data) {
      await db.outbox.update(entry.seq!, { errorCode: REMOVED_THEN_CHANGED, error: RETURNED_MESSAGE });
      continue;
    }
    await db.transaction('rw', db.table(entry.table as SyncedTable), db.outbox, async () => {
      if (!(await db.outbox.get(entry.seq!))) return; // dismissed meanwhile
      await db.table(entry.table).put(entry.mine);
      await db.outbox.update(entry.seq!, { settled: undefined, mine: undefined, detail: undefined, error: undefined, errorCode: undefined });
    });
  }
}

/** Clinics whose records were removed from this device because the person no longer belongs to them. */
export async function readRemoved(): Promise<RemovedClinic[]> {
  try {
    const list = JSON.parse((await db.meta.get(REMOVED_META_KEY))?.value ?? '[]') as RemovedClinic[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
