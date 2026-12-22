import { describe, expect, it } from 'vitest';
import type { AttributionEntry } from '@/services/attributionAuditService';
import { summarize } from '@/features/reports/attributionAuditView';
import { clinicTotals } from './creditsView';
import { creditAmountText, creditRows, creditsTotals } from './creditsPageModel';

const names: Record<string, string> = { me: 'Meera', bm: 'BM', ai: 'Aishwarya', rv: 'Ravi' };
const nameOf = (id: string) => names[id] ?? id;
const entry = (over: Partial<AttributionEntry>): AttributionEntry => ({
  mechanism: 'package_attribution',
  visitId: 'v1',
  visitDate: '2026-11-08',
  patientId: 'p1',
  fromTherapistId: 'me',
  toTherapistId: 'bm',
  grossPaise: null,
  postTaxPaise: 180000,
  packageGroupId: 'g',
  sharedPct: null,
  visitBillPaise: null,
  packageTotalPaise: 540000,
  packageSessionCount: 3,
  sessionIndex: 3,
  billingVisitDate: '2026-08-21',
  repaired: false,
  ...over,
});
const entries: AttributionEntry[] = [
  entry({ visitId: 'v1' }),
  entry({ visitId: 'v2', visitDate: '2026-11-07', fromTherapistId: 'ai', toTherapistId: 'me', postTaxPaise: 171400, sessionIndex: 3, packageSessionCount: 7, billingVisitDate: '2026-08-20' }),
  entry({ visitId: 'v3', visitDate: '2026-11-06', mechanism: 'manual_split', fromTherapistId: 'ai', toTherapistId: 'me', postTaxPaise: 30000, sharedPct: 40, billingVisitDate: null, visitBillPaise: 75000, grossPaise: 30000, packageTotalPaise: null }),
  entry({ visitId: 'v4', visitDate: '2026-11-05', mechanism: 'line_share', fromTherapistId: 'me', toTherapistId: 'rv', postTaxPaise: 45000, billingVisitDate: null, visitBillPaise: 90000, grossPaise: 45000, packageTotalPaise: null, repaired: true }),
];

describe('the merged Credits page reconciles with the two screens it replaces', () => {
  it('a therapist\'s footer equals the audit summary (gave / received / net) and the sum of their rows', () => {
    for (const id of ['me', 'bm', 'ai', 'rv']) {
      const old = summarize(entries).find((s) => s.therapistId === id);
      const t = creditsTotals(entries, id);
      expect(t.received).toBe(old?.received ?? 0);
      expect(t.gave).toBe(old?.given ?? 0);
      expect(t.net).toBe((old?.received ?? 0) - (old?.given ?? 0));
      const rows = creditRows(entries, { subjectId: id, isSelf: true, nameOf, showBill: false });
      const signed = rows.reduce((s, r) => s + (r.direction === 'from' ? r.amountPaise : -r.amountPaise), 0);
      expect(signed).toBe(t.net);
    }
  });

  it('the whole-clinic footer equals the audit\'s total moved, and every entry is a row', () => {
    const rows = creditRows(entries, { isSelf: false, nameOf, showBill: false });
    expect(rows).toHaveLength(entries.length);
    expect(rows.reduce((s, r) => s + r.amountPaise, 0)).toBe(clinicTotals(entries).movedPaise);
    expect(creditsTotals(entries).received).toBe(clinicTotals(entries).movedPaise);
  });

  it('the clinic view lists newest first and keeps both sides of each entry', () => {
    const rows = creditRows(entries, { isSelf: false, nameOf, showBill: false });
    expect(rows.map((r) => r.visitId)).toEqual(['v1', 'v2', 'v3', 'v4']);
    expect(rows[0]).toMatchObject({ fromTherapistId: 'me', toTherapistId: 'bm', direction: null, colleagueId: null });
  });
});

describe('words and the privacy rule', () => {
  it('uses the Credits tab wording for the reason and detail', () => {
    const rows = creditRows(entries, { subjectId: 'me', isSelf: true, nameOf, showBill: false });
    expect(rows.map((r) => r.reason)).toEqual(['Package session 3 of 3', 'Package session 3 of 7', '40% share', 'Share of the visit']);
    expect(rows[2].detail).toBe('6 Nov · set by hand');
  });

  it('never carries a bill amount, gross amount or package price unless showBill is on', () => {
    const plain = JSON.stringify([
      creditRows(entries, { subjectId: 'me', isSelf: true, nameOf, showBill: false }),
      creditRows(entries, { isSelf: false, nameOf, showBill: false }),
    ]);
    for (const secret of ['75000', '90000', '540000', '"bill"', 'visitBillPaise', 'grossPaise', 'packageTotalPaise', 'repaired']) expect(plain).not.toContain(secret);
    expect(creditRows(entries, { isSelf: false, nameOf, showBill: false }).every((r) => r.bill === undefined)).toBe(true);
  });

  it('with showBill on, an admin gets the audit detail: mechanism, basis, bill, package price, repaired and manual flags', () => {
    const rows = creditRows(entries, { isSelf: false, nameOf, showBill: true });
    const byVisit = Object.fromEntries(rows.map((r) => [r.visitId, r.bill!]));
    expect(byVisit.v3).toMatchObject({ mechanismLabel: 'Manual split', visitBillPaise: 75000, grossPaise: 30000, manual: true, repaired: false });
    expect(byVisit.v3.basis).toContain('40% of');
    expect(byVisit.v4).toMatchObject({ mechanismLabel: 'Revenue share', repaired: true });
    expect(byVisit.v1).toMatchObject({ mechanismLabel: 'Package attribution', packageTotalPaise: 540000 });
  });

  it('shows the signed-in therapist as "you" only on their own statement', () => {
    const own = creditRows(entries, { subjectId: 'me', isSelf: true, nameOf, showBill: false });
    const admin = creditRows(entries, { subjectId: 'me', isSelf: false, nameOf, showBill: false });
    expect(own[1].detail).toContain('done by you');
    expect(admin[1].detail).toContain('done by Meera');
  });

  it('words the amount as Credit or Debit', () => {
    expect(creditAmountText('from', 171400)).toBe('Credit ₹1,714');
    expect(creditAmountText('to', 180000)).toBe('Debit ₹1,800');
  });
});
