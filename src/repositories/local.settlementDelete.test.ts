// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let answer: { error: { code?: string; message: string } | null } = { error: null };
const deleted: string[] = [];
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    from: (table: string) => ({
      delete: () => ({ eq: async (_c: string, id: string) => { deleted.push(`${table}:${id}`); return answer; } }),
    }),
  }),
}));

import { db } from '@/lib/db';
import { repos } from './local';
import type { SettlementPayment } from '@/domain/types';

const payment = { id: 's1', clinicId: 'c1', year: 2026, month: 12, amountReceivedPaise: 100, receivedDate: null, notes: null, updatedAt: 'x' } as SettlementPayment;

describe('removing a partner settlement payment', () => {
  beforeEach(async () => {
    answer = { error: null };
    deleted.length = 0;
    await db.settlement_payments.clear();
    await db.outbox.clear();
    await repos.settlementPayments.put(payment);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('deletes it on the server, so every device loses it, and drops a save still waiting', async () => {
    await repos.settlementPayments.delete('s1');
    expect(deleted).toEqual(['settlement_payments:s1']);
    expect(await db.settlement_payments.get('s1')).toBeUndefined();
    expect(await db.outbox.count()).toBe(0);
  });

  it('changes nothing offline or when the server refuses, and says so', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    await expect(repos.settlementPayments.delete('s1')).rejects.toThrow(/needs a connection/);
    expect(deleted).toEqual([]);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    answer = { error: { code: '', message: 'TypeError: Failed to fetch' } };
    await expect(repos.settlementPayments.delete('s1')).rejects.toThrow(/needs a connection/);
    expect(await db.settlement_payments.get('s1')).toBeDefined();
    expect(await db.outbox.count()).toBe(1);
  });
});
