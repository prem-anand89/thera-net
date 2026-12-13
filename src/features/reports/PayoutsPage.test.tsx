// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

let perms = { canViewTeamPay: true, canViewPayouts: true, canManageHr: true };
let clinic: Record<string, unknown> = { id: 'c1', fyStartMonth: 4, hasPartner: true, partnerHospitalName: 'Holistic', clinicSplitPct: 80, taxPct: 0, tdsBasis: 'gross_bill', careLocations: ['clinic'] };
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => undefined }));
vi.mock('./PartnerSettlement', () => ({ PartnerSettlementPanel: () => <div>partner panel</div> }));
vi.mock('./PayoutsOverview', () => ({
  PayoutsOverview: ({ onOpen }: { onOpen: (m: { year: number; month: number }, s: 'partner' | 'therapists') => void }) => (
    <button type="button" onClick={() => onOpen({ year: 2026, month: 8 }, 'partner')}>overview open August</button>
  ),
}));
vi.mock('./TherapistYearTable', () => ({ TherapistYearTable: () => <div>year table</div> }));
vi.mock('./TherapistEarningsCard', () => ({ TherapistEarningsCard: () => <div>therapist panel</div> }));

import { PayoutsPage } from './PayoutsPage';

afterEach(cleanup);

describe('PayoutsPage', () => {
  it('starts on the summary tab, opens a month into the partner section, and can show the therapist year', () => {
    const onSelectMonth = vi.fn();
    render(<PayoutsPage onSelectMonth={onSelectMonth} />);
    expect(screen.getByRole('button', { name: 'Summary' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'overview open August' }));
    expect(onSelectMonth).toHaveBeenCalledWith({ year: 2026, month: 8 });
    expect(screen.getByText('partner panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Therapist pay' }));
    expect(screen.getByText('therapist panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Whole year' }));
    expect(screen.getByText('year table')).toBeInTheDocument();
  });

  it('hides the inert Month picker on Summary (whole FY) and honours selectedMonth on Therapist pay', () => {
    render(<PayoutsPage selectedMonth={{ year: 2026, month: 10 }} />);
    expect(screen.queryByLabelText('Month')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Therapist pay' }));
    expect(screen.getByLabelText('Month')).toHaveValue('2026-10');
  });

  it('shows only therapist pay when the clinic has no partner', () => {
    clinic = { ...clinic, hasPartner: false };
    render(<PayoutsPage />);
    expect(screen.queryByRole('button', { name: /settlement/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Therapist pay' }));
    expect(screen.getByText('therapist panel')).toBeInTheDocument();
  });

  it('a different financial year moves the month into that year', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T06:00:00Z'));
    try {
      clinic = { ...clinic, hasPartner: true };
      render(<PayoutsPage initialSection="therapists" />);
      expect(screen.getByLabelText('Month')).toHaveValue('2026-12');
      fireEvent.change(screen.getByLabelText('Fiscal year'), { target: { value: '2025' } });
      // FY 2025-26 has ended: its last month (March 2026) is picked, and the heading follows.
      expect(screen.getByLabelText('Month')).toHaveValue('2026-3');
      expect(screen.getByText('March 2026', { selector: 'p' })).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Fiscal year'), { target: { value: '2026' } });
      expect(screen.getByLabelText('Month')).toHaveValue('2026-12');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens on last month in the first days of a month, across a year boundary too', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-02T06:00:00Z'));
      render(<PayoutsPage initialSection="therapists" />);
      expect(screen.getByLabelText('Month')).toHaveValue('2026-11');
      cleanup();
      vi.setSystemTime(new Date('2027-01-03T06:00:00Z'));
      render(<PayoutsPage initialSection="therapists" />);
      expect(screen.getByLabelText('Month')).toHaveValue('2026-12');
      cleanup();
      vi.setSystemTime(new Date('2027-04-04T06:00:00Z')); // April belongs to the new FY; March to the old one
      render(<PayoutsPage initialSection="therapists" />);
      expect(screen.getByLabelText('Month')).toHaveValue('2027-3');
    } finally {
      vi.useRealTimers();
    }
  });

  it('is for admins only', () => {
    perms = { canViewTeamPay: false, canViewPayouts: false, canManageHr: false };
    render(<PayoutsPage />);
    expect(screen.getByText(/Clinic plan and above/)).toBeInTheDocument();
    perms = { canViewTeamPay: true, canViewPayouts: true, canManageHr: true };
  });
});
