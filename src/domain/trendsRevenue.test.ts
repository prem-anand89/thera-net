import { describe, expect, it } from 'vitest';
import { trendsRevenueLabel, trendsRevenuePaise } from './trendsRevenue';

const report = {
  total: { billPaise: 140000, postTaxPaise: 94500 },
  rows: [{ therapistId: 't1', netPostTaxPaise: 33000 }],
};

describe('revenue on Numbers › Trends', () => {
  it('shows what the whole clinic billed, not its share after tax', () => {
    expect(trendsRevenuePaise(report, { clinicWide: true })).toBe(140000);
    expect(trendsRevenueLabel({ clinicWide: true, partnerSplit: true, ownLabel: 'BM' })).toBe('Billed');
    expect(trendsRevenueLabel({ clinicWide: true, partnerSplit: false, ownLabel: 'BM' })).toBe('Billed');
  });

  it("keeps a therapist's own figure as it was", () => {
    expect(trendsRevenuePaise(report, { clinicWide: false, therapistId: 't1' })).toBe(33000);
    expect(trendsRevenueLabel({ clinicWide: false, partnerSplit: true, ownLabel: 'BM' })).toBe('Post-Tax BM');
    expect(trendsRevenueLabel({ clinicWide: false, partnerSplit: false, ownLabel: 'BM' })).toBe('Revenue');
  });

  it('is zero for a therapist with no visits that month', () => {
    expect(trendsRevenuePaise(report, { clinicWide: false, therapistId: 'other' })).toBe(0);
    expect(trendsRevenuePaise(report, { clinicWide: false })).toBe(0);
  });
});
