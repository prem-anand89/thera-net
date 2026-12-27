// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const invoke = vi.fn();
let session: object | null = null;
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ functions: { invoke: (...a: unknown[]) => invoke(...a) } }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session, loading: false }) }));
vi.mock('@tanstack/react-router', () => ({ useParams: () => ({ requestId: 'r1' }), Link: (p: { to: string; children: React.ReactNode }) => <a href={p.to}>{p.children}</a> }));
vi.mock('qrcode', () => ({ default: { toDataURL: async (text: string) => `data:qr,${text}` } }));

import { planPaymentService } from '@/services/planPaymentService';
import { PlanPaymentPage } from './PlanPaymentPage';

const uri = (amount: number) => `upi://pay?pa=theranet%40okbank&am=${amount}.00`;
const pay = { state: 'pay', clinic: 'Asha Physio', plan: 'Solo', upiId: 'theranet@okbank', upiName: 'Test Payee', choices: [{ period: 'year', amount: 3588, upiUri: uri(3588) }] };
const answer = (data: unknown) => invoke.mockResolvedValue({ data, error: null });

beforeEach(() => {
  session = null;
  invoke.mockReset();
  answer(pay);
});
afterEach(cleanup);

describe('the payment page', () => {
  it('shows what to pay and to whom, with a button and a code that carry the amount', async () => {
    render(<PlanPaymentPage />);
    expect(await screen.findByRole('heading', { name: 'Pay for TheraNet Solo' })).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('plan-payment', { body: { request: 'r1' } });
    expect(screen.getByText('Asha Physio')).toBeInTheDocument();
    expect(screen.getByText(/₹3,588/)).toHaveTextContent('₹3,588 for 1 year');
    expect(screen.getByRole('link', { name: 'Pay with a UPI app' })).toHaveAttribute('href', uri(3588));
    expect(await screen.findByAltText('UPI QR code for ₹3,588')).toHaveAttribute('src', `data:qr,${uri(3588)}`);
    expect(screen.getByText('theranet@okbank')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'How often you pay' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Workspace/ })).toBeNull();
  });

  it('lets them choose yearly or monthly when they had not said, and the button and code follow', async () => {
    answer({ ...pay, choices: [...pay.choices, { period: 'month', amount: 399, upiUri: uri(399) }] });
    render(<PlanPaymentPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Monthly' }));
    expect(screen.getByText(/₹399/)).toHaveTextContent('₹399 for 1 month');
    expect(screen.getByRole('link', { name: 'Pay with a UPI app' })).toHaveAttribute('href', uri(399));
    expect(await screen.findByAltText('UPI QR code for ₹399')).toHaveAttribute('src', `data:qr,${uri(399)}`);
  });

  it.each([
    ['ask', 'We’ll confirm your price'],
    ['closed', 'Nothing to pay here'],
    ['unknown', 'This link doesn’t work'],
    [undefined, 'This link doesn’t work'],
  ])('says so without asking for money: %s', async (state, title) => {
    answer({ state });
    render(<PlanPaymentPage />);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Pay with a UPI app' })).toBeNull();
  });

  it('a renewal shows the plan they have, the credit, and what is left to pay', async () => {
    answer({ ...pay, choices: [{ period: 'year', amount: 3000, upiUri: uri(3000) }], renewal: { until: '2028-02-01', price: 3588, credit: 588 } });
    render(<PlanPaymentPage />);
    expect(await screen.findByRole('heading', { name: 'Renew TheraNet Solo' })).toBeInTheDocument();
    expect(screen.getByText('Asha Physio · paid until 01/02/28')).toBeInTheDocument();
    expect(screen.getByText('₹3,588 less your credit of ₹588')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pay with a UPI app' })).toHaveAttribute('href', uri(3000));
    expect(screen.getByText(/no need to pay again/)).toBeInTheDocument();
  });

  it.each([
    ['paid', 'Paid until 01/02/28'],
    ['covered', 'Your credit covers this renewal'],
  ])('a renewal with nothing to pay asks for nothing: %s', async (state, title) => {
    answer({ state, clinic: 'Asha Physio', plan: 'Solo', until: '2028-02-01' });
    render(<PlanPaymentPage />);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Pay with a UPI app' })).toBeNull();
  });

  it('a renewal without a certain price asks them to write', async () => {
    answer({ state: 'ask', renewal: true });
    render(<PlanPaymentPage />);
    expect(await screen.findByText(/Please write to/)).toBeInTheDocument();
  });

  it('can be tried again after a lost connection', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    render(<PlanPaymentPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Pay for TheraNet Solo' })).toBeInTheDocument();
  });

  it('someone signed in can leave it for later', async () => {
    session = {};
    render(<PlanPaymentPage />);
    expect(await screen.findByRole('link', { name: 'Not now, go to Workspace' })).toHaveAttribute('href', '/workspace');
  });
});

it('payable: only a request with a certain price, and never an error', async () => {
  expect(await planPaymentService.payable('r1')).toBe('r1');
  answer({ state: 'ask' });
  expect(await planPaymentService.payable('r1')).toBeNull();
  invoke.mockRejectedValue(new Error('offline'));
  await waitFor(async () => expect(await planPaymentService.payable('r1')).toBeNull());
  expect(await planPaymentService.payable(null)).toBeNull();
});
