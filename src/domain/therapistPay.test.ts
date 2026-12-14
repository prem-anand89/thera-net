import { describe, expect, it } from 'vitest';
import {
  buildPayslipWhatsAppUrl,
  pendingStatutoryAdjustments,
  ruleInForce,
  ruleText,
  therapistEarnings,
  type TherapistPayRule,
} from './therapistPay';
import type { Paise } from './money';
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

describe('ruleText', () => {
  const pct = (n: number) => ({ kind: 'percent' as const, basis: 'clinic_share' as const, pct: n });
  it('says the same pay at every place once, not once per place', () => {
    const r = rule({ monthlySalaryPaise: 2500000 as Paise, components: { clinic: pct(40), home: pct(40), ward: pct(40) } });
    expect(ruleText(r, ['clinic', 'home', 'ward'])).toBe('₹25,000 fixed pay + 40% of net revenue');
  });
  it('names the place when the pay differs by place or only some places pay', () => {
    const r = rule({ components: { clinic: { kind: 'covered' }, home: pct(35), ward: { kind: 'covered' } } });
    expect(ruleText(r, ['clinic', 'home', 'ward'])).toBe('35% of net revenue at Home');
    const r2 = rule({ components: { clinic: pct(30), home: pct(40), ward: pct(40) } });
    expect(ruleText(r2, ['clinic', 'home', 'ward'])).toBe('30% of net revenue at OP + 40% of net revenue at Home + 40% of net revenue at IP');
  });
});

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

describe('pendingStatutoryAdjustments', () => {
  it('computes rounded TDS and fixed PT when allowed, and omits already-applied kinds', () => {
    const r = rule({
      defaultPtPaise: 20000 as Paise,
      defaultTdsPct: 10,
    });
    const all = pendingStatutoryAdjustments({
      rule: r,
      grossEarningsPaise: 4500000 as Paise,
      existingAdjustments: [],
      allowPt: true,
    });
    expect(all).toEqual([
      { kind: 'professional_tax', amountPaise: 20000, note: 'From pay plan' },
      { kind: 'tds', amountPaise: 450000, note: 'From pay plan (10%)' },
    ]);

    // Non-India clinic omits PT even if set on rule
    const noPt = pendingStatutoryAdjustments({
      rule: r,
      grossEarningsPaise: 4500000 as Paise,
      existingAdjustments: [],
      allowPt: false,
    });
    expect(noPt.map((a) => a.kind)).toEqual(['tds']);

    // Already-present adjustments are skipped
    const skipped = pendingStatutoryAdjustments({
      rule: r,
      grossEarningsPaise: 4500000 as Paise,
      existingAdjustments: [{ kind: 'tds' }],
      allowPt: true,
    });
    expect(skipped.map((a) => a.kind)).toEqual(['professional_tax']);
  });
});

describe('buildPayslipWhatsAppUrl', () => {
  const base = {
    clinicName: 'Beyond Rehab',
    monthLabel: 'May 2026',
    therapistName: 'Asha',
    defaultCountryCode: '+91',
    visitCount: 18,
    earningsPaise: 3009000 as Paise,
    deductionsPaise: 5000 as Paise,
    netPayPaise: 3004000 as Paise,
  };

  it('builds a targeted wa.me URL with normalized country code when phone is valid', () => {
    const url = buildPayslipWhatsAppUrl({ ...base, phone: '98765 43210' });
    expect(url).not.toBeNull();
    expect(url!).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    const decoded = decodeURIComponent(url!.split('?text=')[1]);
    expect(decoded).toContain('Beyond Rehab');
    expect(decoded).toContain('May 2026');
    expect(decoded).toContain('Asha');
    expect(decoded).toContain('₹30,040');
  });

  it('returns null when phone is blank, null, or non-numeric (never bare wa.me/?text=)', () => {
    expect(buildPayslipWhatsAppUrl({ ...base, phone: null })).toBeNull();
    expect(buildPayslipWhatsAppUrl({ ...base, phone: '' })).toBeNull();
    expect(buildPayslipWhatsAppUrl({ ...base, phone: 'abc' })).toBeNull();
    expect(buildPayslipWhatsAppUrl({ ...base, phone: '+91' })).toBeNull();
  });

  it('says nothing about payment, like the payslip itself', () => {
    const decoded = decodeURIComponent(buildPayslipWhatsAppUrl({ ...base, phone: '9876543210' })!.split('?text=')[1]);
    expect(decoded).not.toMatch(/Paid|Balance|Overpaid/);
  });
});

import { fixedPartsProblem, indiaSalarySplit, therapistEarnings as earningsFor } from './therapistPay';
describe('salary parts', () => {
  it('india preset always adds up', () => {
    for (const s of [3000000, 3333333, 100001]) {
      expect(indiaSalarySplit(s as never).reduce((n, p) => n + p.amountPaise, 0)).toBe(s);
    }
    expect(indiaSalarySplit(3000000 as never).map((p) => p.amountPaise)).toEqual([1500000, 750000, 750000]);
  });
  it('refuses parts that do not add up, blank names, or none', () => {
    expect(fixedPartsProblem([{ label: 'A', amountPaise: 1 as never }], 2 as never)).toMatch(/add up/);
    expect(fixedPartsProblem([{ label: ' ', amountPaise: 2 as never }], 2 as never)).toMatch(/name/);
    expect(fixedPartsProblem(null, 2 as never)).toBeNull();
    expect(fixedPartsProblem([{ label: 'A', amountPaise: 2 as never }], 2 as never)).toBeNull();
  });
  it('carries the parts on the salary earnings line', () => {
    const rule = { id: 'r', clinicId: 'c', therapistId: 't', effectiveFrom: '2027-01-01', monthlySalaryPaise: 200, fixedParts: [{ label: 'Basic', amountPaise: 200 }], components: {}, deleted: false, updatedAt: '' } as never;
    const e = earningsFor('t', rule, undefined, undefined);
    expect(e.lines[0]).toMatchObject({ kind: 'salary', amountPaise: 200, parts: [{ label: 'Basic', amountPaise: 200 }] });
  });
});
