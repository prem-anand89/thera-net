import { describe, expect, it } from 'vitest';
import { isMonthTab } from './import/xlsxReader';

describe('isMonthTab', () => {
  it('takes any month, short or long, with or without a year', () => {
    for (const name of ['April', 'apr', ' Sept 2026', 'December-26', 'Jan’27', 'July']) expect(isMonthTab(name), name).toBe(true);
  });
  it('leaves summaries and other tabs alone', () => {
    for (const name of ['Summary', 'April Shared Sessions', 'Marketing', 'Mayank', 'Sheet1', 'Q1 2026']) expect(isMonthTab(name), name).toBe(false);
  });
});
