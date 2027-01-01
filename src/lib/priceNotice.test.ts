import { describe, expect, it, vi } from 'vitest';
import { checkMail, type CheckMailRow } from '../../supabase/functions/_shared/paymentCheck';
import { emptyWarningEmail } from '../../supabase/functions/_shared/emptyWarning';
import { ownerMessageEmail } from '../../supabase/functions/_shared/ownerMessage';
import { receiptEmail, type ReceiptRow } from '../../supabase/functions/_shared/planReceipt';
import { priceNoticeEmail, type PriceNoticeRow } from '../../supabase/functions/_shared/priceNotice';
import { reminderEmail, type ReminderRow } from '../../supabase/functions/_shared/renewalReminder';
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
    expect(markSent.mock.calls).toEqual([['n2', null]]);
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

describe('the renewal reminder', () => {
  const page = { state: 'pay', clinic: 'Apex <Physio>', tier: 'solo', period: 'year', until: '2028-02-01', price: 3588, credit: 0, amount: 3588 } as const;
  const row: ReminderRow = { reminder_id: 'm1', admin_name: 'Asha Nair', admin_email: 'asha@example.com', days_left: 7, launch: true, link: 'link1', page, attempt: 1 };
  const mail = (over: Partial<ReminderRow> = {}) => reminderEmail({ ...row, ...over }, 'support@example.com', 'https://app.example.com/');

  it('says when it ends, what it costs, and links to the clinic’s own page', () => {
    const m = mail();
    expect(m).toMatchObject({ to: { email: 'asha@example.com' }, subject: 'TheraNet Solo ends in 7 days' });
    for (const line of ['is paid until 1 February 2028', 'To renew: ₹3,588 for 1 year', 'keep your launch price while you renew on time', 'https://app.example.com/pay/link1', 'Already paid?']) expect(m.text).toContain(line);
    expect(m.html).toContain('href="https://app.example.com/pay/link1"');
    expect(m.html).not.toContain('<Physio>');
    expect(m.text).not.toContain('credit');
  });

  it('counts down in words, and shows credit', () => {
    expect(mail({ days_left: 1 }).subject).toBe('TheraNet Solo ends tomorrow');
    expect(mail({ days_left: 0 }).subject).toBe('TheraNet Solo ends today');
    expect(mail({ launch: false, page: { ...page, credit: 588, amount: 3000 } }).text).toContain('Price: ₹3,588, less your credit of ₹588');
    expect(mail({ launch: false }).text).not.toContain('launch');
  });

  it('asks for no money when credit covers it, or when the price needs a person', () => {
    for (const state of ['covered', 'ask'] as const) {
      const m = mail({ page: { ...page, state, amount: 0 } });
      expect(m.text).toContain('Reply to this email');
      expect(m.text + m.html).not.toMatch(/\/pay\/|₹/);
    }
  });
});

describe('the emails around "I have paid"', () => {
  const row: CheckMailRow = {
    mail_id: 'k1', kind: 'said_paid', clinic_id: 'c1', clinic_name: 'Apex <Physio>', contact_name: 'Asha Nair', contact_email: 'asha@example.com', plan_tier: 'solo', period: 'year', amount_paise: 358800,
    reference: '412833901175', said_paid_at: '2027-02-01T17:40:00Z', now_tier: 'solo', paid_until: '2028-02-01', attempt: 1,
  };
  const mail = (over: Partial<CheckMailRow> = {}) => checkMail({ ...row, ...over }, 'support@example.com', 'https://app.example.com/');

  it('tells support what to look for, and opens that clinic in the panel', () => {
    const m = mail();
    expect(m).toMatchObject({ subject: 'Check a payment: ₹3,588 from Apex <Physio>', replyTo: { email: 'asha@example.com' } });
    expect(m.to).toBeUndefined();
    for (const line of ['UPI reference: 4128 3390 1175', 'Plan: Solo, 1 year', '1 February at 11:10 pm', 'https://app.example.com/platform-admin?clinic=c1']) expect(m.text).toContain(line);
    expect(m.html).not.toContain('<Physio>');
    expect(mail({ kind: 'still_open' }).subject).toBe('Reminder: check ₹3,588 from Apex <Physio>');
    expect(mail({ contact_email: null }).replyTo).toBeUndefined();
  });

  it('tells the clinic when the money did not come, and not to pay twice', () => {
    const first = mail({ kind: 'not_received', now_tier: 'lite', paid_until: null });
    expect(first).toMatchObject({ to: { email: 'asha@example.com' }, replyTo: { email: 'support@example.com' } });
    for (const line of ['is on Starter for now', 'Nothing you have saved is deleted', 'please do not pay again']) expect(first.text).toContain(line);
    expect(mail({ kind: 'not_received', paid_until: '2027-02-06' }).text).toContain('It is paid until 6 February 2027');
  });
});

it('the warning to a clinic that was never used names the day, and says how to keep it', () => {
  const mail = emptyWarningEmail({ clinic_id: 'c1', clinic_name: 'Apex <Physio>', contact_name: 'Asha', contact_email: 'asha@example.com', joined_on: '2026-09-01', delete_from: '2027-01-27', attempt: 1 }, 'support@example.com', 'https://app.example.com/');
  expect(mail).toMatchObject({ to: { email: 'asha@example.com' }, replyTo: { email: 'support@example.com' } });
  for (const line of ['on 1 September 2026', 'reply to this email before 27 January 2027', 'Your login stays']) expect(mail.text).toContain(line);
  expect(mail.html).not.toContain('<Physio>');
});

it('what the owner writes is sent as typed, safely, with addresses that can be pressed', () => {
  const mail = ownerMessageEmail({ message_id: 'm1', clinic_name: 'Apex <Physio>', to_email: 'asha@example.com', to_name: 'Asha', subject: 'A new\nlogo', body: 'Hi <b>Asha</b>,\r\n\r\nSee https://app.example.com/pay/r1.\nThanks', attempt: 1 }, 'support@example.com', 'https://app.example.com');
  expect(mail).toMatchObject({ to: { email: 'asha@example.com' }, replyTo: { email: 'support@example.com' }, subject: 'A new logo' });
  expect(mail.html).toContain('href="https://app.example.com/pay/r1"');
  expect(mail.html).toContain('pay/r1</a>.<br />Thanks');
  expect(mail.html).not.toMatch(/<b>Asha|<Physio>/);
  expect(mail.text).toBe('Hi <b>Asha</b>,\n\nSee https://app.example.com/pay/r1.\nThanks');
});

it('gives product news a way to stop it', () => {
  const mail = ownerMessageEmail({ message_id: 'm2', clinic_name: null, to_email: 'a@example.com', to_name: null, subject: 'News', body: 'Hello', attempt: 1, unsubscribe: 'm2' }, 'support@example.com', 'https://app.example.com/');
  expect(mail.html).toContain('href="https://app.example.com/unsubscribe/m2"');
  expect(mail.text).toBe('Hello\n\nStop product news: https://app.example.com/unsubscribe/m2');
});
