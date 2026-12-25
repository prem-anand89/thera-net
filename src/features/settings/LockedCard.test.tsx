// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { planAndAbove } from '@/domain/plans';

let isAdmin = true;
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Apex' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin }) }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ tier: 'lite', enforcementEnabled: true, planPending: false, visitCapPerMonth: 50, visitsThisMonth: 0 }) }));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { open: async () => [], send: vi.fn() } }));

import { LockedCard, LockedPrintScreen } from './settingsShared';

describe('locked sections', () => {
  beforeEach(() => {
    isAdmin = true;
  });
  afterEach(cleanup);

  it('keeps the card, with its title, one line naming the plan, and what you would get', () => {
    const { container } = render(<LockedCard id="settings-card-billing-invoicing" title="Invoicing" feature="invoicing" />);
    expect(screen.getByRole('heading', { name: 'Invoicing' })).toBeInTheDocument();
    expect(screen.getByText(`Available on ${planAndAbove('invoicing')}.`)).toBeInTheDocument();
    // The anchor stays, so Settings search still lands on the card
    expect(container.querySelector('#settings-card-billing-invoicing')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See what you get' }));
    expect(screen.getByRole('dialog', { name: 'Bills and receipts' })).toBeInTheDocument();
  });

  it('a print page opened by someone who is not an admin names the plan and offers nothing', () => {
    isAdmin = false;
    render(<LockedPrintScreen feature="notePrinting" sectionLabel="Printing" />);
    expect(screen.getByText('Included in Solo and above.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'See what you get' })).toBeNull();
  });
});
