// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PaymentStatusDisplay } from './VisitPaymentDisplay';
import type { VisitCardData } from './types';

afterEach(cleanup);

const unpaid = {
  paymentState: 'uninvoiced',
  billPaise: 50000,
  collectedPaise: 0,
  visitDate: '2026-10-20',
  issuedAt: null,
  invoiceId: null,
  sessionIndex: null,
  packageTotal: null,
  packageInvoicePending: false,
} as unknown as VisitCardData;

describe('PaymentStatusDisplay', () => {
  it('lets a plan without invoicing collect, and does not send them to a billing desk', () => {
    render(<PaymentStatusDisplay data={unpaid} canInvoice={false} canCollect onTakePayment={() => {}} />);
    expect(screen.getByRole('button', { name: /Collect/ })).toBeInTheDocument();
    expect(screen.queryByText('Ask billing')).not.toBeInTheDocument();
  });

  it('still says "Ask billing" when the user can neither invoice nor collect', () => {
    render(<PaymentStatusDisplay data={unpaid} canInvoice={false} canCollect={false} />);
    expect(screen.queryByRole('button', { name: /Collect/ })).not.toBeInTheDocument();
    expect(screen.getByText('Ask billing')).toBeInTheDocument();
  });
});

describe('the payment note', () => {
  const show = (over: Partial<VisitCardData>) =>
    render(<PaymentStatusDisplay data={{ ...unpaid, paymentNote: 'will pay Monday', ...over }} canInvoice canCollect onTakePayment={() => {}} />);
  it('shows while the visit owes something, part-paid included', () => {
    show({});
    expect(screen.getByTestId('payment-note')).toHaveTextContent('Payment note: will pay Monday');
    cleanup();
    show({ paymentState: 'partially_collected', collectedPaise: 20000 });
    expect(screen.getByTestId('payment-note')).toBeInTheDocument();
  });
  it('goes once the visit is paid', () => {
    show({ paymentState: 'collected_no_receipt', collectedPaise: 50000 });
    expect(screen.queryByTestId('payment-note')).toBeNull();
  });
});
