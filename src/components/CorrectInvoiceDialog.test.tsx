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
vi.mock('@/features/visits/EditVisitModal', () => ({ EditVisitModal: ({ visitId }: { visitId: string }) => <div>editing {visitId}</div> }));
const issueProps = vi.fn();
vi.mock('@/components/IssueInvoiceDialog', () => ({ IssueInvoiceDialog: (p: unknown) => { issueProps(p); return <div>issue dialog</div>; } }));

const visit = (id: string, date: string, bill = 100000) => ({ id, clinicId: 'c1', patientId: 'p1', visitDate: date, actualBillPaise: bill, invoiceId: null, deleted: false });
const voidInvoice = vi.fn(async () => undefined);
vi.mock('@/services', () => ({
  repos: {
    visits: {
      listByInvoiceId: async () => [visit('v1', '2026-12-01'), visit('v2', '2026-12-02')],
      get: async (id: string) => (id === 'v1' ? visit('v1', '2026-12-01') : visit('v2', '2026-12-02')),
    },
    visitItems: { listByVisitIds: async () => [{ visitId: 'v1', serviceName: 'Physio', deleted: false }, { visitId: 'v2', serviceName: 'Physio', deleted: false }] },
    payments: { listByVisit: async (id: string) => (id === 'v1' ? [{ amountPaise: 100000 }] : []) },
  },
  invoiceService: { voidInvoice: (...a: unknown[]) => (voidInvoice as (...x: unknown[]) => unknown)(...a) },
}));

import { CorrectInvoiceDialog } from './CorrectInvoiceDialog';

const invoice = { id: 'i1', clinicId: 'c1', invoiceNo: 'BM/1', patientSnapshot: { name: 'Ananya' } } as never;
afterEach(cleanup);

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
});
