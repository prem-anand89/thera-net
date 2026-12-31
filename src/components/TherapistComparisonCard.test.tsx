// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { repeatVisits, monthlyNewCounts } = vi.hoisted(() => ({
  repeatVisits: vi.fn(async (_c: string, _m: unknown, id?: string) => ({ ratePct: id ? 50 : 61 })),
  monthlyNewCounts: vi.fn(async (_c: string, _d: Date, id?: string) => ({ newPackages: 1, newPatients: id ? 2 : 3 })),
}));
vi.mock('dexie-react-hooks', async () => {
  const { useEffect, useState } = await import('react');
  return {
    useLiveQuery: (fn: () => unknown, deps: unknown[]) => {
      const [v, set] = useState<unknown>();
      useEffect(() => { void Promise.resolve(fn()).then(set); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
      return v;
    },
  };
});
vi.mock('@/services', () => ({
  dashboardService: { repeatVisits, monthlyNewCounts },
  repos: { therapists: { list: async () => [{ id: 'a', name: 'Asha' }, { id: 'f', name: 'Farid' }] } },
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c' }) }));
vi.mock('@/components/useShowTherapistComparison', () => ({ useShowTherapistComparison: () => true }));
vi.mock('@/components/useTherapistUtilisation', () => ({ useTherapistUtilisation: () => undefined }));

import { TherapistComparisonCard } from './TherapistComparisonCard';

afterEach(cleanup);

const month = (m: number) => ({
  month: { year: 2026, month: m },
  rows: [['Asha', 3], ['Farid', 7]].map(([therapistName, n]) => ({ therapistName, netPostTaxPaise: (n as number) * 100000, billPaise: 0, patientsTreated: n, visitCount: n })),
  total: { netPostTaxPaise: 1000000, billPaise: 0, patientsTreated: 10, visitCount: 10 },
});

describe('TherapistComparisonCard', () => {
  it('puts the table first (highest net share on top), then contribution, then the charts, and a tap never scrolls the page', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<TherapistComparisonCard controlledTrend department="clinic" trendData={[month(10), month(11)] as never} chartMonthIndex={1} />);
    const table = screen.getByRole('table');
    const bar = screen.getByRole('region', { name: 'Contribution to revenue' });
    const charts = screen.getByTestId('therapist-trend-drilldown');
    expect(table.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.compareDocumentPosition(charts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Farid');
    fireEvent.click(within(bar).getByRole('button', { name: /Asha/ }));
    expect(charts).toHaveTextContent('Asha');
    fireEvent.click(within(table).getByRole('button', { name: /Farid/ }));
    expect(charts).toHaveTextContent('Farid');
    expect(scroll).not.toHaveBeenCalled();
    // Every count follows the department, and the Clinic row carries the clinic's own figures.
    await waitFor(() => expect(table).toHaveTextContent('61%'));
    expect(repeatVisits.mock.calls.every((c) => (c as unknown[])[3] === 'clinic')).toBe(true);
    expect(monthlyNewCounts.mock.calls.every((c) => (c as unknown[])[3] === 'clinic')).toBe(true);
    expect(within(table).getByText('Clinic').closest('tr')).toHaveTextContent('3');
  });
});
