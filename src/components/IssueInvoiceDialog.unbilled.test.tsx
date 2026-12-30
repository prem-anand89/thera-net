// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// useLiveQuery stand-in: runs the query once per deps change and resolves promises.
vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: <T,>(fn: () => Promise<T> | T, deps: unknown[] = []) => {
    const [value, setValue] = useState<T | undefined>(undefined);
    useEffect(() => {
      let live = true;
      void Promise.resolve(fn()).then((v) => live && setValue(v));
      return () => {
        live = false;
      };
    }, deps); // eslint-disable-line react-hooks/exhaustive-deps
    return value;
  },
}));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canViewClinicalNotes: true, isAdmin: true }) }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));

const day = (d: string) => d;
const visit = (id: string, visitDate: string, extra: Record<string, unknown> = {}) => ({
  id, clinicId: 'c1', patientId: 'p1', visitDate: day(visitDate), actualBillPaise: 100000, invoiceId: null, deleted: false,
  location: 'clinic', admissionId: null, packageGroupId: null, sessionIndex: null, packageTotal: null, ...extra,
});
let visits = [visit('v1', '2026-12-12'), visit('v2', '2026-12-01'), visit('v3', '2026-11-25'), visit('old', '2026-08-01')];
let paymentsByVisit: Record<string, { method: string; amountPaise: number; receivedDate?: string }[]> = {};
let settledTest = false;
const collectInvoiceNow = vi.fn(async () => undefined);
const clinic = { id: 'c1', address: '12 MG Road', timezone: 'Asia/Kolkata' };

const issueForVisit = vi.fn(async () => ({ id: 'inv-1', invoiceNo: 'BM/1' }));
const issueForVisits = vi.fn(async () => ({ id: 'inv-2', invoiceNo: 'BM/2' }));
const previewLineItems = vi.fn(async () => ({ lineItems: [], totalPaise: 0 }));
vi.mock('@/services', () => ({
  repos: {
    visits: { get: async (id: string) => visits.find((v) => v.id === id), list: async () => visits },
    payments: { listByVisit: async (id: string) => paymentsByVisit[id] ?? [] },
    visitItems: { listByVisitIds: async () => [] },
    clinics: { get: async () => clinic },
    consultationNotes: { listByPatient: async () => [] },
    treatmentCatalog: { list: async () => [] },
    admissions: { get: async () => undefined },
  },
  invoiceService: {
    visitsOnInvoice: async (ids: string[]) => (settledTest ? visits.filter((v) => ids.includes(v.id)) : []),
    previewLineItems: (...a: unknown[]) => (previewLineItems as (...x: unknown[]) => unknown)(...a),
    issueForVisit: (...a: unknown[]) => (issueForVisit as (...x: unknown[]) => unknown)(...a),
    issueForVisits: (...a: unknown[]) => (issueForVisits as (...x: unknown[]) => unknown)(...a),
  },
  paymentService: { setStatus: async () => undefined, collectInvoiceNow: (...a: unknown[]) => (collectInvoiceNow as (...x: unknown[]) => unknown)(...a) },
}));

import { IssueInvoiceDialog } from './IssueInvoiceDialog';

const target = { visitId: 'v1', patientId: 'p1', patientLabel: 'Ananya', serviceLabel: 'Physio', isPackage: false };

