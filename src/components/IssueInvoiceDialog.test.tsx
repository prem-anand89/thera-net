// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('dexie-react-hooks', async () => {
  const { useEffect, useState } = await import('react');
  return {
    useLiveQuery: (q: () => unknown, deps: unknown[] = []) => {
      const [value, setValue] = useState<unknown>(undefined);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => void Promise.resolve(q()).then(setValue), [...deps, clinicRow.current]);
      return value;
    },
  };
});
vi.mock('@/features/invoices/BillReadyActions', () => ({
  BillReadyActions: ({ doneLabel, onDone }: { doneLabel?: string; onDone: () => void }) => <button type="button" onClick={onDone}>{doneLabel}</button>,
}));
const perms = { isAdmin: true };
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canViewClinicalNotes: true, isAdmin: perms.isAdmin }) }));
const clinicRow = { current: { id: 'c1', address: '12 MG Road' } as { id: string; address: string | null } };
const putClinic = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

const setStatus = vi.fn();
const collectInvoiceNow = vi.fn();
const issueForVisit = vi.fn(async () => ({ id: 'inv-1', invoiceNo: 'BM/26-27/0001' }));
const issueForVisits = vi.fn(async () => ({ id: 'inv-2', invoiceNo: 'BM/26-27/0002' }));
const previewLineItems = vi.fn(async () => ({ lineItems: [], totalPaise: 50000 }));
vi.mock('@/services', () => ({
  repos: {
    visits: { get: () => undefined },
    clinics: { get: () => clinicRow.current, put: (...a: unknown[]) => putClinic(...a) },
    consultationNotes: { getByVisitId: () => undefined, listByPatient: () => [] },
    treatmentCatalog: { list: () => [] },
  },
  invoiceService: {
    visitsOnInvoice: async () => [],
    previewLineItems: (...a: unknown[]) => (previewLineItems as (...x: unknown[]) => unknown)(...a),
    issueForVisit: (...a: unknown[]) => (issueForVisit as (...x: unknown[]) => unknown)(...a),
    issueForVisits: (...a: unknown[]) => (issueForVisits as (...x: unknown[]) => unknown)(...a),
  },
  paymentService: {
    setStatus: (...a: unknown[]) => setStatus(...a),
    collectInvoiceNow: (...a: unknown[]) => collectInvoiceNow(...a),
  },
}));

import { IssueInvoiceDialog } from './IssueInvoiceDialog';

const target = { visitId: 'v1', patientId: 'p1', patientLabel: 'Ananya', serviceLabel: 'Physio', isPackage: false };

async function issueIt() {
  render(<IssueInvoiceDialog clinicId="c1" target={target} onClose={() => {}} returnTo="/ledger" />);
  await userEvent.click(await screen.findByRole('button', { name: /^Give bill ·/ }));
}

