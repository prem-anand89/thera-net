import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';

type Row = Record<string, unknown> & { id: string; updated_at: string };

/** A small stand-in for the server: rows of three clinics, and the row rule "only a member sees a clinic's rows". */
const server = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  members: [] as { clinic_id: string; role: string }[],
  membersFail: false,
  asked: [] as { table: string; column: string | null; ids: string[] | null }[],
}));

vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    from: (table: string) => {
      if (table === 'clinic_members') {
        return {
          select: () => ({
            eq: async () => (server.membersFail ? { data: null, error: { message: 'timeout' } } : { data: server.members, error: null }),
          }),
        };
      }
      let rows = ((server.tables[table] ?? []) as Row[]).filter((r) =>
        server.members.some((m) => m.clinic_id === (table === 'clinics' ? r.id : r.clinic_id))
      );
      const ask = { table, column: null as string | null, ids: null as string[] | null };
      const query = {
        select: () => query,
        in: (column: string, ids: string[]) => {
          Object.assign(ask, { column, ids });
          rows = rows.filter((r) => ids.includes(r[column] as string));
          return query;
        },
        gte: (_c: string, from: string) => {
          rows = rows.filter((r) => Date.parse(r.updated_at) >= Date.parse(from));
          return query;
        },
        or: (filter: string) => {
          const [, ts, id] = /updated_at\.gt\."([^"]+)".*id\.gt\.([^)]+)\)/.exec(filter)!;
          rows = rows.filter((r) => r.updated_at > ts || (r.updated_at === ts && r.id > id));
          return query;
        },
        order: () => query,
        limit: async (n: number) => {
          server.asked.push(ask);
          rows.sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id));
          return { data: rows.slice(0, n), error: null };
        },
      };
      return query;
    },
  }),
}));
vi.mock('@/lib/notify', () => ({ notify: { info: vi.fn(), error: vi.fn() }, askConfirm: vi.fn() }));
vi.mock('../lostClinic', () => ({ clinicsToAskAbout: async () => [], confirmRemoved: async () => [], restoreReturned: async () => {}, clearClinic: vi.fn() }));

import { clinicColumnOf, SyncEngine } from '../engine';

async function syncOnce() {
  const engine = new SyncEngine() as unknown as {
    started: boolean;
    reconcileClinicMembership: (userId: string) => Promise<string[] | null>;
    pull: (ids: string[] | null) => Promise<void>;
  };
  engine.started = true;
  await engine.pull(await engine.reconcileClinicMembership('u1'));
}

const patients = (clinic: string, count: number, day: string) =>
  Array.from({ length: count }, (_, i) => ({
    id: `${clinic}-p${String(i).padStart(5, '0')}`,
    clinic_id: clinic,
    name: 'Sample',
    updated_at: `${day}T10:00:00+00:00`,
  }));

const member = (clinic_id: string, role = 'therapist') => ({ clinic_id, role });

describe('a pull asks for this login’s own clinics by name', () => {
  beforeEach(async () => {
    await Promise.all([db.patients.clear(), db.clinics.clear(), db.meta.clear(), db.outbox.clear()]);
    server.asked = [];
    server.membersFail = false;
    server.tables = {
      clinics: ['c1', 'c2', 'c3'].map((id) => ({ id, name: id, updated_at: '2026-12-01T10:00:00+00:00' })),
      patients: [...patients('c1', 1500, '2026-12-10'), ...patients('c2', 1200, '2026-12-05'), ...patients('c3', 30, '2026-12-07')],
    };
  });

  it('brings every record of both clinics to someone who works at two, across pages, and none of a third', async () => {
    server.members = [member('c1'), member('c2', 'admin')];
    await syncOnce();
    expect(await db.patients.where('clinicId').equals('c1').count()).toBe(1500);
    expect(await db.patients.where('clinicId').equals('c2').count()).toBe(1200);
    expect(await db.patients.count()).toBe(2700);
    expect((await db.clinics.toCollection().primaryKeys()).sort()).toEqual(['c1', 'c2']);
    // Every request, every page and the deletes list included, names both clinics.
    expect(server.asked.some((a) => a.table === 'sync_tombstones')).toBe(true);
    for (const a of server.asked) {
      expect(a.column).toBe(a.table === 'clinics' ? 'id' : 'clinic_id');
      expect(a.ids).toEqual(['c1', 'c2']);
    }
  });

  it('brings the older records of a clinic joined later', async () => {
    server.members = [member('c1')];
    await syncOnce();
    expect(await db.patients.count()).toBe(1500);
    server.members = [member('c1'), member('c2')];
    await syncOnce();
    expect(await db.patients.where('clinicId').equals('c2').count()).toBe(1200);
    expect(await db.clinics.count()).toBe(2);
  });

  it('asks without names when the membership check fails, so nothing is left out', async () => {
    server.members = [member('c1'), member('c2')];
    server.membersFail = true;
    await syncOnce();
    expect(await db.patients.count()).toBe(2700);
    expect(server.asked.every((a) => a.ids === null)).toBe(true);
  });
});

describe('clinicColumnOf', () => {
  it('is the row’s own id for a clinic, clinic_id for everything else', () => {
    expect(clinicColumnOf('clinics')).toBe('id');
    expect(clinicColumnOf('visits')).toBe('clinic_id');
  });
});
