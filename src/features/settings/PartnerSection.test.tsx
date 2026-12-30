// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Clinic } from '@/domain/types';

const clinicRef: { current: Partial<Clinic> } = { current: {} };
const put = vi.fn(async (row: Partial<Clinic>) => {
  clinicRef.current = row;
});
const recompute = vi.fn(async () => ({ updated: 3 }));
const count = vi.fn(async (_clinicId: string, _settings: unknown) => 0);

vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinicRef.current }));
vi.mock('@/services', () => ({
  repos: { clinics: { get: async () => clinicRef.current, put: (row: Partial<Clinic>) => put(row) } },
  visitService: {
    recomputeUninvoicedSplits: () => recompute(),
    countUninvoicedSplitChanges: (clinicId: string, settings: unknown) => count(clinicId, settings),
  },
}));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => null, publicLogoUrl: () => null }));

import { PartnerSection, partnerSplitChanged } from './BillingSections';
import { planAndAbove } from '@/domain/plans';

const base: Partial<Clinic> = {
  id: 'c1',
  name: 'Physio Clinic',
  hasPartner: false,
  partnerCollects: false,
  partnerHospitalName: null,
  clinicSplitPct: 60,
  taxPct: 0,
  tdsBasis: 'gross_bill',
};

beforeEach(() => {
  clinicRef.current = { ...base };
  put.mockClear();
  recompute.mockReset();
  recompute.mockImplementation(async () => ({ updated: 3 }));
  count.mockReset();
  count.mockImplementation(async () => 0);
});
afterEach(cleanup);

describe('partnerSplitChanged', () => {
  it('turning partner mode on or off, or changing the split, tax or TDS basis, moves the split', () => {
    const b = { hasPartner: true, clinicSplitPct: 60, taxPct: 10, tdsBasis: 'gross_bill' as const };
    expect(partnerSplitChanged(b, { ...b })).toBe(false);
    expect(partnerSplitChanged(b, { ...b, hasPartner: false })).toBe(true);
    expect(partnerSplitChanged(b, { ...b, clinicSplitPct: 55 })).toBe(true);
    expect(partnerSplitChanged(b, { ...b, taxPct: 0 })).toBe(true);
    expect(partnerSplitChanged(b, { ...b, tdsBasis: 'clinic_share' })).toBe(true);
    expect(partnerSplitChanged({ ...b, hasPartner: undefined }, { ...b, hasPartner: false })).toBe(false);
  });
});

