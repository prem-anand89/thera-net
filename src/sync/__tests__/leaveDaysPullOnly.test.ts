// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ALL_SYNCED_TABLES, CLIENT_WRITABLE_TABLES, db } from '@/lib/db';
import { repos } from '@/services';

describe('therapist_leave_days is pull-only', () => {
  it('is pulled but never written by a device', () => {
    expect((ALL_SYNCED_TABLES as readonly string[]).includes('therapist_leave_days')).toBe(true);
    expect((CLIENT_WRITABLE_TABLES as readonly string[]).includes('therapist_leave_days')).toBe(false);
  });

  it('lists only live days for a clinic', async () => {
    await db.therapist_leave_days.clear();
    const base = { clinicId: 'c1', therapistId: 't1', requestId: null, halfDay: 'full' as const, updatedAt: '2026-12-17T00:00:00Z' };
    await db.therapist_leave_days.bulkPut([
      { ...base, id: 'a', leaveDate: '2026-12-21', deleted: false },
      { ...base, id: 'b', leaveDate: '2026-12-22', deleted: true },
      { ...base, id: 'c', clinicId: 'c2', leaveDate: '2026-12-23', deleted: false },
    ]);
    const days = await repos.therapistLeaveDays.listByClinic('c1');
    expect(days.map((d) => d.id)).toEqual(['a']);
  });
});
