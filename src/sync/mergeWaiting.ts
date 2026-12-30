import type { SupabaseClient } from '@supabase/supabase-js';
import { db, type OutboxEntry, type SyncedTable } from '@/lib/db';
import { mergeEdit, mergesEdits, type EditConflict, type MergedEdit } from '@/domain/mergeEdits';
import { EDITED_ELSEWHERE, EDITED_MESSAGE, REMOVED_ELSEWHERE_MESSAGE, unsentText } from '@/domain/unsentChange';
import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import type { UnsentDetail } from '@/lib/db';
import { NETWORK_UNREACHABLE, isFetchFailure } from './status';
import { loadUnsentDetail } from './unsentDetail';

type Row = Record<string, unknown>;
const CHUNK = 100;

/**
 * Before the queue is sent: every visit or patient edited here is compared with the server's row as it is now, and the two
 * are put together on this device (see `mergeEdit`). What is then sent already holds the other person's changes.
 *
 * Answers with the rows that could not be compared ("table:id"); they wait for the next sync rather than overwrite blindly.
 */
export async function mergeWaitingEdits(supabase: SupabaseClient, toDomain: (table: SyncedTable, raw: Row) => Row): Promise<Set<string>> {
  const unread = new Set<string>();
  const first = new Map<string, OutboxEntry>();
  for (const e of await db.outbox.orderBy('seq').toArray()) {
    const key = `${e.table}:${e.rowId}`;
    if (!e.settled && e.base && mergesEdits(e.table) && !first.has(key)) first.set(key, e);
  }
  const byTable = new Map<SyncedTable, OutboxEntry[]>();
  for (const e of first.values()) byTable.set(e.table, [...(byTable.get(e.table) ?? []), e]);

  for (const [table, entries] of byTable) {
    for (let i = 0; i < entries.length; i += CHUNK) {
      const part = entries.slice(i, i + CHUNK);
      const { data, error } = await supabase.from(table).select('*').in('id', part.map((e) => e.rowId));
      if (error) {
        if (isFetchFailure(error.message)) throw new Error(NETWORK_UNREACHABLE);
        for (const e of part) unread.add(`${table}:${e.rowId}`);
        continue;
      }
      const server = new Map(((data ?? []) as Row[]).map((raw) => [raw.id as string, toDomain(table, raw)]));
      for (const e of part) {
        const row = server.get(e.rowId);
        if (row && !(await mergeOne(supabase, toDomain, e, row))) unread.add(`${table}:${e.rowId}`);
      }
    }
  }
  return unread;
}

/** False when the row was edited again meanwhile, or its service lines could not be read: next time. */
async function mergeOne(supabase: SupabaseClient, toDomain: (table: SyncedTable, raw: Row) => Row, entry: OutboxEntry, server: Row): Promise<boolean> {
  const { table, rowId } = entry;
  const mine = (await db.table(table).get(rowId)) as Row | undefined;
  if (!mine) return true;
  const m = mergeEdit(table, server, mine, entry.base!);
  if (m.asIs) return true;

  // The service lines and shares queued with the losing amount would not add up to the saved one: take the server's.
  const children: { table: 'visit_items' | 'visit_credits'; mine: Row[]; server: Row[] }[] = [];
  if (table === 'visits' && (m.keptServerBill || m.removedElsewhere)) {
    for (const child of ['visit_items', 'visit_credits'] as const) {
      const rows = (await db.table(child).where('visitId').equals(rowId).toArray()) as Row[];
      const { data, error } = await supabase.from(child).select('*').in('visit_id', [rowId]);
      if (error) {
        if (isFetchFailure(error.message)) throw new Error(NETWORK_UNREACHABLE);
        return false;
      }
      children.push({ table: child, mine: rows, server: ((data ?? []) as Row[]).map((raw) => toDomain(child, raw)) });
    }
  }
  const notice = await noticeFor(entry, m, mine, server);

  return db.transaction('rw', [db.table(table), db.visit_items, db.visit_credits, db.outbox], async () => {
    if (JSON.stringify(await db.table(table).get(rowId)) !== JSON.stringify(mine)) return false;
    const waiting = (await db.outbox.where('table').equals(table).and((e) => e.rowId === rowId && !e.settled).sortBy('seq')) as OutboxEntry[];
    if (waiting[0]?.seq !== entry.seq) return false;
    for (const c of children) {
      const ids = new Set(c.mine.map((r) => r.id as string));
      await db.outbox.where('table').equals(c.table).and((e) => !e.settled && ids.has(e.rowId)).delete();
      await db.table(c.table).where('visitId').equals(rowId).delete();
      await db.table(c.table).bulkPut(c.server);
    }
    const done = m.nothingToSend || m.removedElsewhere;
    await db.table(table).put(done ? server : m.merged);
    if (done) {
      await db.outbox.bulkDelete(waiting.slice(notice ? 1 : 0).map((e) => e.seq!));
      if (notice) await db.outbox.update(entry.seq!, { ...notice, settled: true });
      return true;
    }
    // From here on this edit is one made to the server's row, so a second try compares against that.
    for (const e of waiting) await db.outbox.update(e.seq!, { base: server });
    // The notice shows once the rest has been sent (see push).
    if (notice) await db.outbox.update(entry.seq!, { mine: notice.mine, detail: notice.detail, conflict: notice.conflict, conflictValues: notice.conflictValues });
    return true;
  });
}