describe('IssueInvoiceDialog payment status', () => {
  beforeEach(() => {
    setStatus.mockReset();
    collectInvoiceNow.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(cleanup);

  it('warns, and offers Retry, when the payment status could not be saved', async () => {
    collectInvoiceNow.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    await issueIt();
    expect(await screen.findByRole('alert')).toHaveTextContent(/payment could not be recorded/);
    expect(screen.getByRole('button', { name: 'Close anyway' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(collectInvoiceNow).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  it('marks the invoice outstanding before recording cash, so a failure never leaves it reading as paid', async () => {
    collectInvoiceNow.mockRejectedValue(new Error('offline'));
    await issueIt();
    await screen.findByRole('alert');
    expect(setStatus).toHaveBeenCalledWith('inv-1', 'c1', 'outstanding');
    expect(setStatus.mock.invocationCallOrder[0]).toBeLessThan(collectInvoiceNow.mock.invocationCallOrder[0]);
  });

  it('shows no warning when the status saves', async () => {
    collectInvoiceNow.mockResolvedValue(undefined);
    await issueIt();
    expect(await screen.findByText('Bill BM/26-27/0001 is ready')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('IssueInvoiceDialog with several visits', () => {
  beforeEach(() => {
    issueForVisit.mockClear();
    issueForVisits.mockClear();
    previewLineItems.mockClear();
    collectInvoiceNow.mockReset().mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it('previews and issues one invoice for all the selected visits, then collects it', async () => {
    const multi = { ...target, visitIds: ['v1', 'v2', 'v3'], serviceLabel: '3 visits' };
    render(<IssueInvoiceDialog clinicId="c1" target={multi} onClose={() => {}} returnTo="/patients" />);
    const give = await screen.findByRole('button', { name: 'Give bill · ₹500' });
    expect(previewLineItems).toHaveBeenCalledWith(['v1', 'v2', 'v3']);
    await userEvent.click(give);
    expect(issueForVisits).toHaveBeenCalledWith(['v1', 'v2', 'v3'], 'UPI', null);
    expect(issueForVisit).not.toHaveBeenCalled();
    expect(collectInvoiceNow).toHaveBeenCalledTimes(1);
  });
});

describe('IssueInvoiceDialog, one window', () => {
  afterEach(cleanup);
  const line = (serviceName: string, totalPaise: number) => ({ serviceName, totalPaise, sessionCount: 1, sessionDates: ['2026-12-31'] });

  it('shows the lines and total the bill will carry before the only tap that makes it', async () => {
    previewLineItems.mockResolvedValue({ lineItems: [line('Manual Therapy', 70000)] as never[], totalPaise: 70000 });
    issueForVisit.mockClear();
    render(<IssueInvoiceDialog clinicId="c1" target={target} onClose={() => {}} returnTo="/ledger" />);
    const give = await screen.findByRole('button', { name: 'Give bill · ₹700' });
    expect(screen.getByTestId('bill-lines')).toHaveTextContent('Manual Therapy');
    expect(issueForVisit).not.toHaveBeenCalled();
    await userEvent.click(give);
    expect(issueForVisit).toHaveBeenCalledTimes(1);
  });

  it('keeps the insurance details folded until asked for', async () => {
    render(<IssueInvoiceDialog clinicId="c1" target={target} onClose={() => {}} returnTo="/ledger" />);
    const fold = await screen.findByRole('button', { name: /Insurance details/ });
    expect(screen.queryByLabelText('Diagnosis')).toBeNull();
    await userEvent.click(fold);
    expect(screen.getByLabelText('Diagnosis')).toBeInTheDocument();
  });

  it('says why and holds the bill when its lines cannot be worked out', async () => {
    previewLineItems.mockRejectedValueOnce(new Error('This visit is already billed.'));
    render(<IssueInvoiceDialog clinicId="c1" target={target} onClose={() => {}} returnTo="/ledger" />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Give bill' })).toBeDisabled();
  });
});

describe('IssueInvoiceDialog missing clinic address', () => {
  afterEach(() => {
    cleanup();
    clinicRow.current = { id: 'c1', address: '12 MG Road' };
    perms.isAdmin = true;
    putClinic.mockReset();
  });
  const open = () => render(<IssueInvoiceDialog clinicId="c1" target={target} onClose={() => {}} returnTo="/ledger" />);

  it('shows nothing when the clinic has an address', async () => {
    open();
    expect(await screen.findByRole('button', { name: /^Give bill ·/ })).toBeEnabled();
    expect(screen.queryByTestId('address-missing')).toBeNull();
  });

  it('an admin is asked for the address in place, and cannot review until it is saved', async () => {
    clinicRow.current = { id: 'c1', address: null };
    open();
    expect(await screen.findByTestId('address-missing')).toHaveTextContent(/prints on every bill/);
    expect(screen.getByRole('button', { name: /^Give bill/ })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Clinic address'), '12 MG Road, Pune');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(putClinic).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1', address: '12 MG Road, Pune' }));
  });

  it('someone who cannot edit the clinic is told who to ask, and is not held up', async () => {
    clinicRow.current = { id: 'c1', address: '  ' };
    perms.isAdmin = false;
    open();
    expect(await screen.findByTestId('address-missing')).toHaveTextContent(/Ask an admin/);
    expect(await screen.findByRole('button', { name: /^Give bill ·/ })).toBeEnabled();
  });
});
