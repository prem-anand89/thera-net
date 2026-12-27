import { describe, expect, it, vi } from 'vitest';
import { receiptEmail, type ReceiptRow } from '../../supabase/functions/_shared/planReceipt';
import { priceNoticeEmail, type PriceNoticeRow } from '../../supabase/functions/_shared/priceNotice';
import { sendDue } from '../../supabase/functions/_shared/sendSupportEmail';

const row: PriceNoticeRow = { notice_id: 'n1', clinic_name: 'Apex <Physio>', admin_name: 'Asha Nair', admin_email: 'asha@example.com', plan_tier: 'clinic', period: 'month', old_paise: 129900, new_paise: 139900, effective_from: '2027-03-12', attempt: 1 };

describe('the notice of a higher price', () => {
  it('says the old and new price, from when, and that they can leave', () => {
    const mail = priceNoticeEmail(row, 'support@example.com');
    expect(mail).toMatchObject({ to: { email: 'asha@example.com', name: 'Asha Nair' }, replyTo: { email: 'support@example.com' }, subject: 'Your TheraNet price from 12 March 2027' });
    for (const line of ['TheraNet Practice for Apex <Physio> is changing from ₹1,299 a month to ₹1,399 a month', 'first renewal on or after 12 March 2027', 'stays at ₹1,299 a month', 'take your data with you']) expect(mail.text).toContain(line);
    expect(mail.html).toContain('Apex &lt;Physio&gt;');
    expect(mail.html).not.toContain('<Physio>');
  });

  it('counts one as sent only when it went out, and one failure does not hold up the next', async () => {
    const send = vi.fn(async () => (send.mock.calls.length === 1 ? new Response('no', { status: 400 }) : new Response('{}')));
    const markSent = vi.fn(async () => {});
    const result = await sendDue({ name: 'price notice', id: (r: PriceNoticeRow) => r.notice_id, mail: (r) => priceNoticeEmail(r, 'support@example.com') }, { claim: async () => [row, { ...row, notice_id: 'n2' }], markSent }, { apiKey: 'k', supportEmail: 'support@example.com', fetch: send as unknown as typeof fetch }, () => {});
    expect(result).toEqual({ sent: 1, failed: 1 });
    expect(markSent.mock.calls).toEqual([['n2']]);
  });
});

describe('the payment receipt', () => {
  const paid: ReceiptRow = {
    payment_id: 'p1', clinic_name: 'Apex <Physio>', admin_name: 'Asha Nair', admin_email: 'asha@example.com', plan_tier: 'solo', period: 'year', amount_paise: 358800, credit_paise: 0, credit_left_paise: 0,
    method: 'upi', reference: '111122223333', paid_on: '2027-02-01', starts_on: '2027-02-01', valid_until: '2028-02-01', price_paise: 358800, attempt: 1,
  };
  it('says what arrived, until when the plan is on, and the next price', () => {
    const mail = receiptEmail(paid, 'support@example.com');
    expect(mail).toMatchObject({ to: { email: 'asha@example.com' }, subject: 'Payment received: TheraNet Solo' });
    for (const line of ['Amount received: ₹3,588', 'Paid by: UPI', 'Reference: 111122223333', 'Paid on: 1 February 2027', 'Plan is on until: 1 February 2028', 'next renewal is ₹3,588 a year.']) expect(mail.text).toContain(line);
    expect(mail.text).not.toMatch(/invoice|GST|Credit|undefined|null/);
    expect(mail.html).not.toContain('<Physio>');
  });
  it('with credit alone, it does not say that money arrived', () => {
    const mail = receiptEmail({ ...paid, amount_paise: 0, credit_paise: 129900, credit_left_paise: 66800, method: 'credit', reference: null }, 'support@example.com');
    expect(mail.subject).toBe('Your plan is on: TheraNet Solo');
    expect(mail.text).not.toMatch(/received|Paid by|Paid on/);
    expect(mail.text).toContain('Credit used: ₹1,299');
    expect(mail.text).toContain('Credit left: ₹668');
    expect(mail.text).toContain('less your credit');
  });
});