describe('Give bill after New Visit: other unbilled visits', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T10:00:00+05:30'));
    issueForVisit.mockClear();
    issueForVisits.mockClear();
    previewLineItems.mockClear();
    collectInvoiceNow.mockClear();
    paymentsByVisit = {};
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    visits = [visit('v1', '2026-12-12'), visit('v2', '2026-12-01'), visit('v3', '2026-11-25'), visit('old', '2026-08-01')];
  });

  const open = () => render(<IssueInvoiceDialog clinicId="c1" target={target} offerUnbilled onClose={() => {}} returnTo="/workspace" />);

  it('defaults to every recent unbilled visit, oldest first, with older ones left out until chosen', async () => {
    open();
    const scope = await screen.findByTestId('bill-scope');
    expect(within(scope).getByRole('radio', { name: /All unbilled visits/ })).toBeChecked();
    expect(scope).toHaveTextContent('3 visits');
    expect(scope).toHaveTextContent(/1 older unbilled visit/);
    await userEvent.click(screen.getByRole('button', { name: 'Review invoice' }));
    expect(previewLineItems).toHaveBeenCalledWith(['v3', 'v2', 'v1']);
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm & issue' }));
    expect(issueForVisits).toHaveBeenCalledWith(['v3', 'v2', 'v1'], 'UPI', null);
  });

  it('can untick a visit and add an older one', async () => {
    open();
    const list = await screen.findByTestId('bill-scope-list');
    await userEvent.click(within(list).getByRole('checkbox', { name: /^01\/12\// }));
    await userEvent.click(within(list).getByRole('button', { name: /older unbilled/ }));
    await userEvent.click(within(list).getByRole('checkbox', { name: /^01\/08\// }));
    await userEvent.click(screen.getByRole('button', { name: 'Review invoice' }));
    expect(previewLineItems).toHaveBeenCalledWith(['old', 'v3', 'v1']);
  });

  it('"This visit only" bills just the visit that was saved', async () => {
    open();
    await userEvent.click(within(await screen.findByTestId('bill-scope')).getByRole('radio', { name: /This visit only/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Review invoice' }));
    expect(previewLineItems).toHaveBeenCalledWith(['v1']);
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm & issue' }));
    expect(issueForVisit).toHaveBeenCalled();
    expect(issueForVisits).not.toHaveBeenCalled();
  });

  it('does not default to "Collected now" when other visits on the bill are unpaid, even if today\'s was paid', async () => {
    paymentsByVisit = { v1: [{ method: 'upi', amountPaise: 100000 }] };
    render(<IssueInvoiceDialog clinicId="c1" target={{ ...target, alreadyCollected: true }} offerUnbilled onClose={() => {}} returnTo="/workspace" />);
    await screen.findByTestId('bill-scope');
    expect(screen.getByRole('radio', { name: /Not collected/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Review invoice' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm & issue' }));
    expect(collectInvoiceNow).not.toHaveBeenCalled();
  });

  it('keeps "Collected now" for this visit alone when it was paid', async () => {
    paymentsByVisit = { v1: [{ method: 'upi', amountPaise: 100000 }] };
    render(<IssueInvoiceDialog clinicId="c1" target={{ ...target, alreadyCollected: true }} offerUnbilled onClose={() => {}} returnTo="/workspace" />);
    await userEvent.click(within(await screen.findByTestId('bill-scope')).getByRole('radio', { name: /This visit only/ }));
    expect(screen.getByRole('radio', { name: /Collected now/ })).toBeChecked();
  });

  it('a part-paid visit shows what was paid and leaves the rest due unless told otherwise', async () => {
    settledTest = true;
    visits = [visit('v1', '2026-12-12')];
    paymentsByVisit = { v1: [{ method: 'cash', amountPaise: 40000, receivedDate: '2026-12-12' }] };
    render(<IssueInvoiceDialog clinicId="c1" target={{ ...target, alreadyCollected: false }} onClose={() => {}} returnTo="/ledger" />);
    expect(await screen.findByTestId('part-paid')).toHaveTextContent('Already paid: ₹400 by Cash. Due: ₹600.');
    expect(screen.getByRole('radio', { name: 'Leave ₹600 due' })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Review invoice' }));
    expect(await screen.findByText(/stays due\. The bill shows it as the balance/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm & issue' }));
    expect(issueForVisit).toHaveBeenCalled();
    expect(collectInvoiceNow).not.toHaveBeenCalled();
    settledTest = false;
  });

  it('a part-paid visit can take the rest while giving the bill', async () => {
    settledTest = true;
    visits = [visit('v1', '2026-12-12')];
    paymentsByVisit = { v1: [{ method: 'cash', amountPaise: 40000, receivedDate: '2026-12-12' }] };
    // The old default for a visit of unknown state was "Collected now"; a part-paid one never starts there.
    render(<IssueInvoiceDialog clinicId="c1" target={target} onClose={() => {}} returnTo="/ledger" />);
    await screen.findByTestId('part-paid');
    expect(screen.queryByText('Payment mode')).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: '₹600 received now' }));
    await userEvent.click(screen.getByRole('button', { name: 'Review invoice' }));
    expect(await screen.findByText('Will record the remaining ₹600 as received today by UPI.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm & issue' }));
    expect(collectInvoiceNow).toHaveBeenCalledTimes(1);
    settledTest = false;
  });

  it('a visit already paid in full asks for no method and says how it was paid', async () => {
    settledTest = true;
    visits = [visit('v1', '2026-12-12')];
    paymentsByVisit = { v1: [{ method: 'cash', amountPaise: 40000, receivedDate: '2026-12-12' }, { method: 'card', amountPaise: 60000, receivedDate: '2026-12-12' }] };
    render(<IssueInvoiceDialog clinicId="c1" target={{ ...target, alreadyCollected: true }} onClose={() => {}} returnTo="/ledger" />);
    expect(await screen.findByTestId('already-paid')).toHaveTextContent('Already paid: ₹1,000 by Cash + Card.');
    expect(screen.queryByText('Payment mode')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Review invoice' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm & issue' }));
    expect((issueForVisit.mock.calls as unknown[][])[0].slice(0, 2)).toEqual(['v1', 'Cash']);
    settledTest = false;
  });

  it('shows no choice when there is nothing else to bill', async () => {
    visits = [visit('v1', '2026-12-12'), visit('home', '2026-12-05', { location: 'home' })];
    open();
    expect(await screen.findByRole('button', { name: 'Review invoice' })).toBeEnabled();
    expect(screen.queryByTestId('bill-scope')).toBeNull();
  });
});
