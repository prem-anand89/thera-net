// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { ReferralStats } from '@/domain/referralStats';

const stats: ReferralStats = {
  total: 14,
  previousTotal: 15,
  sources: [
    { label: 'Doctor referral', newPatients: 11, before: 9, eligible: 10, cameBack: 7, billedPaise: 500000, patients: [{ id: 'p1', name: 'Sample One' }] },
    { label: 'Walk-in', newPatients: 2, before: 2, eligible: 0, cameBack: 0, billedPaise: 100000, patients: [{ id: 'p2', name: 'Sample Two' }] },
  ],
  notRecorded: [{ id: 'p3', name: 'Sample Three' }],
  people: [
    { key: 'a', name: 'Dr Rao', kind: 'Doctor referral', newPatients: 3, before: 1, lastReferral: '2026-12-20', quiet: false, billedPaise: 1 },
    { key: 'b', name: 'Dr Old', kind: 'Doctor referral', newPatients: 0, before: 0, lastReferral: '2025-06-02', quiet: true, billedPaise: 0 },
  ],
  monthly: [{ label: 'Doctor referral', counts: [9, 11] }, { label: 'Walk-in', counts: [2, 2] }, { label: 'Not recorded', counts: [4, 1] }],
  monthlyTotals: [15, 14],
};
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <a>{children}</a> }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => stats }));
vi.mock('@/services', () => ({ dashboardService: {} }));

import { ReferralSourcesCard } from './ReferralSourcesCard';

const card = (showBilled = true) => (
  <ReferralSourcesCard
    clinicId="c1" today="2026-12-28" range={{ from: '2026-12-01', to: '2026-12-31' }} previous={null}
    periodLabel="Dec 2026" windowLabel="Nov 2026 – Dec 2026" showBilled={showBilled}
    months={[
      { from: '2026-11-01', to: '2026-11-30', label: 'Nov', inProgress: false },
      { from: '2026-12-01', to: '2026-12-31', label: 'Dec', inProgress: true },
    ]}
  />
);
afterEach(cleanup);

describe('Referral sources on Numbers', () => {
  it('shows new patients, who came back (a % only from 10 people) and billed', () => {
    render(card());
    expect(screen.getByText('7 of 10')).toBeInTheDocument();
    expect(screen.getByText('(70%)')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Billed' })).toBeInTheDocument();
    const months = screen.getByRole('table', { name: /each month/ });
    expect(within(months).getByRole('rowheader', { name: 'Total' })).toBeInTheDocument();
  });

  it('starts the monthly chart and table at the first month with a new patient', () => {
    const kept = { monthly: stats.monthly, totals: stats.monthlyTotals };
    stats.monthly = [{ label: 'Walk-in', counts: [0, 2] }];
    stats.monthlyTotals = [0, 2];
    render(card());
    const table = screen.getByRole('table', { name: /each month/ });
    expect(within(table).queryByRole('columnheader', { name: 'Nov' })).toBeNull();
    expect(screen.getByText('since Dec')).toBeInTheDocument();
    Object.assign(stats, { monthly: kept.monthly, monthlyTotals: kept.totals });
  });

  it('opens the patients of a source, and of those with none', () => {
    render(card());
    expect(screen.queryByText('Sample One')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Doctor referral' })[0]);
    expect(screen.getByText('Sample One')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add sources' }));
    expect(screen.getByText('Sample Three')).toBeInTheDocument();
    expect(screen.queryByText('Sample One')).toBeNull();
  });

  it('lists people, marks a quiet one, and hides money from those who may not see it', () => {
    render(card(false));
    fireEvent.click(screen.getByRole('button', { name: 'By person' }));
    expect(screen.getByText('Dr Rao')).toBeInTheDocument();
    expect(screen.getByTitle(/over 60 days/)).toHaveTextContent('2025');
    expect(screen.queryByRole('columnheader', { name: 'Billed' })).toBeNull();
  });
});
