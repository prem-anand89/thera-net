import { describe, expect, it, vi } from 'vitest';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { buildUpiPayUri } from '@/domain/upiPay';
import { paymentEmail, paymentPage, renewalPage, type RenewalRow, paymentWhatsApp, whatsappDigits, type PaymentEmail } from '../../supabase/functions/_shared/paymentEmail';
import { checkOutcomes, outcomeOf } from '../../supabase/functions/_shared/mailOutcome';
import { sendDuePlanRequests, sendSupportEmail, type MailerDeps } from '../../supabase/functions/_shared/sendSupportEmail';
import { errorEmail, feedbackEmail, isOldPlanRequestMessage, PLAN_NAMES, planRequestEmail, type PlanRequestRow, type RequestPrice } from '../../supabase/functions/_shared/supportEmails';

const APP = 'https://app.example.com';
/** What `plan_request_price()` answers; how it gets there is checked in supabase/tests/plan_requests_checks.sql. */
const price = (...choices: ['year' | 'month', number][]): RequestPrice => ({ hold: null, extraClinicPercent: null, choices: choices.map(([period, amount]) => ({ period, amount })) });
const held = (hold: string): { price: RequestPrice } => ({ price: { hold, extraClinicPercent: null, choices: [] } });
const both = { billing: null, price: price(['year', 3588], ['month', 399]) };
const row: PlanRequestRow = {
  request_id: 'r1', clinic_name: 'Test Clinic', clinic_phone: '+91 98765 43210', admin_name: 'Asha Nair', admin_email: 'asha@example.com',
  current_tier: 'lite', requested_tier: 'solo', billing: 'yearly', source: 'signup', feature: null, visits_this_month: 0, visit_cap: 60, attempt: 1,
  price: price(['year', 3588]), payment_emailed_at: null, default_country_code: '+91',
};

describe('planRequestEmail', () => {
  it('has its own subject, and says who asks for what', () => {
    const mail = planRequestEmail(row);
    expect(mail.subject).toBe('New Solo request (yearly): Test Clinic');
    for (const line of ['Clinic: Test Clinic', 'Wants: Solo', 'Pays: Yearly', 'Has now: Starter', 'Phone: +91 98765 43210', 'Admin: Asha Nair', 'Email: asha@example.com', 'Asked from: Website, at sign-up']) {
      expect(mail.text).toContain(line);
    }
    expect(mail.html).toContain('href="tel:+919876543210"');
    expect(mail.replyTo).toEqual({ email: 'asha@example.com', name: 'Asha Nair' });
  });

  it('leaves out what is not known, and says so when Reply cannot reach them', () => {
    const mail = planRequestEmail({ ...row, billing: null, clinic_phone: null, admin_email: null, admin_name: null });
    expect(mail.subject).toBe('New Solo request: Test Clinic');
    expect(mail.text).toContain('Pays: Not said');
    expect(mail.text).not.toMatch(/Phone:|Admin:|Email:|null|undefined/);
    expect(mail.replyTo).toBeUndefined();
    expect(mail.html).toContain('Reply will not reach them');
  });

  it('from inside the app, says what was tapped and how much they use', () => {
    const text = planRequestEmail({ ...row, source: 'limit', feature: 'visitsPerMonth', visits_this_month: 58 }).text;
    expect(text).toContain('Asked from: Visits a month');
    expect(text).toContain('Visits this month: 58 of 60');
  });

  it('keeps a clinic name from breaking the subject or the page', () => {
    const mail = planRequestEmail({ ...row, clinic_name: 'A & <b>B</b>\r\nBcc: x@y.z' });
    expect(mail.subject).toBe('New Solo request (yearly): A & <b>B</b> Bcc: x@y.z');
    expect(mail.html).toContain('A &amp; &lt;b&gt;B&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>B</b>');
  });

  it('uses the same plan names as the app', () => expect(PLAN_NAMES).toEqual(PLAN_TIER_LABELS));
});

