import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: Array<{ op: string; args: unknown[] }> = [];
let result: { data: unknown; error: { message: string } | null } = { data: [], error: null };
let client: unknown = null;

function builder() {
  const b: Record<string, unknown> = {};
  for (const op of ['select', 'eq', 'upsert']) {
    b[op] = (...args: unknown[]) => {
      calls.push({ op, args });
      return op === 'upsert' ? Promise.resolve(result) : b;
    };
  }
  b.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return b;
}

vi.mock('@/lib/supabase', () => ({ getSupabase: () => client }));

import { PAY_OFFLINE_MESSAGE, remoteTherapistPayPayments, remoteTherapistPayRules } from './payRemote';

describe('server-only therapist pay repos', () => {
  beforeEach(() => {
    calls.length = 0;
    result = { data: [], error: null };
    client = { from: (table: string) => { calls.push({ op: 'from', args: [table] }); return builder(); } };
  });

  it('reads live rules of one clinic and maps them to camelCase', async () => {
    result = { data: [{ id: 'r1', clinic_id: 'c1', therapist_id: 't1', effective_from: '2026-12-01', monthly_salary_paise: 3000000, components: { home: { kind: 'covered' } }, deleted: false }], error: null };
    const rules = await remoteTherapistPayRules.list('c1');
    expect(calls).toContainEqual({ op: 'from', args: ['therapist_pay_rules'] });
    expect(calls).toContainEqual({ op: 'eq', args: ['clinic_id', 'c1'] });
    expect(calls).toContainEqual({ op: 'eq', args: ['deleted', false] });
    expect(rules[0]).toMatchObject({ therapistId: 't1', effectiveFrom: '2026-12-01', monthlySalaryPaise: 3000000, components: { home: { kind: 'covered' } } });
  });

  it('writes a payment as snake_case and never sends server-owned columns', async () => {
    await remoteTherapistPayPayments.put({ id: 'p1', clinicId: 'c1', therapistId: 't1', year: 2026, month: 11, amountPaise: 100, paidDate: null, notes: null, deleted: false, updatedAt: 'x' });
    const upsert = calls.find((c) => c.op === 'upsert')!;
    expect(upsert.args[0]).toMatchObject({ clinic_id: 'c1', therapist_id: 't1', amount_paise: 100 });
    expect(upsert.args[0]).not.toHaveProperty('updated_at');
  });

  it('says pay needs a connection when there is no server client', async () => {
    client = null;
    await expect(remoteTherapistPayRules.list('c1')).rejects.toThrow(PAY_OFFLINE_MESSAGE);
  });

  it('passes a server error through', async () => {
    result = { data: null, error: { message: 'permission denied' } };
    await expect(remoteTherapistPayPayments.listByPeriod('c1', 2026, 11)).rejects.toThrow('permission denied');
  });
});
