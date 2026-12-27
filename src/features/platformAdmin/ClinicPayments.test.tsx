// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { money, payment, quote } from '@/test/clinicMoney';
import type { AdminClinic, ClinicMoney, PaymentQuote } from '@/services/platformAdminService';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));
const { ClinicPayments } = await import('./ClinicPayments');

let answer: PaymentQuote;
const onChanged = vi.fn(async () => {});
const clinic = { id: 'c1', name: 'Apex Physio', tier: 'solo', mark: 'normal', requests: [], paidUntil: '2028-02-01', daysLeft: 356, contactEmail: 'asha@example.com' } as unknown as AdminClinic;
const show = (m: Partial<ClinicMoney> = {}, c: Partial<AdminClinic> = {}) => render(<ClinicPayments clinic={{ ...clinic, ...c }} money={money(m)} onChanged={onChanged} />);
const calls = (fn: string) => rpc.mock.calls.filter(([f]) => f === fn).map(([, args]) => args);
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  answer = quote();
  rpc.mockImplementation(async (fn: string) => ({ data: fn === 'admin_payment_quote' ? answer : null, error: null }));
});
const open = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  const dialog = within(screen.getByRole('dialog'));
  await waitFor(() => expect(dialog.queryByText('Working out the price…')).toBeNull());
  return dialog;
};

describe('recording a payment', () => {
  it('starts on what they asked for, at the price from the server', async () => {
    show({}, { tier: 'lite', requests: [{ id: 'r1', tier: 'clinic', billing: 'monthly', createdAt: '2027-02-09T00:00:00Z' }] });
    answer = quote({ pricePaise: 129900, why: 'request', launch: false });
    const d = await open();
    expect(calls('admin_payment_quote')).toEqual([{ p_clinic: 'c1', p_tier: 'clinic', p_period: 'month', p_paid_on: '2027-02-10' }]);
    expect(d.getByLabelText('Agreed price a month (₹)')).toHaveValue('1299');
    fireEvent.change(d.getByLabelText('Reference number'), { target: { value: ' 999900001111 ' } });
    fireEvent.click(d.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls('admin_record_payment')).toEqual([expect.objectContaining({ p_clinic: 'c1', p_tier: 'clinic', p_period: 'month', p_price: 129900, p_amount: 129900, p_credit: 0, p_method: 'upi', p_paid_on: '2027-02-10', p_reference: '999900001111', p_receipt: true })]);
  });

  it('sends a receipt only when it is ticked and there is an address', async () => {
    show();
    const d = await open();
    fireEvent.click(d.getByRole('checkbox', { name: 'Email a receipt to asha@example.com' }));
    fireEvent.click(d.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(calls('admin_record_payment')).toEqual([expect.objectContaining({ p_receipt: false })]));
    cleanup();
    show({}, { contactEmail: null });
    expect((await open()).queryByRole('checkbox')).toBeNull();
  });

  it('takes credit off, and says what is left of it', async () => {
    show();
    answer = quote({ pricePaise: 129900, creditPaise: 50000 });
    const d = await open();
    expect(d.getByLabelText('Amount received (₹)')).toHaveValue('799');
    expect(d.getByText(/Credit: ₹500\. Used now: ₹500\./)).toBeInTheDocument();
  });

  it('needs no money when credit covers it', async () => {
    show();
    answer = quote({ pricePaise: 129900, creditPaise: 196700 });
    const d = await open();
    expect(d.getByLabelText('Payment method')).toHaveValue('credit');
    expect(d.getByText(/Kept for later: ₹668\./)).toBeInTheDocument();
    fireEvent.click(d.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(calls('admin_record_payment')).toEqual([expect.objectContaining({ p_amount: 0, p_credit: 196700, p_method: 'credit' })]));
  });

  it('a discount this time does not change the agreed price', async () => {
    show();
    const d = await open();
    fireEvent.change(d.getByLabelText('Amount received (₹)'), { target: { value: '3000' } });
    expect(d.getByText('₹588 less than the price. The next payment is still ₹3,588 a year.')).toBeInTheDocument();
    fireEvent.click(d.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(calls('admin_record_payment')).toEqual([expect.objectContaining({ p_price: 358800, p_amount: 300000 })]));
  });

  it('asks for the price when nobody knows it, and never saves without one', async () => {
    show();
    answer = quote({ pricePaise: null, hold: 'yearly_ended', why: null, launch: false });
    const d = await open();
    expect(d.getByText(/yearly launch price has ended/)).toBeInTheDocument();
    fireEvent.click(d.getByRole('button', { name: 'Record payment' }));
    expect(d.getByRole('alert')).toHaveTextContent('Enter the price');
    expect(calls('admin_record_payment')).toEqual([]);
  });

  it('no money needs a reason: waived', async () => {
    show();
    const d = await open();
    fireEvent.change(d.getByLabelText('Amount received (₹)'), { target: { value: '0' } });
    fireEvent.click(d.getByRole('button', { name: 'Record payment' }));
    expect(d.getByRole('alert')).toHaveTextContent('choose Waived');
    fireEvent.change(d.getByLabelText('Payment method'), { target: { value: 'waived' } });
    fireEvent.click(d.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(calls('admin_record_payment')).toEqual([expect.objectContaining({ p_amount: 0, p_method: 'waived' })]));
  });
});

