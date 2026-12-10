import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { dropOthersPayRows } from '../engine';
import type { Therapist, TherapistPayPayment } from '@/domain/types';
import type { TherapistPayRule } from '@/domain/therapistPay';

const rule = (id: string, therapistId: string): TherapistPayRule => ({
  id, clinicId: 'c', therapistId, effectiveFrom: '2026-01-01', monthlySalaryPaise: null,
  components: { clinic: { kind: 'covered' }, home: { kind: 'covered' }, ward: { kind: 'covered' } }, deleted: false, updatedAt: '',
});
const pay = (id: string, therapistId: string): TherapistPayPayment => ({
  id, clinicId: 'c', therapistId, year: 2026, month: 5, amountPaise: 100, paidDate: null, notes: null, deleted: false, updatedAt: '',
});

describe('dropOthersPayRows (a login that is no longer admin)', () => {
  it("keeps only the rows of the login's own therapist", async () => {
    await db.therapists.bulkPut([
      { id: 'me', clinicId: 'c', name: 'Me', active: true, userId: 'u1', updatedAt: '' },
      { id: 'other', clinicId: 'c', name: 'Other', active: true, userId: 'u2', updatedAt: '' },
    ] as Therapist[]);
    await db.therapist_pay_rules.bulkPut([rule('r1', 'me'), rule('r2', 'other')]);
    await db.therapist_pay_payments.bulkPut([pay('p1', 'me'), pay('p2', 'other')]);
    await dropOthersPayRows('c', 'u1');
    expect((await db.therapist_pay_rules.toArray()).map((r) => r.id)).toEqual(['r1']);
    expect((await db.therapist_pay_payments.toArray()).map((p) => p.id)).toEqual(['p1']);
  });
});
