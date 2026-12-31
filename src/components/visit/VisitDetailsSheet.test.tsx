// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const update = vi.fn();
let visit: Record<string, unknown>;
const earlier = { id: 'v0', patientId: 'p1', visitDate: '2026-12-20', condition: 'Shoulder pain', treatmentIds: ['t1', 't2'], treatmentNotes: 'FM', deleted: false };
let visits: unknown[];
let fileCondition: string | null;

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));
vi.mock('@/services', () => ({
  repos: {
    visits: { get: async () => visit, list: async () => visits },
    patients: { get: async () => ({ id: 'p1', name: 'Asha', primaryCondition: fileCondition }) },
    treatmentCatalog: {
      list: async () => [
        { id: 't1', name: 'MFR', active: true },
        { id: 't2', name: 'Taping', active: true },
        { id: 't3', name: 'Old one', active: false },
      ],
    },
  },
  dashboardService: { treatmentUsageCounts: async () => [] },
  visitService: { updateBilling: (...a: unknown[]) => update(...a) },
}));
vi.mock('dexie-react-hooks', async () => {
  const { useEffect, useState } = await import('react');
  return {
    useLiveQuery: (q: () => Promise<unknown>, deps: unknown[]) => {
      const [value, setValue] = useState<unknown>();
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => void q().then(setValue), deps);
      return value;
    },
  };
});

import { VisitDetailsSheet } from './VisitDetailsSheet';

describe('VisitDetailsSheet', () => {
  beforeEach(() => {
    visit = { id: 'v1', patientId: 'p1', visitDate: '2026-12-31', condition: null, treatmentIds: [], treatmentNotes: null, deleted: false, invoiceId: 'inv' };
    visits = [visit, earlier];
    fileCondition = 'Knee pain';
    update.mockReset().mockResolvedValue({});
  });
  afterEach(cleanup);

  it('starts from the condition on file; same as last visit and Save send only the two, never the bill', async () => {
    const close = vi.fn();
    render(<VisitDetailsSheet visitId="v1" onClose={close} />);
    expect(await screen.findByRole('button', { name: 'Knee pain' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Old one' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '↺ Same as last visit: MFR, Taping — FM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Taping' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(update).toHaveBeenCalledWith('v1', { condition: 'Knee pain', treatmentIds: ['t1'], treatmentNotes: 'FM' });
  });

  it('asks for the condition in words for a patient with none, and offers no last visit', async () => {
    fileCondition = null;
    visits = [visit];
    render(<VisitDetailsSheet visitId="v1" onClose={vi.fn()} />);
    expect(await screen.findByRole('textbox', { name: 'Condition for this visit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Same as last visit/ })).toBeNull();
  });

  it('stays open and says why when saving fails', async () => {
    update.mockRejectedValue(new Error('No permission'));
    const close = vi.fn();
    render(<VisitDetailsSheet visitId="v1" onClose={close} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
  });
});