describe('what a clinic pays', () => {
  const agreed = { tier: 'solo', period: 'month', pricePaise: 42900, launch: false, since: '2027-02-01' } as const;

  it('shows the agreed price, the renewal less credit, and each payment', () => {
    show({ agreed: { ...agreed, period: 'year', pricePaise: 358800, launch: true }, renewal: quote({ renewal: true, why: 'launch', creditPaise: 58800 }), creditPaise: 58800, payments: [payment(), payment({ id: 'p0', canUndo: false, undone: 'Entered twice' })] });
    expect(screen.getByText('₹3,588 a year')).toBeInTheDocument();
    expect(screen.getByText('Launch price')).toBeInTheDocument();
    expect(screen.getByText('₹3,000')).toBeInTheDocument();
    expect(screen.getByText(/Undone: Entered twice/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
  });

  it('has the clinic’s own renewal link', async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    show({ agreed, renewal: quote({ renewal: true }), payLink: 'link1' });
    expect(screen.getByRole('link', { name: 'Renewal page' })).toHaveAttribute('href', '/pay/link1');
    fireEvent.click(screen.getByRole('button', { name: 'Copy renewal link' }));
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/pay/link1`);
  });

  it('undoing needs a reason', async () => {
    show({ payments: [payment()] });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    const d = within(screen.getByRole('dialog'));
    expect(d.getByRole('button', { name: 'Undo payment' })).toBeDisabled();
    fireEvent.change(d.getByLabelText('Reason'), { target: { value: 'Refunded' } });
    fireEvent.click(d.getByRole('button', { name: 'Undo payment' }));
    await waitFor(() => expect(calls('admin_undo_payment')).toEqual([{ p_payment: 'pay1', p_reason: 'Refunded' }]));
  });

  it('sends a price notice only after asking', async () => {
    show({ agreed, renewal: quote({ pricePaise: 42900, renewal: true, why: 'agreed' }), noticeDue: { tier: 'solo', period: 'month', oldPaise: 42900, newPaise: 49900, from: '2027-03-12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send notice' }));
    const d = within(screen.getByRole('dialog'));
    expect(d.getByText(/asha@example.com gets an email: ₹429 a month becomes ₹499 a month from the first renewal on or after 12\/03\/27/)).toBeInTheDocument();
    expect(calls('admin_send_price_notices')).toEqual([]);
    fireEvent.click(d.getByRole('button', { name: 'Send notice' }));
    await waitFor(() => expect(calls('admin_send_price_notices')).toEqual([{ p_paise: { c1: 49900 } }]));
  });
});

it('a payment that waits to be checked: no second one by hand, and no Undo', () => {
  show({ payments: [payment({ checking: true, canUndo: false })] });
  expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();
  expect(screen.getByText(/Not checked yet/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});
