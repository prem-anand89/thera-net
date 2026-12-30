import { describe, expect, it } from 'vitest';
import { billShareText } from './billShareText';

const base = { invoiceNo: 'BM/1', patientName: 'Asha', clinicName: 'Demo Clinic', totalPaise: 120000, today: '2026-12-30' };

describe('billShareText', () => {
  it('says what was paid and what is due, with the day', () => {
    const text = billShareText({ ...base, ledger: { paidPaise: 50000, balancePaise: 70000 } });
    expect(text).toContain('₹1,200. Paid ₹500, balance due ₹700 as on 30/12');
  });
  it('adds nothing when paid, or before the payments are known', () => {
    expect(billShareText({ ...base, ledger: { paidPaise: 120000, balancePaise: 0 } })).not.toContain('balance');
    expect(billShareText(base)).not.toContain('balance');
  });
});