describe('paymentEmail', () => {
  const payee = { id: 'theranet@okbank', name: 'Test Payee' };
  const sent = (change: Partial<PlanRequestRow> = {}) => {
    const mail = paymentEmail({ ...row, ...change }, payee, APP);
    if ('skip' in mail) throw new Error(mail.skip);
    return mail as PaymentEmail;
  };

  it('tells the customer how much, to whom and what to do next', () => {
    const mail = sent({ requested_tier: 'clinic', price: price(['year', 11988]) });
    expect(mail.to).toEqual({ email: 'asha@example.com', name: 'Asha Nair' });
    expect(mail.replyTo).toBeUndefined(); // it comes from support, so Reply already goes there
    expect(mail.subject).toBe('Your TheraNet Practice plan: payment details');
    for (const line of ['Hi Asha Nair, thanks', 'Amount: ₹11,988 for 1 year', 'UPI ID: theranet@okbank', 'Paid to: Test Payee', '12-digit UPI reference']) expect(mail.text).toContain(line);
    expect(mail.asked).toBe('₹11,988 a year');
    expect(mail.html).toContain('href="https://app.example.com/pay/r1"');
    expect(mail.html).toContain('Pay ₹11,988</a>');
    expect(sent({ billing: 'monthly', price: price(['month', 399]) }).text).toContain('Amount: ₹399 for 1 month');
  });

  it('has the same UPI code as the app would make', () => {
    expect(sent().upiUri).toBe(buildUpiPayUri({ vpa: payee.id, payeeName: payee.name, amountPaise: 358800, note: 'TheraNet Solo Test Clinic' }));
  });

  it('gives both prices when they did not say, and a code without an amount', () => {
    const mail = sent({ ...both, admin_name: null });
    expect(mail.text).toContain('Amount: ₹3,588 for 1 year, or ₹399 for 1 month');
    expect(mail.text).not.toContain('null');
    expect(mail.upiUri).not.toContain('am=');
  });

  it('says that an extra clinic pays half, or whatever share is set', () => {
    const extra = (extraClinicPercent: number) => sent({ price: { ...price(['year', 1794]), extraClinicPercent } });
    expect(extra(50).text).toContain('Amount: ₹1,794 for 1 year (half price for an extra clinic)');
    expect(extra(50).upiUri).toContain('am=1794.00');
    expect(extra(75).asked).toBe('₹1,794 a year (75% of the price for an extra clinic)');
  });

  it.each([
    ['a clinic nobody is recorded as having made', held('creator'), 'half price may apply'],
    ['a paid plan with no payment recorded', held('paying'), 'no payment is recorded'],
    ['a payment nobody has checked', held('unchecked'), 'not been checked'],
    ['credit that pays for it all', held('covered'), 'Credit only'],
    ['another currency', held('currency'), 'does not work in rupees'],
    ['an unconfirmed address', { admin_email: null }, 'no confirmed email'],
    ['a yearly price that has ended', held('yearly_ended'), 'has ended'],
    ['no answer about the price', { price: null }, 'could not be worked out'],
  ])('is left to a person for %s', (_name, change, reason) => {
    expect(paymentEmail({ ...row, ...change }, payee, APP)).toEqual({ skip: expect.stringContaining(reason) });
  });

  it('an upgrade: what is left to pay, and where the credit comes from', () => {
    const mail = sent({ requested_tier: 'clinic', price: { hold: null, extraClinicPercent: null, choices: [{ period: 'year', amount: 8821, price: 10788, credit: 1967 }] } });
    for (const line of ['Amount: ₹8,821 for 1 year (₹10,788 less ₹1,967 credit)', 'unused part of what you have already paid', 'starts on the day you pay', 'more than 7 days from now']) expect(mail.text).toContain(line);
    expect(mail.html).toContain('Pay ₹8,821');
    expect(mail.upiUri).toContain('am=8821.00');
    expect(sent().text).not.toMatch(/credit|7 days/);
  });

  it('is never sent without a UPI ID that looks right', () => {
    for (const p of [null, { id: 'not a upi id', name: 'X' }, { id: payee.id, name: ' ' }]) expect(paymentEmail(row, p, APP)).toEqual({ skip: 'your UPI ID is not set up' });
  });

  it('keeps a clinic name from breaking the page', () => expect(sent({ clinic_name: '<b>B</b>' }).html).not.toContain('<b>B</b>'));
});

