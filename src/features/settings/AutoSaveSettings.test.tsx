// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Clinic } from '@/domain/types';

const clinicRef: { current: Partial<Clinic> } = { current: {} };
const put = vi.fn(async (row: Partial<Clinic>) => {
  clinicRef.current = row;
});
const countUninvoicedSplitChanges = vi.fn(async () => 0);
const recomputeUninvoicedSplits = vi.fn(async () => ({ updated: 0 }));

vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinicRef.current }));
vi.mock('@/services', () => ({
  repos: { clinics: { get: async () => clinicRef.current, put: (row: Partial<Clinic>) => put(row) } },
  visitService: {
    countUninvoicedSplitChanges: (...args: unknown[]) => countUninvoicedSplitChanges(...(args as [])),
    recomputeUninvoicedSplits: (...args: unknown[]) => recomputeUninvoicedSplits(...(args as [])),
  },
}));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => null, publicLogoUrl: () => null }));

import { AfterVisitSection } from './ClinicSections';
import { PartnerSection } from './BillingSections';

beforeEach(() => {
  clinicRef.current = {
    id: 'c1',
    name: 'Physio Clinic',
    clinicalDocsEnabled: false,
    enablePatientComms: true,
    googleReviewUrl: null,
    hepRequirePin: true,
    hasPartner: false,
    invoicePrefix: 'PC',
    fyStartMonth: 4,
  };
  put.mockClear();
  countUninvoicedSplitChanges.mockReset();
  countUninvoicedSplitChanges.mockResolvedValue(0);
  recomputeUninvoicedSplits.mockClear();
});

afterEach(cleanup);

describe('One way of saving in Settings (T3)', () => {
  it('a switch saves immediately without a Save button and shows "✓ Saved"', async () => {
    const onDirtyChange = vi.fn();
    render(<AfterVisitSection onDirtyChange={onDirtyChange} />);

    fireEvent.click(screen.getByRole('switch', { name: /Remind therapists to write clinical notes/i }));

    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toMatchObject({ clinicalDocsEnabled: true });
    expect(screen.getByText('✓ Saved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });

  it('a typed field still needs Save and marks the form dirty', async () => {
    const onDirtyChange = vi.fn();
    render(<AfterVisitSection onDirtyChange={onDirtyChange} />);

    fireEvent.change(screen.getByRole('textbox', { name: /Google review link/i }), {
      target: { value: 'https://g.page/r/example/review' },
    });

    expect(put).not.toHaveBeenCalled();
    expect(onDirtyChange).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toMatchObject({ googleReviewUrl: 'https://g.page/r/example/review' });
  });

  it('a confirm-guarded switch saves only after Confirm', async () => {
    countUninvoicedSplitChanges.mockResolvedValue(3);
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);

    fireEvent.click(screen.getByRole('switch', { name: /We work with a partner/i }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/recalculates 3 visits/i);
    expect(put).not.toHaveBeenCalled();

    // Cancel saves nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(put).not.toHaveBeenCalled();

    // Confirm saves hasPartner=true and recomputes splits.
    fireEvent.click(screen.getByRole('switch', { name: /We work with a partner/i }));
    const dialog2 = await screen.findByRole('dialog');
    fireEvent.click(within(dialog2).getByRole('button', { name: /Save and update/i }));

    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][0]).toMatchObject({ hasPartner: true });
    await waitFor(() => expect(recomputeUninvoicedSplits).toHaveBeenCalledTimes(1));
  });
});
