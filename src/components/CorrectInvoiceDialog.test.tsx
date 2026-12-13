// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: <T,>(fn: () => Promise<T> | T, deps: unknown[] = []) => {
    const [value, setValue] = useState<T | undefined>(undefined);
    useEffect(() => {
      let live = true;
      void Promise.resolve(fn()).then((v) => live && setValue(v));
      return () => { live = false; };
    }, deps); // eslint-disable-line react-hooks/exhaustive-deps
    return value;
  },
}));
vi.mock('@/features/visits/EditVisitModal', () => ({
  EditVisitModal: ({ visitId, setError }: { visitId: string; setError?: (msg: string | null) => void }) => (
    <div>
      <span>editing {visitId}</span>
      <button type="button" onClick={() => setError?.('Visit save failed')}>trigger edit error</button>
    </div>
  ),
}));
const issueProps = vi.fn();
vi.mock('@/components/IssueInvoiceDialog', () => ({ IssueInvoiceDialog: (p: unknown) => { issueProps(p); return <div>issue dialog</div>; } }));

const visit = (id: string, date: string, bill = 100000, patientId = 'p1') => ({
  id, clinicId: 'c1', patientId, visitDate: date, actualBillPaise: bill, invoiceId: null, deleted: false,
});
let currentVisits: Record<string, ReturnType<typeof visit>> = {};
const patients: Record<string, { id: string; name: string }> = {
  p1: { id: 'p1', name: 'Ananya' },
  p2: { id: 'p2', name: 'Rohan' },
};
const voidInvoice = vi.fn(async () => undefined);
vi.mock('@/services', () => ({
  repos: {
    visits: {
      listByInvoiceId: async () => Object.values(currentVisits),
      get: async (id: string) => currentVisits[id],
    },
    patients: {
      get: async (id: string) => patients[id],
    },
    visitItems: { listByVisitIds: async () => [{ visitId: 'v1', serviceName: 'Physio', deleted: false }, { visitId: 'v2', serviceName: 'Physio', deleted: false }] },
    payments: { listByVisit: async (id: string) => (id === 'v1' ? [{ amountPaise: 100000 }] : []) },
  },
  invoiceService: { voidInvoice: (...a: unknown[]) => (voidInvoice as (...x: unknown[]) => unknown)(...a) },
}));

import { CorrectInvoiceDialog } from './CorrectInvoiceDialog';

const invoice = { id: 'i1', clinicId: 'c1', invoiceNo: 'BM/1', patientSnapshot: { name: 'Ananya' } } as never;
afterEach(() => {
  cleanup();
  issueProps.mockClear();
  voidInvoice.mockClear();
  currentVisits = { v1: visit('v1', '2026-12-01'), v2: visit('v2', '2026-12-02') };
});
currentVisits = { v1: visit('v1', '2026-12-01'), v2: visit('v2', '2026-12-02') };

describe('CorrectInvoiceDialog', () => {
  it('needs a reason, voids, then lists the same visits to edit and bill again together', async () => {
    render(<CorrectInvoiceDialog invoice={invoice} receivedPaise={100000} onClose={() => {}} returnTo="/ledger" />);
    const go = screen.getByRole('button', { name: 'Void and correct' });
    expect(go).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox'), 'Wrong dates');
    await userEvent.click(go);
    expect(voidInvoice).toHaveBeenCalledWith('i1', 'Wrong dates');
    const list = await screen.findByTestId('correct-visits');
    expect(within(list).getAllByRole('button', { name: 'Edit' })).toHaveLength(2);
    await userEvent.click(within(list).getAllByRole('button', { name: 'Edit' })[0]);
    expect(screen.getByText('editing v1')).toBeInTheDocument();
  });

  it('bills the visits again together and does not default to Collected now while one is unpaid', async () => {
    render(<CorrectInvoiceDialog invoice={invoice} receivedPaise={100000} onClose={() => {}} returnTo="/ledger" />);
    await userEvent.type(screen.getByRole('textbox'), 'Wrong dates');
    await userEvent.click(screen.getByRole('button', { name: 'Void and correct' }));
    await screen.findByTestId('correct-visits');
    await userEvent.click(screen.getByRole('button', { name: 'Bill these visits again' }));
    expect(issueProps).toHaveBeenLastCalledWith(expect.objectContaining({ target: expect.objectContaining({ visitIds: ['v1', 'v2'], alreadyCollected: false }) }));
  });

  it('uses the current patient name when all billable visits were moved to another patient', async () => {
    currentVisits = { v1: visit('v1', '2026-12-01', 100000, 'p2'), v2: visit('v2', '2026-12-02', 100000, 'p2') };
    render(<CorrectInvoiceDialog invoice={invoice} receivedPaise={100000} onClose={() => {}} returnTo="/ledger" />);
    await userEvent.type(screen.getByRole('textbox'), 'Wrong patient');
    await userEvent.click(screen.getByRole('button', { name: 'Void and correct' }));
    await screen.findByTestId('correct-visits');
    await userEvent.click(screen.getByRole('button', { name: 'Bill these visits again' }));
    expect(issueProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ target: expect.objectContaining({ patientId: 'p2', patientLabel: 'Rohan' }) })
    );
  });

  it('disables billing together and explains when visits were split across different patients', async () => {
    currentVisits = { v1: visit('v1', '2026-12-01', 100000, 'p1'), v2: visit('v2', '2026-12-02', 100000, 'p2') };
    render(<CorrectInvoiceDialog invoice={invoice} receivedPaise={100000} onClose={() => {}} returnTo="/ledger" />);
    await userEvent.type(screen.getByRole('textbox'), 'Split patient');
    await userEvent.click(screen.getByRole('button', { name: 'Void and correct' }));
    await screen.findByTestId('correct-visits');
    expect(screen.getByRole('button', { name: 'Bill these visits again' })).toBeDisabled();
    expect(screen.getByText(/different patients/i)).toBeInTheDocument();
  });

  it('shows errors passed back from EditVisitModal in Step 2', async () => {
    render(<CorrectInvoiceDialog invoice={invoice} receivedPaise={100000} onClose={() => {}} returnTo="/ledger" />);
    await userEvent.type(screen.getByRole('textbox'), 'Wrong dates');
    await userEvent.click(screen.getByRole('button', { name: 'Void and correct' }));
    const list = await screen.findByTestId('correct-visits');
    await userEvent.click(within(list).getAllByRole('button', { name: 'Edit' })[0]);
    await userEvent.click(screen.getByRole('button', { name: 'trigger edit error' }));
    expect(screen.getByText('Visit save failed')).toBeInTheDocument();
  });
});
