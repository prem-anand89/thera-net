import { describe, expect, it } from 'vitest';
import { computeVisitSplit, partnerCutLabel, splitRatesFor, uninvoicedSplitRates, visitNeedsSplitUpdate } from './split';
import { rupeesToPaise as rs } from './money';

// Vectors taken directly from a real clinic and partner-hospital FY26-27
// sheets — these numbers must match the hospital's report exactly.
describe('computeVisitSplit', () => {
  it('matches the charges sheet for a ₹800 consultation (gross_bill basis)', () => {
    const s = computeVisitSplit(rs(800), 75, 10, 'gross_bill');
    // postTaxPaise/tdsPaise are the two figures verified directly against
    // the hospital's own sheet — unchanged by the partnerSharePaise/clinicSharePaise fix
    // below. TDS comes off the ₹800 gross first (₹80), leaving ₹720; the
    // clinic's real cash is 75% of THAT remainder.
    expect(s.postTaxPaise).toBe(rs(540));
    expect(s.tdsPaise).toBe(rs(80)); // sheet's TDS column: 10% of gross
    // partnerSharePaise/clinicSharePaise previously computed the 75/25 split on the
    // untaxed ₹800 (partnerSharePaise=200, clinicSharePaise=600) as if tax hadn't
    // already been taken off the shared pool — double-counting the TDS on
    // top of an untaxed hospital share and overstating total payout by
    // ₹20 (540+80+200=820, not 800). Corrected: the hospital's 25% comes
    // from the same post-tax ₹720 remainder the clinic's 75% does.
    expect(s.partnerSharePaise).toBe(rs(180)); // 25% of the ₹720 post-tax remainder
    expect(s.clinicSharePaise).toBe(rs(620)); // postTaxPaise + tdsPaise, by construction
    expect(s.postTaxPaise + s.tdsPaise + s.partnerSharePaise).toBe(rs(800)); // now actually reconciles
  });

  it('reports TDS on the clinic share only under clinic_share basis', () => {
    const s = computeVisitSplit(rs(800), 75, 10, 'clinic_share');
    expect(s.clinicSharePaise).toBe(rs(600));
    expect(s.postTaxPaise).toBe(rs(540)); // payout identical under both bases
    expect(s.tdsPaise).toBe(rs(60));
  });

  it('matches the May monthly summary (₹59,400)', () => {
    const s = computeVisitSplit(rs(59400), 75, 10, 'gross_bill');
    expect(s.postTaxPaise).toBe(rs(40095));
    expect(s.tdsPaise).toBe(rs(5940));
    expect(s.clinicSharePaise).toBe(rs(46035)); // postTaxPaise + tdsPaise (was 44550 pre-fix)
    expect(s.partnerSharePaise).toBe(rs(13365)); // 25% of the ₹53,460 post-tax remainder
    expect(s.postTaxPaise + s.tdsPaise + s.partnerSharePaise).toBe(rs(59400));
  });

  it('gives ₹4,455 TDS for May under clinic_share basis', () => {
    const s = computeVisitSplit(rs(59400), 75, 10, 'clinic_share');
    expect(s.tdsPaise).toBe(rs(4455));
  });

  it('rounds exact halves up like the sheet (₹22,700 → ₹15,323)', () => {
    // 22,700 × 0.675 = 15,322.50 — sheet shows 15,323
    const s = computeVisitSplit(rs(22700), 75, 10, 'gross_bill');
    expect(s.postTaxPaise).toBe(rs(15323));
  });

  it('rounds ₹36,700 → ₹24,773 (Prem, May)', () => {
    const s = computeVisitSplit(rs(36700), 75, 10, 'gross_bill');
    expect(s.postTaxPaise).toBe(rs(24773));
  });

  it("matches Aishwarya's April post-tax (₹43,200 → ₹29,160)", () => {
    const s = computeVisitSplit(rs(43200), 75, 10, 'gross_bill');
    expect(s.postTaxPaise).toBe(rs(29160));
  });

  it('treats ₹0 package-continuation sessions as valid, not errors', () => {
    const s = computeVisitSplit(0, 75, 10, 'gross_bill');
    expect(s).toEqual({ clinicSharePaise: 0, postTaxPaise: 0, tdsPaise: 0, partnerSharePaise: 0 });
  });

  it('handles renegotiated rates (rate snapshots live on the visit)', () => {
    const s = computeVisitSplit(rs(1000), 80, 5, 'gross_bill');
    expect(s.postTaxPaise).toBe(rs(760));
    expect(s.tdsPaise).toBe(rs(50));
    // ₹1000 − ₹50 TDS = ₹950 remainder; hospital's 20% of that, not of
    // the untaxed ₹1000 (which would again double-count the TDS).
    expect(s.partnerSharePaise).toBe(rs(190));
    expect(s.clinicSharePaise).toBe(rs(810)); // postTaxPaise + tdsPaise
    expect(s.postTaxPaise + s.tdsPaise + s.partnerSharePaise).toBe(rs(1000));
  });

  // Not Beyond Mechanics' own rates — a different hypothetical clinic, to
  // confirm the fix is a general property of the formula, not something
  // tuned to one partnership's 75%/10%.
  it('reconciles for any split/tax combination under gross_bill, not just Beyond Mechanics rates', () => {
    const s = computeVisitSplit(rs(5000), 60, 15, 'gross_bill');
    expect(s.tdsPaise).toBe(rs(750)); // 15% of the ₹5,000 gross
    expect(s.postTaxPaise).toBe(rs(2550)); // 60% of the ₹4,250 post-tax remainder
    expect(s.partnerSharePaise).toBe(rs(1700)); // the other 40% of that same remainder
    expect(s.postTaxPaise + s.tdsPaise + s.partnerSharePaise).toBe(rs(5000));
  });

  // Same bill/split/tax as above, but the OTHER real-world arrangement —
  // split first, each side handles its own tax. A clinic whose partnership
  // works this way (rather than the hospital withholding TDS up front) is
  // unaffected by the gross_bill fix above.
  it('clinic_share basis reconciles independently of the gross_bill fix, for the same numbers', () => {
    const s = computeVisitSplit(rs(5000), 60, 15, 'clinic_share');
    expect(s.clinicSharePaise).toBe(rs(3000)); // 60% of gross, split before any tax
    expect(s.postTaxPaise).toBe(rs(2550)); // clinic's own 60% slice, taxed
    expect(s.tdsPaise).toBe(rs(450)); // clinicSharePaise - postTaxPaise, by construction
    expect(s.partnerSharePaise).toBe(rs(2000)); // hospital's 40% — never taxed in this model
    expect(s.clinicSharePaise).toBe(s.postTaxPaise + s.tdsPaise);
    expect(s.clinicSharePaise + s.partnerSharePaise).toBe(rs(5000));
  });
});