describe('PartnerSection below the plan that includes the partner split', () => {
  it('still shows the card, with the switch disabled and the plan that has it', () => {
    render(<PartnerSection onDirtyChange={vi.fn()} allowed={false} />);
    expect(screen.getByRole('switch', { name: 'We work with a partner' })).toBeDisabled();
    expect(screen.getByText(new RegExp(`Available on ${planAndAbove('revenueSplit')}`))).toBeInTheDocument();
  });

  it('a clinic that still has partner mode on can turn it off, which re-applies the split', async () => {
    clinicRef.current = { ...base, hasPartner: true, partnerCollects: true, partnerHospitalName: 'City Hospital' };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed={false} />);
    expect(screen.getByText(/Partner mode is still on for this clinic \(City Hospital\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off partner mode' }));
    await waitFor(() => expect(recompute).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toMatchObject({ hasPartner: false, partnerCollects: false });
  });
});

describe('PartnerSection on a plan with the partner split', () => {
  it('shows the card with partner mode off, and no partner fields until it is turned on', () => {
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    expect(screen.getByRole('switch', { name: 'We work with a partner' })).not.toBeChecked();
    expect(screen.queryByLabelText('Partner name')).toBeNull();
  });

  it('turning partner mode on saves immediately, re-applies the split, and shows every partner setting', async () => {
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    fireEvent.click(screen.getByRole('switch', { name: 'We work with a partner' }));
    await waitFor(() => expect(recompute).toHaveBeenCalledTimes(1));
    expect(await screen.findByLabelText('Partner name')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'The partner collects patient payments' })).not.toBeChecked();
    expect(screen.getByText(/Your share %/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Partner name'), { target: { value: 'City Hospital' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith(expect.objectContaining({ hasPartner: true, partnerHospitalName: 'City Hospital' })));
  });

  it('keeps the report column names and the TDS basis under More options, closed unless already customised', () => {
    clinicRef.current = { ...base, hasPartner: true, partnerHospitalName: 'City Hospital', taxPct: 10 };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    expect(screen.queryByText(/Your share label/)).toBeNull();
    expect(screen.queryByText('TDS basis')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByText(/Your share label/)).toBeInTheDocument();
    expect(screen.getByText(/Partner share label/)).toBeInTheDocument();
    expect(screen.getByText('TDS basis')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fewer options' }));
    expect(screen.queryByText(/Your share label/)).toBeNull();
  });

  it('More options opens by itself when a label or the TDS basis has been customised', () => {
    clinicRef.current = { ...base, hasPartner: true, partnerShareLabel: 'Hospital', taxPct: 10 };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    expect(screen.getByText(/Partner share label/)).toBeInTheDocument();
  });

  it('with no tax %, More options holds only the report column names', () => {
    clinicRef.current = { ...base, hasPartner: true, partnerHospitalName: 'City Hospital', taxPct: 0 };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByText(/Your share label/)).toBeInTheDocument();
    expect(screen.queryByText('TDS basis')).toBeNull();
  });

  it('renaming the partner alone saves without re-applying the split', async () => {
    clinicRef.current = { ...base, hasPartner: true, partnerHospitalName: 'City Hospital' };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    fireEvent.change(screen.getByLabelText('Partner name'), { target: { value: 'City Hospital Group' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(recompute).not.toHaveBeenCalled();
  });

  it('renaming the partner never counts visits or asks', async () => {
    clinicRef.current = { ...base, hasPartner: true, partnerHospitalName: 'City Hospital' };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    fireEvent.change(screen.getByLabelText('Partner name'), { target: { value: 'City Hospital Group' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(count).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('PartnerSection asks before it rewrites visits not yet invoiced', () => {
  it('a split change that touches visits asks with the number, counted against the unsaved settings', async () => {
    count.mockImplementation(async () => 4);
    clinicRef.current = { ...base, hasPartner: true, partnerHospitalName: 'City Hospital' };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    fireEvent.change(screen.getByRole('spinbutton', { name: /Your share %/ }), { target: { value: '55' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'This recalculates 4 visits that have no invoice yet. Invoices already issued stay as they are.'
    );
    expect(count).toHaveBeenCalledWith('c1', expect.objectContaining({ hasPartner: true, clinicSplitPct: 55 }));
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save and update' }));
    await waitFor(() => expect(recompute).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toMatchObject({ clinicSplitPct: 55 });
  });

  it('Cancel in the dialog saves nothing', async () => {
    count.mockImplementation(async () => 1);
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    fireEvent.click(screen.getByRole('switch', { name: 'We work with a partner' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('This recalculates 1 visit that has no invoice yet.');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(put).not.toHaveBeenCalled();
    expect(recompute).not.toHaveBeenCalled();
  });

  it('turning partner mode off from a lower plan asks too when visits change', async () => {
    count.mockImplementation(async () => 2);
    clinicRef.current = { ...base, hasPartner: true, partnerHospitalName: 'City Hospital' };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn off partner mode' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('This recalculates 2 visits');
    expect(count).toHaveBeenCalledWith('c1', expect.objectContaining({ hasPartner: false }));
    expect(put).not.toHaveBeenCalled();
  });

  it('if updating the visits fails after the save, it says so and offers to try again', async () => {
    recompute.mockImplementationOnce(async () => {
      throw new Error('disk full');
    });
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    fireEvent.click(screen.getByRole('switch', { name: 'We work with a partner' }));
    expect(await screen.findByText(/Settings saved, but visits not yet invoiced were not updated/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Update visits again' }));
    await waitFor(() => expect(recompute).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Applied the new split to 3/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update visits again' })).toBeNull();
  });
});

describe('Who collects patient payments', () => {
  it('is a switch named after the partner, and saves partnerCollects', async () => {
    clinicRef.current = { ...base, hasPartner: true, partnerHospitalName: 'City Hospital' };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    const toggle = screen.getByRole('switch', { name: 'City Hospital collects patient payments' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][0]).toMatchObject({ partnerCollects: true });
  });
});

describe('PartnerSection: a different split by place', () => {
  it('offers Home only when the clinic sees patients at home, and saves "Clinic keeps 100%"', async () => {
    clinicRef.current = { ...base, hasPartner: true, partnerHospitalName: 'City Hospital', careLocations: ['clinic'] };
    const { unmount } = render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    expect(screen.queryByTestId('place-splits')).toBeNull();
    unmount();

    clinicRef.current = { ...base, hasPartner: true, partnerHospitalName: 'City Hospital', careLocations: ['clinic', 'home'] };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    expect(screen.getByTestId('place-splits')).toBeInTheDocument();
    expect(screen.queryByLabelText('Inpatient')).toBeNull();
    fireEvent.change(screen.getByLabelText('Home visits'), { target: { value: 'keep_all' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith(expect.objectContaining({ placeSplits: { home: { mode: 'keep_all' } } }))
    );
    await waitFor(() => expect(recompute).toHaveBeenCalled());
  });

  it('"A different split" starts from the clinic split and saves its own percentages', async () => {
    clinicRef.current = { ...base, hasPartner: true, careLocations: ['clinic', 'home'], taxPct: 0 };
    render(<PartnerSection onDirtyChange={vi.fn()} allowed />);
    fireEvent.change(screen.getByLabelText('Home visits'), { target: { value: 'own' } });
    const pct = screen.getAllByLabelText('Your share %').at(-1) as HTMLInputElement;
    expect(pct.value).toBe('60');
    fireEvent.change(pct, { target: { value: '85' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith(
        expect.objectContaining({ placeSplits: { home: { mode: 'own', clinicSplitPct: 85, taxPct: 0, tdsBasis: 'gross_bill' } } })
      )
    );
  });

  it('a change to a place rule counts as a split change, so visits are re-applied', () => {
    const b = { hasPartner: true, clinicSplitPct: 60, taxPct: 0, tdsBasis: 'gross_bill' as const };
    expect(partnerSplitChanged(b, { ...b, placeSplits: { home: { mode: 'keep_all' } } })).toBe(true);
    expect(partnerSplitChanged(b, { ...b, placeSplits: { home: { mode: 'same' } } })).toBe(false);
  });
});

describe('the share and the tax stay between 0 and 100', () => {
  it('a slip like 150 or -10 can never be saved', async () => {
    clinicRef.current = { ...base, hasPartner: true, careLocations: ['clinic'] };
    render(<PartnerSection onDirtyChange={() => {}} allowed />);
    const [share, tax] = screen.getAllByRole('spinbutton') as HTMLInputElement[];
    fireEvent.change(share, { target: { value: '150' } });
    expect(share.value).toBe('100');
    fireEvent.change(tax, { target: { value: '-10' } });
    expect(tax.value).toBe('0');
    fireEvent.change(tax, { target: { value: '110' } });
    expect(tax.value).toBe('100');
  });
});
