// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

let isAdmin = true;
let used = 0;
let planPending = false;
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Apex', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin }) }));
vi.mock('@/app/useEntitlements', () => ({
  useEntitlements: () => ({ tier: 'lite', enforcementEnabled: true, planPending, visitCapPerMonth: 50, visitsThisMonth: used }),
}));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { open: async () => [], send: vi.fn() } }));

import { VisitCapNotice, VisitsUsedUp, nextMonthStart, useVisitsUsedUp } from './VisitCapNotice';

const Page = () => (useVisitsUsedUp() ? <VisitsUsedUp /> : <VisitCapNotice />);
const upgrade = () => screen.queryByRole('button', { name: 'Request upgrade' });

beforeEach(() => {
  isAdmin = true;
  planPending = false;
});
afterEach(cleanup);

describe('the monthly visit limit, 50 with 20 extra', () => {
  it('says nothing under 80%', () => {
    used = 39;
    const { container } = render(<Page />);
    expect(container).toBeEmptyDOMElement();
  });

  it('from 40 says how many are used', () => {
    used = 40;
    render(<Page />);
    expect(screen.getByRole('status')).toHaveTextContent('40 of 50 visits used this month on the Starter plan.');
    expect(upgrade()).toBeInTheDocument();
  });

  it('from 50 says how many more can be logged', () => {
    used = 50;
    render(<Page />);
    expect(screen.getByRole('status')).toHaveTextContent('50 of 50 visits used this month. You can log 20 more until');
  });

  it('at 69 one is left; at 70 the page says so instead of the form', () => {
    used = 69;
    const { rerender } = render(<Page />);
    expect(screen.getByRole('status')).toHaveTextContent('You can log 1 more');
    used = 70;
    rerender(<Page />);
    expect(screen.getByRole('heading', { name: 'This month’s visits are used up' })).toBeInTheDocument();
    expect(upgrade()).toBeInTheDocument();
  });

  it('a therapist or front desk login sees the count, with nothing to ask for', () => {
    isAdmin = false;
    used = 55;
    render(<Page />);
    expect(screen.getByRole('status')).toHaveTextContent('55 of 50');
    expect(upgrade()).toBeNull();
  });

  it('never blocks before the plan is known', () => {
    planPending = true;
    used = 90;
    const { container } = render(<Page />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names the day visits start again, over a year end too', () => {
    expect(nextMonthStart('2026-12-25')).toBe('1 January');
    expect(nextMonthStart('2027-02-28')).toBe('1 March');
  });
});
