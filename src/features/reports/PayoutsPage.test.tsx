// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

let perms = { canViewTeamPay: true, canViewPayouts: true };
let clinic: Record<string, unknown> = { id: 'c1', fyStartMonth: 4, hasPartner: true, partnerHospitalName: 'Holistic', clinicSplitPct: 80, taxPct: 0, tdsBasis: 'gross_bill', careLocations: ['clinic'] };
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('./PartnerSettlement', () => ({ PartnerSettlementPanel: () => <div>partner panel</div> }));
vi.mock('./TherapistEarningsCard', () => ({ TherapistEarningsCard: () => <div>therapist panel</div> }));

import { PayoutsPage } from './PayoutsPage';

afterEach(cleanup);

describe('PayoutsPage', () => {
  it('shows the partner settlement first and switches to therapist pay', () => {
    render(<PayoutsPage />);
    expect(screen.getByText('partner panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Therapist pay' }));
    expect(screen.getByText('therapist panel')).toBeInTheDocument();
  });

  it('shows only therapist pay when the clinic has no partner', () => {
    clinic = { ...clinic, hasPartner: false };
    render(<PayoutsPage />);
    expect(screen.getByText('therapist panel')).toBeInTheDocument();
    expect(screen.queryByText('partner panel')).not.toBeInTheDocument();
  });

  it('is for admins only', () => {
    perms = { canViewTeamPay: false, canViewPayouts: false };
    render(<PayoutsPage />);
    expect(screen.getByText(/Clinic plan and above/)).toBeInTheDocument();
    perms = { canViewTeamPay: true, canViewPayouts: true };
  });
});
