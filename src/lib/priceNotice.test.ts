import { describe, expect, it, vi } from 'vitest';
import { priceNoticeEmail, sendDuePriceNotices, type PriceNoticeRow } from '../../supabase/functions/_shared/priceNotice';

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
    const result = await sendDuePriceNotices({ claim: async () => [row, { ...row, notice_id: 'n2' }], markSent }, { apiKey: 'k', supportEmail: 'support@example.com', fetch: send as unknown as typeof fetch }, () => {});
    expect(result).toEqual({ sent: 1, failed: 1 });
    expect(markSent.mock.calls).toEqual([['n2']]);
  });
});