describe('paymentPage', () => {
  const payee = { id: 'theranet@okbank', name: 'Test Payee' };
  const facts = { ...row, closed: false };
  it('shows one price, or both when they did not say, each with its own code', () => {
    expect(paymentPage(facts, payee)).toMatchObject({ state: 'pay', clinic: 'Test Clinic', plan: 'Solo', upiId: payee.id, choices: [{ period: 'year', amount: 3588 }] });
    const two = paymentPage({ ...facts, ...both }, payee);
    expect(two.state === 'pay' && two.choices.map((c) => c.upiUri.match(/am=[\d.]+/)![0])).toEqual(['am=3588.00', 'am=399.00']);
  });
  it('tells nothing about a person', () => expect(JSON.stringify(paymentPage(facts, payee))).not.toMatch(/Asha|asha@|98765/));
  it('asks for no money when the price needs a person, the UPI ID is missing or the request is closed', () => {
    expect(paymentPage({ ...facts, ...held('paying') }, payee)).toEqual({ state: 'ask' });
    expect(paymentPage(facts, null)).toEqual({ state: 'ask' });
    expect(paymentPage({ ...facts, ...held('covered') }, payee)).toEqual({ state: 'covered', clinic: 'Test Clinic', plan: 'Solo' });
    expect(paymentPage({ ...facts, closed: true }, payee)).toEqual({ state: 'closed' });
    expect(paymentPage(null, payee)).toEqual({ state: 'unknown' });
  });
});

describe('renewalPage', () => {
  const payee = { id: 'theranet@okbank', name: 'Test Payee' };
  const renewal: RenewalRow = { state: 'pay', clinic: 'Test Clinic', tier: 'solo', period: 'year', until: '2028-02-01', price: 3588, credit: 588, amount: 3000 };
  it('asks for the price less the credit, and the code carries it', () => {
    const page = renewalPage(renewal, payee);
    expect(page).toMatchObject({ state: 'pay', plan: 'Solo', choices: [{ period: 'year', amount: 3000 }], renewal: { until: '2028-02-01', price: 3588, credit: 588 } });
    expect(page.state === 'pay' && page.choices[0].upiUri).toContain('am=3000.00');
  });
  it('gives out no UPI ID unless there is something to pay', () => {
    for (const state of ['paid', 'covered', 'ask', 'closed'] as const) expect(JSON.stringify(renewalPage({ ...renewal, state }, payee))).not.toContain('okbank');
    expect(renewalPage(renewal, null)).toEqual({ state: 'ask', renewal: true });
    expect(renewalPage({ ...renewal, amount: 0 }, payee)).toEqual({ state: 'ask', renewal: true });
    expect(renewalPage(null, payee)).toEqual({ state: 'unknown' });
  });
});