async function noticeFor(entry: OutboxEntry, m: MergedEdit, mine: Row, server: Row): Promise<Partial<OutboxEntry> | null> {
  const conflicts = m.removedElsewhere ? [] : m.conflicts;
  if (conflicts.length === 0 && !m.removedElsewhere) return null;
  const seen = await loadUnsentDetail({ ...entry, detail: undefined, mine });
  const conflict = await Promise.all(
    conflicts.map(async (c) => ({ label: c.label, mine: await inWords(c, mine), theirs: await inWords(c, server) }))
  );
  // Only what lost: the rest is saved, so it is not worth copying.
  const lost = m.removedElsewhere ? mine : { ...m.merged, ...Object.fromEntries(conflicts.flatMap((c) => c.fields.map((f) => [f, mine[f]]))) };
  const detail: UnsentDetail = { ...seen, isNew: false, changed: conflicts.map((c) => c.label), text: unsentText(entry.table, lost, m.removedElsewhere ? entry.base : m.merged) };
  // An amount goes with its service lines, so it is set again on the visit itself, not from here.
  const simple = conflicts.filter((c) => c.label !== 'Service and amount');
  const before = entry.conflict ?? [];
  return {
    mine: entry.mine ?? mine,
    detail,
    error: m.removedElsewhere ? REMOVED_ELSEWHERE_MESSAGE : EDITED_MESSAGE,
    errorCode: EDITED_ELSEWHERE,
    conflict: [...before.filter((b) => !conflict.some((c) => c.label === b.label)), ...conflict],
    conflictValues: simple.length > 0 || entry.conflictValues ? { ...entry.conflictValues, ...Object.fromEntries(simple.flatMap((c) => c.fields.map((f) => [f, mine[f] ?? null]))) } : undefined,
  };
}

const PLACES: Record<string, string> = { clinic: 'Clinic', home: 'Home', ward: 'Ward' };
/** One version of a thing, as a person would say it. */
async function inWords(c: EditConflict, row: Row): Promise<string> {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
  const name = async (t: 'therapists' | 'service_catalog' | 'treatment_catalog' | 'referring_source_catalog', id: unknown) =>
    typeof id === 'string' ? (((await db.table(t).get(id)) as { name?: string } | undefined)?.name ?? null) : null;
  let parts: (string | null)[];
  if (c.label === 'Service and amount') parts = [await name('service_catalog', row.serviceCatalogId), formatAmount(Number(row.actualBillPaise ?? 0)), text(row.adjustmentReason)];
  else if (c.label === 'Treatments') parts = [(await Promise.all(((row.treatmentIds as string[]) ?? []).map((id) => name('treatment_catalog', id)))).filter(Boolean).join(', ')];
  else if (c.label === 'Therapist') parts = [await name('therapists', row.therapistId)];
  else if (c.label === 'Date') parts = [text(row.visitDate) && formatDateDMY(row.visitDate as string)];
  else if (c.label === 'Place') parts = [PLACES[String(row.location ?? 'clinic')] ?? null];
  else if (c.label === 'Referred by') parts = [await name('referring_source_catalog', row.referringSourceId), text(row.referringSourceDetail)];
  else if (c.label === 'Follow-up') parts = [text(row.followUpOn) && formatDateDMY(row.followUpOn as string), text(row.followUpNote)];
  else if (c.label === 'Age') parts = [text(row.dateOfBirth) ? `born ${formatDateDMY(row.dateOfBirth as string)}` : text(row.age)];
  else if (c.label === 'Do not message') parts = [row.doNotMessage ? 'Yes' : 'No'];
  else if (c.label === 'Athlete details') parts = [row.athleteProfile ? 'filled in' : null];
  else parts = c.fields.map((f) => text(row[f]));
  return parts.filter(Boolean).join(' · ') || 'empty';
}

/** "Use mine instead": this device's version goes on top of the row as it is now, as an ordinary new edit. */
export async function putMyVersionBack(entry: OutboxEntry): Promise<void> {
  if (!entry.conflictValues) return;
  const { repos } = await import('@/repositories/local');
  const now = (await db.table(entry.table).get(entry.rowId)) as Row | undefined;
  if (!now) throw new Error('This record is no longer on this device.');
  const next = { ...now, ...entry.conflictValues, updatedAt: new Date().toISOString() };
  if (entry.table === 'visits') await repos.visits.put(next as never);
  else await repos.patients.put(next as never);
  await db.outbox.delete(entry.seq!);
}
