// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PatientAdvance, Payment, Visit } from '@/domain/types';

const rpc = vi.fn();
let history: Record<string, unknown>[] = [];
const query = { select: () => query, or: () => query, eq: () => query, not: () => query, order: async () => ({ data: history, error: null }) };
vi.mock('@/lib/supabase', async (orig) => ({ ...(await orig<object>()), getSupabase: () => ({ rpc, from: () => query }) }));
vi.mock('@/lib/env', async (orig) => ({ ...(await orig<object>()), hasSupabaseConfig: true }));
vi.mock('@/sync/engine', () => ({ syncEngine: { syncAndWait: async () => undefined } }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', timezone: 'Asia/Kolkata' }) }));

import { db } from '@/lib/db';
import { PaymentsSheet } from './PaymentsSheet';

const visit = (id: string, patientId: string, bill: number, over: Partial<Visit> = {}) =>
  ({ id, clinicId: 'c1', patientId, visitDate: '2026-12-01', actualBillPaise: bill, location: 'clinic', invoiceId: null, deleted: false, ...over }) as Visit;
const pay = (id: string, visitId: string, amountPaise: number, over: Partial<Payment> = {}) =>
  ({ id, clinicId: 'c1', visitId, amountPaise, method: 'cash', receivedDate: '2026-12-01', notes: null, updatedAt: '', ...over }) as Payment;
const nothing = { removed: [], payments: [], advances: [], invoices: [] };

beforeEach(async () => {
  rpc.mockReset().mockResolvedValue({ data: nothing, error: null });
  history = [];
  await Promise.all([db.visits.clear(), db.payments.clear(), db.patients.clear(), db.patient_advances.clear(), db.invoice_payments.clear()]);
  await db.patients.bulkPut([{ id: 'p1', clinicId: 'c1', name: 'Asha', mrno: '1' }, { id: 'p2', clinicId: 'c1', name: 'Binu', mrno: '2' }] as never);
  await db.visits.bulkPut([visit('v1', 'p1', 100000), visit('v2', 'p1', 100000, { visitDate: '2026-12-03' }), visit('vb', 'p2', 100000), visit('small', 'p1', 5000)]);
});
// The first open waits for the local database, which is slow on a busy machine.
configure({ asyncUtilTimeout: 5000 });
afterEach(cleanup);

const open = () => render(<PaymentsSheet of={{ visitId: 'v1' }} patientName="Asha" onClose={vi.fn()} />);
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const reason = (text: string) => fireEvent.change(screen.getByLabelText('Reason (kept on the record)'), { target: { value: text } });

describe('PaymentsSheet', () => {
  it('corrects the method, needs a reason, and stores what the server answers', async () => {
    await db.payments.put(pay('a', 'v1', 100000));
    rpc.mockResolvedValue({ data: { ...nothing, payments: [{ id: 'a', clinic_id: 'c1', visit_id: 'v1', amount_paise: 100000, method: 'upi', received_date: '2026-12-01', notes: null }] }, error: null });
    open();
    await click('Correct');
    const save = screen.getByRole('button', { name: 'Save correction' });
    fireEvent.change(screen.getByLabelText('Method'), { target: { value: 'upi' } });
    expect(save).toBeDisabled();
    reason('Paid by UPI');
    fireEvent.click(save);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('correct_payment', expect.objectContaining({ p_ids: ['a'], p_seen_paise: 100000, p_amount_paise: 100000, p_method: 'upi', p_reason: 'Paid by UPI' })));
    expect(await screen.findByText(/^UPI/)).toBeInTheDocument();
    expect((await db.payments.get('a'))?.method).toBe('upi');
    expect(await db.outbox.count()).toBe(0);
  });

  it('refunds only what was overpaid by default, and never more than is left', async () => {
    await db.payments.bulkPut([pay('a', 'v1', 100000), pay('b', 'v1', 30000, { method: 'upi' })]);
    open();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Refund' }))[1]!);
    expect(screen.getByLabelText(/^Amount given back/)).toHaveValue(300);
    fireEvent.change(screen.getByLabelText(/^Amount given back/), { target: { value: '301' } });
    reason('Paid twice');
    await click('Record refund');
    expect(await screen.findByRole('alert')).toHaveTextContent('Up to ₹300');
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/^Amount given back/), { target: { value: '300' } });
    await click('Record refund');
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('refund_payment', expect.objectContaining({ p_ids: ['b'], p_amount_paise: 30000 })));
  });

  it('warns that a refund makes the visit due again', async () => {
    await db.payments.put(pay('a', 'v1', 100000));
    open();
    await click('Refund');
    expect(screen.getByText(/will show as due again/)).toBeInTheDocument();
  });

  it('moves a payment to a visit that owes enough; another patient only by name', async () => {
    await db.payments.put(pay('a', 'v1', 100000));
    open();
    await click('Move');
    expect(await screen.findAllByRole('radio')).toHaveLength(1);
    fireEvent.click(screen.getByRole('radio'));
    fireEvent.change(screen.getByLabelText('Find another patient'), { target: { value: 'bin' } });
    const other = await screen.findByRole('radio', { name: /Binu/ });
    reason('Wrong patient');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move payment' })).toBeDisabled());
    fireEvent.click(other);
    await click('Move payment');
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('move_payment', expect.objectContaining({ p_id: 'a', p_visit: 'vb' })));
  });

  it('sends the same request id when a try failed, and says what went wrong', async () => {
    await db.payments.put(pay('a', 'v1', 100000));
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'this payment was changed by someone else', details: '', hint: '' } });
    open();
    await click('Remove');
    reason('Never received');
    await click('Remove');
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed this');
    await click('Remove');
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(rpc.mock.calls[0]![1].p_request).toBe(rpc.mock.calls[1]![1].p_request);
  });

  it('treats one payment across a bill as one, with its amount locked, and lists its refund and history', async () => {
    await db.visits.bulkPut([visit('v1', 'p1', 100000, { invoiceId: 'i' }), visit('v2', 'p1', 100000, { invoiceId: 'i' })]);
    await db.payments.bulkPut([pay('a', 'v1', 100000), pay('b', 'v2', 100000), pay('r', 'v2', -20000, { refundOf: 'b', receivedDate: '2026-12-04' })]);
    const snap = { amountPaise: 100000, method: 'cash', receivedDate: '2026-12-01', notes: null };
    history = [{ id: 'h', payment_id: 'b', request_id: 'q', kind: 'refunded', before: snap, after: { ...snap, amountPaise: -20000 }, reason: 'Stopped early', by_name: 'Front desk', at: '2026-12-04T10:00:00Z' }];
    open();
    expect(await screen.findByText(/across 2 visits/)).toBeInTheDocument();
    expect(screen.getByText('Refunded ₹200')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    const changes = await screen.findByRole('region', { name: 'Changes' });
    expect(within(changes).getByText(/Stopped early · Front desk/)).toBeInTheDocument();
    await click('Correct');
    expect(screen.getByLabelText('Amount received')).toBeDisabled();
  });

  it('lists advances with what is left, and refunds no more than that', async () => {
    await db.patient_advances.put({ id: 'adv', clinicId: 'c1', patientId: 'p1', amountPaise: 50000, method: 'cash', receivedDate: '2026-12-01', notes: null, status: 'open', deleted: false, updatedAt: '' } as PatientAdvance);
    await db.payments.put(pay('d', 'v1', 30000, { advanceId: 'adv' }));
    render(<PaymentsSheet of={{ patientId: 'p1' }} patientName="Asha" onClose={vi.fn()} />);
    expect(await screen.findByText(/₹300 used · ₹200 left/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    await click('Refund');
    reason('Moving city');
    await click('Record refund');
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('change_advance', expect.objectContaining({ p_advance: 'adv', p_action: 'refund', p_amount_paise: 20000 })));
  });
});
