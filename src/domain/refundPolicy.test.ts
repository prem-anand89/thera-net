import { describe, expect, it } from 'vitest';
import { REFUND_POLICY_OPTIONS, refundLine } from './refundPolicy';

describe('refundLine', () => {
  it('keeps the original line for a clinic that never chose', () => {
    expect(refundLine({})).toBe('All payments are final and non-refundable.');
    expect(refundLine({ refundPolicy: 'none' })).toBe(refundLine({}));
  });
  it('prints the chosen line, or nothing', () => {
    expect(refundLine({ refundPolicy: 'allowed' })).toBe("Refunds are given at the clinic's discretion.");
    expect(refundLine({ refundPolicy: 'no_line' })).toBeNull();
    expect(REFUND_POLICY_OPTIONS.map((o) => o.value)).toEqual(['none', 'allowed', 'no_line']);
  });
});