describe('paymentWhatsApp', () => {
  const payee = { id: 'theranet@okbank', name: 'Test Payee' };
  const open = (change: Partial<PlanRequestRow> = {}) => {
    const link = paymentWhatsApp({ ...row, ...change }, payee, APP)!;
    const url = new URL(link.url);
    return { to: url.pathname.slice(1), text: url.searchParams.get('text')!, note: link.note };
  };

  it('opens a chat with the clinic, with the price filled in', () => {
    const { to, text } = open();
    expect(to).toBe('919876543210');
    expect(text).toBe(
      'Hi Asha Nair, thanks for choosing TheraNet Solo for Test Clinic.\n\n*Amount:* ₹3,588 for 1 year\n*UPI ID:* theranet@okbank\n*Paid to:* Test Payee\n\nPay here: https://app.example.com/pay/r1\n\nOnce you have paid, press "I have paid" on that page and type the 12-digit UPI reference number. Solo turns on straight away.'
    );
  });

  it('leaves the amount open when the price needs a person', () => {
    const { text, note } = open(held('paying'));
    expect(text).toContain('*Amount:* ₹____\n');
    expect(text).not.toContain('/pay/'); // the page has no price to show either
    expect(note).toContain('fill in the amount');
  });

  it('is not offered when credit pays for it all', () => expect(paymentWhatsApp({ ...row, ...held('covered') }, payee, APP)).toBeNull());

  it('without a number, WhatsApp asks who to send it to', () => {
    const { to, note } = open({ clinic_phone: null });
    expect(to).toBe('');
    expect(note).toContain('will ask who');
  });

  it.each([
    ['9876543210', '+91', '919876543210'],
    ['09876543210', '+91', '919876543210'],
    ['919876543210', '+91', '919876543210'],
    ['+91 98765 43210', '+91', '919876543210'],
    ['+971 50 123 4567', '+91', '971501234567'],
    ['501234567', '+971', '971501234567'],
    ['+91 987654', '+91', ''],
    [null, null, ''],
  ])('reads %s', (phone, code, digits) => expect(whatsappDigits(phone, code)).toBe(digits));

  it('is a button in the email to support, and only once there is a UPI ID', () => {
    expect(planRequestEmail(row, 'Sent', paymentWhatsApp(row, payee, APP)).html).toContain('Send price on WhatsApp</a>');
    expect(paymentWhatsApp(row, null, APP)).toBeNull();
    expect(paymentWhatsApp({ ...row, ...held('currency') }, payee, APP)).toBeNull();
    expect(planRequestEmail(row, 'Not sent', null).html).not.toContain('WhatsApp');
  });
});

describe('feedbackEmail', () => {
  const base = { category: 'support' as const, message: 'Topic: Billing\n\nMessage:\nHow do I <pay>?', userId: 'u1', userName: 'Asha Nair', userEmail: 'asha@example.com', clinicId: 'c1', clinicName: 'Test Clinic' };
  it('names the person and clinic, and Reply reaches them', () => {
    const mail = feedbackEmail(base);
    expect(mail.subject).toBe('Support request: Asha Nair, Test Clinic');
    expect(mail.replyTo).toEqual({ email: 'asha@example.com', name: 'Asha Nair' });
    expect(mail.html).toContain('How do I &lt;pay&gt;?');
  });
  it('an unconfirmed address is never the one to reply to', () => expect(feedbackEmail({ ...base, userEmail: null }).replyTo).toBeUndefined());
});

it('an app error has nobody to reply to', () => {
  const mail = errorEmail({ message: 'l.current is null', stack: 'at <x>', url: '/settings' });
  expect(mail.subject).toBe('App error: l.current is null');
  expect(mail.replyTo).toBeUndefined();
  expect(mail.html).toContain('at &lt;x&gt;');
});

it('knows the plan messages older copies of the app send, and nothing a person writes', () => {
  expect(isOldPlanRequestMessage('New clinic, chose Solo on the website\n\nClinic: X')).toBe(true);
  expect(isOldPlanRequestMessage('Upgrade request: Practice\n\nClinic: X')).toBe(true);
  expect(isOldPlanRequestMessage('Topic: Billing\n\nMessage:\nUpgrade request: when?')).toBe(false);
});

