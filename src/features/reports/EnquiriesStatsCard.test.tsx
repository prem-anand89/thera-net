// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { EnquiryJourney } from '@/domain/enquiryStats';

let journey: EnquiryJourney;
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <a>{children}</a> }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => ({ now: journey, before: null, open: { open: 5, callsOverdue: 2, notContacted: 1 } }) }));
vi.mock('@/services', () => ({ dashboardService: {} }));

import { EnquiriesStatsCard } from './EnquiriesStatsCard';

const base: EnquiryJourney = {
  asked: 20, booked: 12, toCome: 2, dueSoFar: 10, came: 9, backEligible: 8, cameBack: 6, tooSoon: 1,
  billedPaise: 1234500, repliedWithinDay: 17, stillOpen: 3, whyNot: [{ label: 'Cost', count: 4 }],
  questions: { total: 3, becameRequest: 1, answered: 2, droppedOut: 0, stillOpen: 0 },
  topics: [{ label: 'Fees', count: 3 }], addedByStaff: 15, cameOnline: 5,
};
const card = (showBilled: boolean) => (
  <EnquiriesStatsCard
    clinicId="c1" today="2026-12-28" timeZone="Asia/Kolkata" periodLabel="Dec 2026" showBilled={showBilled}
    allDepartments range={{ from: '2026-12-01', to: '2026-12-31' }} previous={null}
  />
);
afterEach(cleanup);

describe('Enquiries on Numbers', () => {
  it('shows the journey, what is open now and why people did not book', () => {
    journey = base;
    render(card(true));
    expect(screen.getByText('5 open now')).toBeInTheDocument();
    expect(screen.getByText('60%')).toBeInTheDocument();
    expect(screen.getByText('12 of 20 requests')).toBeInTheDocument();
    expect(screen.getByText('9 of 10')).toBeInTheDocument();
    expect(screen.getByText('6 of 8')).toBeInTheDocument();
    expect(screen.getByText('Billed from enquiries')).toBeInTheDocument();
    expect(screen.getByText('Cost')).toBeInTheDocument();
    expect(screen.getByText('Dec 2026, all departments')).toBeInTheDocument();
  });

  it('gives no percentage for under 10 requests, and no money to someone who may not see it', () => {
    journey = { ...base, asked: 4, booked: 3 };
    render(card(false));
    expect(screen.getByText('3 of 4')).toBeInTheDocument();
    expect(screen.queryByText(/%$/)).toBeNull();
    expect(screen.queryByText('Billed from enquiries')).toBeNull();
    expect(screen.getByText('Replied within a day')).toBeInTheDocument();
  });
});
