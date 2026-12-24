// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { isAclPathwayEnabled, setAclPathwayEnabled, setClinicSports } from '@/domain/sports/aclSwitch';
import type { Clinic } from '@/domain/types';

const put = vi.fn(async () => undefined);
let clinic = { id: 'c1', name: 'Clinic' } as Clinic;
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/services', () => ({ repos: { clinics: { get: async () => ({ ...clinic, phone: 'latest' }), put: (...a: unknown[]) => put(...(a as [])) } } }));

import { SportsCard } from './SportsCard';

afterEach(() => { cleanup(); put.mockClear(); setClinicSports(null); setAclPathwayEnabled(false); clinic = { id: 'c1', name: 'Clinic' } as Clinic; });

describe('SportsCard', () => {
  it('without the clinic setting it is a device switch and saves nothing to the clinic', () => {
    render(<SportsCard />);
    expect(screen.getByText(/this device only/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Sports pathway' }));
    expect(isAclPathwayEnabled()).toBe(true);
    expect(put).not.toHaveBeenCalled();
  });
  it('with the clinic setting it saves on the latest clinic row, for everyone', async () => {
    clinic = { ...clinic, sportsEnabled: false };
    render(<SportsCard />);
    expect(screen.getByText(/everyone in the clinic/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Sports pathway' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith(expect.objectContaining({ sportsEnabled: true, phone: 'latest' })));
  });
  it('the clinic setting wins over the device', () => {
    setAclPathwayEnabled(true);
    setClinicSports(false);
    expect(isAclPathwayEnabled()).toBe(false);
    setClinicSports(undefined);
    expect(isAclPathwayEnabled()).toBe(true);
  });
});