describe('what became of an email', () => {
  it('says the best that is known, whatever the spelling or the order', () => {
    const of = (...names: string[]) => outcomeOf(names.map((event) => ({ event, reason: `why ${event}` })));
    expect(of('requests')).toBeNull();
    expect(of('requests', 'deferred')).toEqual({ outcome: 'delayed', reason: 'why deferred' });
    expect(of('deferred', 'delivered', 'requests')).toEqual({ outcome: 'delivered', reason: null });
    expect(of('delivered', 'loadedByProxy')?.outcome).toBe('delivered');
    expect(of('opened', 'delivered')?.outcome).toBe('opened');
    expect(of('hardBounces', 'requests')).toEqual({ outcome: 'bounced', reason: 'why hardBounces' });
    expect([of('hard_bounce')?.outcome, of('blocked')?.outcome, of('spam', 'opened')?.outcome]).toEqual(['bounced', 'blocked', 'spam']);
  });

  describe('asking Brevo', () => {
    const deps = (answer: () => Response) => {
      const fetch = vi.fn(async (_url: string) => answer());
      return { fetch, deps: { apiKey: 'k', fetch: fetch as unknown as typeof globalThis.fetch } };
    };
    const due = (n: number) => async () => Array.from({ length: n }, (_, i) => ({ message_id: `m${i + 1}`, brevo_id: `<${i + 1}@relay>` }));

    it('asks once however many are due, and gives each its own answer', async () => {
      const brevo = deps(() => Response.json({ events: [
        { messageId: '<2@relay>', event: 'hardBounces', reason: 'no such address' }, { messageId: '<1@relay>', event: 'delivered' },
        { messageId: '<9@relay>', event: 'spam' }, { messageId: '<20@relay>', event: 'requests' }, { messageId: '<3@relay>', event: 'delivered' }, { event: 'blocked' },
      ] }));
      const save = vi.fn(async () => {});
      expect(await checkOutcomes({ claim: due(8), save }, brevo.deps)).toBe(3);
      expect(brevo.fetch).toHaveBeenCalledTimes(1);
      expect(save.mock.calls).toEqual([['m1', 'delivered', null], ['m2', 'bounced', 'no such address'], ['m3', 'delivered', null]]);
    });

    it('asks nothing when none is due, and saves nothing when Brevo refuses', async () => {
      const brevo = deps(() => new Response('', { status: 429 }));
      const save = vi.fn(async () => {});
      expect(await checkOutcomes({ claim: due(0), save }, brevo.deps)).toBe(0);
      expect(brevo.fetch).not.toHaveBeenCalled();
      await expect(checkOutcomes({ claim: due(2), save }, brevo.deps)).rejects.toThrow('Brevo 429');
      expect(save).not.toHaveBeenCalled();
    });

    it('one that cannot be saved does not hold up the next', async () => {
      const brevo = deps(() => Response.json({ events: [1, 2].map((i) => ({ messageId: `<${i}@relay>`, event: 'delivered' })) }));
      const save = vi.fn(async (id: string) => { if (id === 'm1') throw new Error('no'); });
      const log = vi.fn();
      expect(await checkOutcomes({ claim: due(2), save }, brevo.deps, log)).toBe(1);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('m1'));
    });
  });
});

