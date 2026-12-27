import { describe, expect, it, vi } from 'vitest';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { sendDuePlanRequests, sendSupportEmail, type MailerDeps } from '../../supabase/functions/_shared/sendSupportEmail';
import { errorEmail, feedbackEmail, isOldPlanRequestMessage, PLAN_NAMES, planRequestEmail, type PlanRequestRow } from '../../supabase/functions/_shared/supportEmails';

const row: PlanRequestRow = {
  request_id: 'r1', clinic_name: 'Test Clinic', clinic_phone: '+91 98765 43210', admin_name: 'Asha Nair', admin_email: 'asha@example.com',
  current_tier: 'lite', requested_tier: 'solo', billing: 'yearly', source: 'signup', feature: null, visits_this_month: 0, visit_cap: 60, attempt: 1,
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
    expect(await sendDuePlanRequests({ claim, markSent }, deps, log)).toEqual({ sent: 1, failed: 1 });
    expect(markSent.mock.calls).toEqual([['r2']]);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/r1: email not sent \(try 4\): Brevo 400/));
  });
});
