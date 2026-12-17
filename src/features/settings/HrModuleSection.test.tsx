// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const clinicRef = { current: { id: 'c1', name: 'Beyond Mechanics', hrEnabled: false } as { id: string; name: string; hrEnabled?: boolean } };
let canHr = true;
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinicRef.current }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ can: () => canHr }) }));
vi.mock('@/services', () => ({ repos: { clinics: { get: vi.fn(), put: vi.fn() } } }));

import { HrModuleSection } from './HrModuleSection';

beforeEach(() => {
  canHr = true;
});
afterEach(cleanup);

const sw = () => screen.getByRole('switch', { name: /Enable HR & Expenses module/ });

describe('HR & Expenses switch while HR is still being built', () => {
  it('the testing clinics can switch it on', () => {
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: false };
    render(<HrModuleSection />);
    expect(sw()).toBeEnabled();
    expect(screen.queryByText('Coming soon')).toBeNull();
  });

  it('any other clinic sees it disabled with Coming soon', () => {
    clinicRef.current = { id: 'c2', name: 'Apex Physio', hrEnabled: false };
    render(<HrModuleSection />);
    expect(sw()).toBeDisabled();
    expect(sw()).not.toBeChecked();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
  });

  it('a clinic outside the list that already has HR on keeps it and can turn it off', () => {
    clinicRef.current = { id: 'c3', name: 'Apex Physio', hrEnabled: true };
    render(<HrModuleSection />);
    expect(sw()).toBeChecked();
    expect(sw()).toBeEnabled();
    expect(screen.queryByText('Coming soon')).toBeNull();
  });
});
