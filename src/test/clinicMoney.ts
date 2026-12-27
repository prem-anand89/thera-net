import type { ClinicMoney, ClinicPayment, PaymentQuote } from '@/services/platformAdminService';

/** What the server answers about a clinic's money; the rules themselves are checked in supabase/tests/agreed_price_checks.sql. */
export const quote = (over: Partial<PaymentQuote> = {}): PaymentQuote => ({ pricePaise: 358800, hold: null, why: 'list', launch: true, creditPaise: 0, startsOn: '2027-02-10', validUntil: '2028-02-10', renewal: false, ...over });
export const payment = (over: Partial<ClinicPayment> = {}): ClinicPayment => ({
  id: 'pay1', paidOn: '2027-02-01', tier: 'solo', period: 'year', amountPaise: 358800, creditPaise: 0, method: 'upi', reference: '111122223333', startsOn: '2027-02-01', validUntil: '2028-02-01', note: null, creditedPaise: null, undone: null, receipt: null, checking: false, canUndo: true, ...over,
});
export const money = (over: Partial<ClinicMoney> = {}): ClinicMoney => ({ today: '2027-02-10', creditPaise: 0, agreed: null, renewal: null, payLink: null, noticeDue: null, notices: [], payments: [], ...over });
