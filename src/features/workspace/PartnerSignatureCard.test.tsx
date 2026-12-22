// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const clinic = { id: 'c1', invoiceSignatory: 'partners' as string };
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('@/app/useClinicRole', () => ({ useClinicRole: () => ({ role: 'admin' }) }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => [{ id: 't1', userId: 'u1', active: true, signaturePath: null }] }));
vi.mock('@/services', () => ({ repos: { therapists: { list: vi.fn() } } }));

import { PartnerSignatureCard, OPEN_ACCOUNT_SIGNATURE_EVENT } from './PartnerSignatureCard';

describe('PartnerSignatureCard', () => {
  beforeEach(() => {
    localStorage.clear();
    clinic.invoiceSignatory = 'partners';
  });
  it('asks a partner for a signature and opens My account at it', () => {
    const heard = vi.fn();
    window.addEventListener(OPEN_ACCOUNT_SIGNATURE_EVENT, heard);
    render(<PartnerSignatureCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Add signature' }));
    expect(heard).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByTestId('partner-signature-card')).toBeNull();
  });
  it('stays away when the clinic signatory signs every bill', () => {
    clinic.invoiceSignatory = 'clinic';
    render(<PartnerSignatureCard />);
    expect(screen.queryByTestId('partner-signature-card')).toBeNull();
  });
});