describe('sending', () => {
  const ok = () => new Response('{}', { status: 201 });
  const bad = (status: number) => new Response('nope', { status });
  const setup = (...answers: (() => Response | Error)[]) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => {
      const a = (answers.length > 1 ? answers.shift()! : answers[0])();
      if (a instanceof Error) throw a;
      return a;
    });
    const sleep = vi.fn(async () => {});
    return { fetch, sleep, deps: { apiKey: 'k', supportEmail: 'support@example.com', fetch: fetch as unknown as typeof globalThis.fetch, sleep } satisfies MailerDeps };
  };
  const body = (fetch: ReturnType<typeof setup>['fetch'], call = 0) => JSON.parse(String(fetch.mock.calls[call][1].body));

  it('goes to support, with Reply set to the customer', async () => {
    const { fetch, deps } = setup(ok);
    await sendSupportEmail(planRequestEmail(row), deps);
    expect(body(fetch)).toMatchObject({ to: [{ email: 'support@example.com' }], replyTo: { email: 'asha@example.com' }, subject: 'New Solo request (yearly): Test Clinic' });
  });

  it('gives Brevo\'s id for it, and none when there is none', async () => {
    const withId = setup(() => Response.json({ messageId: '<1@relay>' }, { status: 201 }));
    expect(await sendSupportEmail(planRequestEmail(row), withId.deps)).toBe('<1@relay>');
    expect(await sendSupportEmail(planRequestEmail(row), setup(() => new Response('', { status: 201 })).deps)).toBeNull();
  });

  it('tries again when Brevo is busy or not reached', async () => {
    const { fetch, sleep, deps } = setup(() => bad(503), () => new Error('connection reset'), ok);
    await sendSupportEmail(planRequestEmail(row), deps);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[1000], [4000]]);
  });

  it('gives up after three tries, and at once when it is refused', async () => {
    const busy = setup(() => bad(500));
    await expect(sendSupportEmail(planRequestEmail(row), busy.deps)).rejects.toThrow('Brevo 500');
    expect(busy.fetch).toHaveBeenCalledTimes(3);
    const refused = setup(() => bad(401));
    await expect(sendSupportEmail(planRequestEmail(row), refused.deps)).rejects.toThrow('Brevo 401');
    expect(refused.fetch).toHaveBeenCalledTimes(1);
  });

  it('a plan request that fails is logged and left unsent, and the next one still goes', async () => {
    const { deps } = setup(() => bad(400), ok);
    const markSent = vi.fn(async () => {});
    const log = vi.fn();
    const claim = async () => [{ ...row, request_id: 'r1', attempt: 4 }, { ...row, request_id: 'r2' }];
    expect(await sendDuePlanRequests({ claim, markSent, markPaymentSent: vi.fn() }, deps, log)).toEqual({ sent: 1, failed: 1 });
    expect(markSent.mock.calls).toEqual([['r2']]);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/r1: email not sent \(try 4\): Brevo 400/));
  });

  describe('the payment details', () => {
    const run = async (answers: (() => Response | Error)[], change: Partial<PlanRequestRow> = {}, extra: Partial<MailerDeps> = {}) => {
      const { fetch, deps } = setup(...answers);
      const db = { claim: async () => [{ ...row, ...change }], markSent: vi.fn(async () => {}), markPaymentSent: vi.fn(async () => {}) };
      const summary = await sendDuePlanRequests(db, { ...deps, payee: { id: 'theranet@okbank', name: 'Test Payee' }, qrPng: async () => 'cG5n', ...extra }, vi.fn());
      return { summary, db, mails: fetch.mock.calls.map((_, i) => body(fetch, i)) };
    };

    it('go to the customer with the QR code, and support is told the amount', async () => {
      const { mails, db } = await run([ok]);
      expect(mails.map((m) => m.to[0].email)).toEqual(['asha@example.com', 'support@example.com']);
      expect(mails[0].attachment).toEqual([{ name: 'theranet-upi-qr.png', content: 'cG5n' }]);
      expect(mails[1].textContent).toContain('Payment email: Sent, asking for ₹3,588 a year');
      expect(db.markPaymentSent).toHaveBeenCalledWith('r1');
    });

    it('are not sent twice when only the email to support has to be tried again', async () => {
      const { mails } = await run([ok], { payment_emailed_at: '2026-12-27T07:00:00Z' });
      expect(mails.map((m) => m.to[0].email)).toEqual(['support@example.com']);
      expect(mails[0].textContent).toContain('Payment email: Sent');
      expect(mails[0].textContent).toContain('https://wa.me/919876543210?text=');
    });

    it('that are refused leave the job to support, which still hears of the request', async () => {
      const { mails, db, summary } = await run([() => bad(400), ok]);
      expect(mails[1].textContent).toContain('Payment email: Could not be sent. Please send the price yourself.');
      expect(db.markPaymentSent).not.toHaveBeenCalled();
      expect(summary).toEqual({ sent: 1, failed: 0 });
    });

    it('go without a QR code when it cannot be made', async () => {
      const { mails } = await run([ok], {}, { qrPng: async () => Promise.reject(new Error('no')) });
      expect(mails[0].to[0].email).toBe('asha@example.com');
      expect(mails[0].attachment).toBeUndefined();
      expect(mails[0].htmlContent + mails[0].textContent).not.toContain('QR');
    });

    it('stay unsent until the UPI ID is set, and support is told', async () => {
      const { mails } = await run([ok], {}, { payee: null });
      expect(mails).toHaveLength(1);
      expect(mails[0].textContent).toContain('Payment email: Not sent: your UPI ID is not set up.');
    });
  });
});