describe('splitRatesFor (split rates by place)', () => {
  const clinic = {
    hasPartner: true,
    clinicSplitPct: 80,
    taxPct: 10,
    tdsBasis: 'gross_bill' as const,
  };
  it('OP always uses the clinic rates, whatever the place rules say', () => {
    const c = { ...clinic, placeSplits: { home: { mode: 'keep_all' as const } } };
    expect(splitRatesFor(c, 'clinic')).toEqual({ clinicSplitPct: 80, taxPct: 10, tdsBasis: 'gross_bill' });
  });
  it('no rule, or "same", means the clinic rates', () => {
    expect(splitRatesFor(clinic, 'home')).toEqual({ clinicSplitPct: 80, taxPct: 10, tdsBasis: 'gross_bill' });
    expect(splitRatesFor({ ...clinic, placeSplits: { home: { mode: 'same' } } }, 'home').clinicSplitPct).toBe(80);
  });
  it('keep_all gives the clinic 100% with no tax', () => {
    const c = { ...clinic, placeSplits: { home: { mode: 'keep_all' as const } } };
    expect(splitRatesFor(c, 'home')).toEqual({ clinicSplitPct: 100, taxPct: 0, tdsBasis: 'gross_bill' });
    expect(splitRatesFor(c, 'ward').clinicSplitPct).toBe(80);
  });
  it('own rates apply to that place only', () => {
    const c = {
      ...clinic,
      placeSplits: { ward: { mode: 'own' as const, clinicSplitPct: 60, taxPct: 5, tdsBasis: 'clinic_share' as const } },
    };
    expect(splitRatesFor(c, 'ward')).toEqual({ clinicSplitPct: 60, taxPct: 5, tdsBasis: 'clinic_share' });
    expect(splitRatesFor(c, 'home').clinicSplitPct).toBe(80);
  });
  it('with no partner every place is 100% with no tax', () => {
    const c = { ...clinic, hasPartner: false, placeSplits: { home: { mode: 'own' as const, clinicSplitPct: 50, taxPct: 0, tdsBasis: 'gross_bill' as const } } };
    expect(splitRatesFor(c, 'home')).toEqual({ clinicSplitPct: 100, taxPct: 0, tdsBasis: 'gross_bill' });
  });
});

describe('uninvoicedSplitRates / visitNeedsSplitUpdate', () => {
  const partner = { hasPartner: true, clinicSplitPct: 60, taxPct: 10, tdsBasis: 'gross_bill' as const };

  it('with no partner, visits not yet invoiced go to 100% with no tax', () => {
    expect(uninvoicedSplitRates({ ...partner, hasPartner: false })).toEqual({ clinicSplitPct: 100, taxPct: 0, tdsBasis: 'gross_bill' });
    expect(uninvoicedSplitRates(partner)).toEqual({ clinicSplitPct: 60, taxPct: 10, tdsBasis: 'gross_bill' });
  });

  it('a visit needs updating only when it has no invoice and its rates differ', () => {
    const rates = uninvoicedSplitRates(partner);
    const visit = { invoiceId: null, clinicSplitPct: 60, taxPct: 10, tdsBasis: 'gross_bill' as const };
    expect(visitNeedsSplitUpdate(visit, rates)).toBe(false);
    expect(visitNeedsSplitUpdate({ ...visit, clinicSplitPct: 100 }, rates)).toBe(true);
    expect(visitNeedsSplitUpdate({ ...visit, tdsBasis: 'clinic_share' }, rates)).toBe(true);
    expect(visitNeedsSplitUpdate({ ...visit, clinicSplitPct: 100, invoiceId: 'inv1' }, rates)).toBe(false);
  });
});

describe('partnerCutLabel', () => {
  const clinic = { hasPartner: true, clinicSplitPct: 80, taxPct: 0, tdsBasis: 'gross_bill' as const };
  it('says what the partner takes at a place, or that the clinic keeps it all', () => {
    expect(partnerCutLabel(clinic, 'clinic')).toBe('20% contractual cut');
    expect(partnerCutLabel({ ...clinic, placeSplits: { home: { mode: 'keep_all' } } }, 'home')).toBe('Clinic keeps 100%');
  });
});
