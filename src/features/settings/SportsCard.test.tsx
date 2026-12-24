// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Clinic } from '@/domain/types';

const put = vi.fn(async () => undefined);
let clinic = { id: 'c1', name: 'Clinic' } as Clinic;
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/services', () => ({ repos: { clinics: { get: async () => ({ ...clinic, phone: 'latest' }), put: (...a: unknown[]) => put(...(a as [])) } } }));

import { SportsCard } from './SportsCard';

afterEach(() => { cleanup(); put.mockClear(); clinic = { id: 'c1', name: 'Clinic' } as Clinic; });

describe('SportsCard', () => {
  it('without early access it shows Coming soon and cannot be turned on', () => {
    clinic = { ...clinic, sportsEnabled: true };
    render(<SportsCard />);
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'Sports pathway' });
    expect(toggle).toBeDisabled();
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(put).not.toHaveBeenCalled();
  });
  it('with early access it saves on the latest clinic row, for everyone', async () => {
    clinic = { ...clinic, earlyAccess: true, sportsEnabled: false };
    render(<SportsCard />);
    expect(screen.queryByText('Coming soon')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Sports pathway' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith(expect.objectContaining({ sportsEnabled: true, phone: 'latest' })));
  });
});
