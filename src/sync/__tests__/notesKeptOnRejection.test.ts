import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import type { ConsultationNote, Visit } from '@/domain/types';

const { upsert, fakeClient } = vi.hoisted(() => {
  const upsert = vi.fn();
  const fakeClient = {
    from: (table: string) => ({
      upsert: (payload: unknown) => upsert(table, payload),
      // revertToServerTruth reads the server row: none here, so a revert would delete the local row.
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    }),
  };
  return { upsert, fakeClient };
});
vi.mock('@/lib/supabase', () => ({ getSupabase: () => fakeClient }));
vi.mock('@/lib/notify', () => ({ notify: { info: vi.fn(), error: vi.fn() }, askConfirm: vi.fn() }));

import { SyncEngine } from '../engine';

const rlsDenied = { code: '42501', message: 'new row violates row-level security policy for table "consultation_notes"' };

async function pushOnce() {
  const engine = new SyncEngine() as unknown as { started: boolean; push: () => Promise<void> };
  engine.started = true;
  await engine.push();
}

function note(over: Partial<ConsultationNote> = {}): ConsultationNote {
  return {
    id: 'n1',
    clinicId: 'c1',
    patientId: 'p1',
    therapistId: 't-colleague',
    visitId: null,
    enrollmentId: 'e1',
    authorizedSessionCount: null,
    notesText: null,
    assessmentPayload: { version: '1.4', chiefComplaint: { presentingProblem: 'Typed after the first autosave' } },
    noteMode: 'initial',
    nrsScore: null,
    psfsMean: null,
    redFlagCount: 0,
    status: 'draft',
    updatedAt: '2026-11-29T10:00:00.000Z',
    ...over,
  } as ConsultationNote;
}

describe('a clinical note rejected by the server is never overwritten locally', () => {
  beforeEach(async () => {
    await db.consultation_notes.clear();
    await db.visits.clear();
    await db.outbox.clear();
    upsert.mockReset();
  });

  it('keeps the typed note and the visible error after an RLS rejection (42501)', async () => {
    await db.consultation_notes.put(note());
    await db.outbox.add({ table: 'consultation_notes', rowId: 'n1', ts: 1 });
    upsert.mockResolvedValue({ error: rlsDenied });

    await pushOnce();

    const kept = await db.consultation_notes.get('n1');
    expect(kept).toBeDefined();
    expect(
      (kept?.assessmentPayload as { chiefComplaint?: { presentingProblem?: string } }).chiefComplaint?.presentingProblem
    ).toBe('Typed after the first autosave');
    const entries = await db.outbox.toArray();
    expect(entries).toHaveLength(1);
    expect(entries[0].errorCode).toBe('42501');
  });

  it('retries the kept note on the next cycle and clears it once the server accepts it (ownership fixed)', async () => {
    await db.consultation_notes.put(note());
    await db.outbox.add({ table: 'consultation_notes', rowId: 'n1', ts: 1 });
    upsert.mockResolvedValueOnce({ error: rlsDenied }).mockResolvedValueOnce({ error: null });

    await pushOnce();
    expect(await db.outbox.count()).toBe(1);
    await pushOnce();
    expect(await db.outbox.count()).toBe(0);
    expect(await db.consultation_notes.get('n1')).toBeDefined();
  });

  it('other tables still revert to server truth on a permanent failure (unchanged behaviour)', async () => {
    await db.visits.put({ id: 'v1', clinicId: 'c1', patientId: 'p1', therapistId: 't1' } as unknown as Visit);
    await db.outbox.add({ table: 'visits', rowId: 'v1', ts: 1 });
    upsert.mockResolvedValue({ error: { code: '42501', message: 'row-level security' } });

    await pushOnce();

    // No server row exists in this fake, so the revert removes the local one.
    expect(await db.visits.get('v1')).toBeUndefined();
  });
});
