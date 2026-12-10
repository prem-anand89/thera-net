import { describe, expect, it } from 'vitest';
import { ruleInForce, therapistEarnings, type TherapistPayRule } from './therapistPay';
import { payBaseByTherapist, payBaseByTherapistAndPlace, deliveredVisitCounts, type PayBaseInput } from './payBase';
import type { Visit } from './types';

const rule = (o: Partial<TherapistPayRule>): TherapistPayRule => ({
  id: 'r', clinicId: 'c', therapistId: 't1', effectiveFrom: '2026-01-01', monthlySalaryPaise: null,
  components: { clinic: { kind: 'covered' }, home: { kind: 'covered' }, ward: { kind: 'covered' } },
  deleted: false, updatedAt: '', ...o,
});
const visit = (o: Partial<Visit>): Visit =>
  ({ id: 'v', clinicId: 'c', therapistId: 't1', visitDate: '2026-05-10', location: 'clinic', actualBillPaise: 100000,
    clinicSharePaise: 80000, postTaxPaise: 72000, deleted: false, ...o }) as unknown as Visit;
const input = (visits: Visit[], packageGroups = new Map<string, Visit[]>()): PayBaseInput =>
  ({ visits, packageGroups, items: new Map(), credits: new Map(), from: '2026-05-01', to: '2026-05-31' });

describe('ruleInForce', () => {
  it('takes the latest rule that started on or before the month', () => {
    const rules = [rule({ id: 'a', effectiveFrom: '2026-01-01' }), rule({ id: 'b', effectiveFrom: '2026-06-01' })];
    expect(ruleInForce(rules, 't1', '2026-05-01')?.id).toBe('a');
    expect(ruleInForce(rules, 't1', '2026-06-01')?.id).toBe('b');
    expect(ruleInForce(rules, 't1', '2025-12-01')).toBeNull();
  });
});

describe('pay base by place', () => {
  it('adds up to the combined pay base and keeps each visit in its place', () => {
    const inp = input([visit({ id: 'a' }), visit({ id: 'b', location: 'home' }), visit({ id: 'c', admissionId: 'adm' })]);
    const places = payBaseByTherapistAndPlace(inp).get('t1')!;
    expect(places.clinic.postTaxPaise).toBe(72000);
    expect(places.home.clinicSharePaise).toBe(80000);
    expect(places.ward.clinicSharePaise).toBe(80000);
    const total = payBaseByTherapist(inp).get('t1')!;
    expect(places.clinic.postTaxPaise + places.home.postTaxPaise + places.ward.postTaxPaise).toBe(total.postTaxPaise);
  });
});

describe('therapistEarnings', () => {
  const places = payBaseByTherapistAndPlace(input([visit({ id: 'a' }), visit({ id: 'b', location: 'home' })])).get('t1');
  const delivered = deliveredVisitCounts(input([visit({ id: 'a' }), visit({ id: 'b', location: 'home' }), visit({ id: 'z', location: 'home', actualBillPaise: 0, clinicSharePaise: 0, postTaxPaise: 0 })])).get('t1');

  it('salary covers OP, home is a % of the clinic share', () => {
    const r = rule({ monthlySalaryPaise: 3000000, components: { clinic: { kind: 'covered' }, home: { kind: 'percent', basis: 'clinic_share', pct: 50 }, ward: { kind: 'covered' } } });
    const e = therapistEarnings('t1', r, places, delivered);
    expect(e.lines.map((l) => l.kind)).toEqual(['salary', 'percent']);
    expect(e.totalPaise).toBe(3000000 + 40000);
  });
  it('flat per visit counts complimentary ₹0 visits and marks them', () => {
    const r = rule({ components: { clinic: { kind: 'covered' }, home: { kind: 'per_visit', amountPaise: 30000 }, ward: { kind: 'covered' } } });
    const e = therapistEarnings('t1', r, places, delivered);
    expect(e.lines[0]).toMatchObject({ kind: 'per_visit', count: 2, complimentary: 1, amountPaise: 60000 });
  });
  it('no rule means nothing is computed', () => {
    expect(therapistEarnings('t1', null, places, delivered)).toMatchObject({ hasRule: false, totalPaise: 0 });
  });
});

describe('deliveredVisitCounts', () => {
  it('a ₹0 shared visit falls back to sharedPct, else 100% to the primary', () => {
    const free = { actualBillPaise: 0, clinicSharePaise: 0, postTaxPaise: 0 };
    const withPct = deliveredVisitCounts(input([visit({ ...free, sharedTherapistId: 't2', sharedPct: 40 })]));
    expect(withPct.get('t2')!.clinic.count).toBeCloseTo(0.4);
    expect(withPct.get('t1')!.clinic.count).toBeCloseTo(0.6);
    const none = deliveredVisitCounts(input([visit(free)]));
    expect(none.get('t1')!.clinic).toMatchObject({ count: 1, complimentary: 1 });
  });
});
