import { describe, expect, it } from 'vitest';
import { csvAmount, hasPayslipContent, payRegisterCsv } from './payRegister';

const row = { name: 'Rani, S', planText: 'Fixed ₹20,000', visits: 40, netRevenuePaise: 5000000, earningsPaise: 3476000, deductionsPaise: 100050, netPayPaise: 3375950, paidPaise: 1000000, duePaise: 2375950 };

describe('payRegisterCsv', () => {
  it('writes raw numeric amounts, a currency column, a status and a byte order mark', () => {
    const csv = payRegisterCsv({ year: 2026, month: 11, currency: 'INR', locked: true, rows: [row] });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe('Month,Status,Therapist,Pay plan,Visits,Net revenue,Earnings,Deductions,Net pay,Paid,Balance,Currency');
    expect(lines[1]).toBe('2026-11,Locked,"Rani, S",Fixed ₹20,000,40,50000.00,34760.00,1000.50,33759.50,10000.00,23759.50,INR'.replace('Fixed ₹20,000', '"Fixed ₹20,000"'));
    expect(lines[2]).toBe('2026-11,Locked,Total,,,,34760.00,1000.50,33759.50,10000.00,23759.50,INR');
  });

  it('marks an unlocked month as provisional', () => {
    const csv = payRegisterCsv({ year: 2026, month: 3, currency: 'INR', locked: false, rows: [] });
    expect(csv).toContain('Open (provisional)');
  });

  it('formats plain two-decimal numbers', () => {
    expect(csvAmount(150000)).toBe('1500.00');
    expect(csvAmount(-250)).toBe('-2.50');
  });
});

describe('hasPayslipContent', () => {
  it('skips someone with nothing on the month', () => {
    expect(hasPayslipContent({ netPayPaise: 0, visits: 0, adjustmentCount: 0, earningsLineCount: 0 })).toBe(false);
    expect(hasPayslipContent({ netPayPaise: 0, visits: 3, adjustmentCount: 0, earningsLineCount: 0 })).toBe(true);
    expect(hasPayslipContent({ netPayPaise: 0, visits: null, adjustmentCount: 1, earningsLineCount: 0 })).toBe(true);
  });
});

describe('payRegisterCsv cells', () => {
  it('keeps a name that looks like a formula as text, leaves negative amounts as numbers and rounds shared visits', () => {
    const csv = payRegisterCsv({ year: 2026, month: 6, currency: 'INR', locked: true, rows: [
      { name: '=HYPERLINK("x")', planText: null, visits: 3.3333, netRevenuePaise: null, earningsPaise: 0, deductionsPaise: 0, netPayPaise: 0, paidPaise: 1000, duePaise: -1000 },
    ] });
    const line = csv.split('\r\n')[1];
    expect(line).toContain(`"'=HYPERLINK(""x"")"`);
    expect(line).toContain(',3.33,');
    expect(line).toContain(',-10.00,');
  });
});
