// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.fn();
vi.mock('@/services/planRequestService', () => ({ planRequestService: { send: (...a: unknown[]) => send(...a) } }));

import { db } from '@/lib/db';
import { captureSignupLink, chosenPlan, chosenPlanToMention, dismissChosenPlan, openedForSignup, requestChosenPlan, signupLinkUsed } from './chosenPlan';

const clinic = { id: 'c1', name: 'Apex' };

beforeEach(async () => {
  localStorage.clear();
  signupLinkUsed();
  send.mockReset().mockResolvedValue('r1');
  await db.meta.clear();
});
afterEach(() => vi.useRealTimers());

describe('captureSignupLink', () => {
  it('keeps a paid plan and opens sign-up', () => {
    captureSignupLink('?signup=1&plan=clinic');
    expect(openedForSignup()).toBe(true);
    expect(chosenPlan()).toBe('clinic');
  });

  it('ignores a plan it does not know, and a plan without signup=1', () => {
    captureSignupLink('?signup=1&plan=gold');
    expect(openedForSignup()).toBe(true);
    expect(chosenPlan()).toBeNull();
    signupLinkUsed();
    captureSignupLink('?plan=solo');
    expect(openedForSignup()).toBe(false);
    expect(chosenPlan()).toBeNull();
  });

  it('the newest link wins, and Starter clears an earlier choice', () => {
    captureSignupLink('?signup=1&plan=solo');
    captureSignupLink('?signup=1&plan=clinic_plus');
    expect(chosenPlan()).toBe('clinic_plus');
    captureSignupLink('?signup=1&plan=lite');
    expect(chosenPlan()).toBeNull();
  });

  it('forgets the choice after a week', () => {
    vi.useFakeTimers({ now: new Date('2027-01-01T00:00:00Z'), toFake: ['Date'] });
    captureSignupLink('?signup=1&plan=solo');
    vi.setSystemTime(new Date('2027-01-07T00:00:00Z'));
    expect(chosenPlan()).toBe('solo');
    vi.setSystemTime(new Date('2027-01-09T00:00:00Z'));
    expect(chosenPlan()).toBeNull();
  });
});

describe('requestChosenPlan', () => {
  it('sends it once, then Workspace mentions it until it is dismissed or the clinic has the plan', async () => {
    captureSignupLink('?signup=1&plan=solo');
    expect(await requestChosenPlan(clinic)).toBe('r1');
    expect(await requestChosenPlan(clinic)).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]).toEqual([clinic, { tier: 'solo', source: 'signup', feature: null, billing: null }]);
    expect(await chosenPlanToMention('c1', 'lite')).toEqual({ tier: 'solo', billing: null, requestId: 'r1' });
    expect(await chosenPlanToMention('c1', 'solo')).toBeNull();
    expect(await chosenPlanToMention('c2', 'lite')).toBeNull();
    await dismissChosenPlan('c1');
    expect(await chosenPlanToMention('c1', 'lite')).toBeNull();
  });

  it('still reads a note kept by an older version', async () => {
    await db.meta.put({ key: 'chosenPlan:c1', value: 'solo:yearly' });
    expect(await chosenPlanToMention('c1', 'lite')).toEqual({ tier: 'solo', billing: 'yearly', requestId: null });
    await db.meta.put({ key: 'chosenPlan:c1', value: 'clinic' });
    expect(await chosenPlanToMention('c1', 'lite')).toEqual({ tier: 'clinic', billing: null, requestId: null });
  });

  it('uses the plan kept with the account when the email was confirmed on another device', async () => {
    await requestChosenPlan(clinic, { chosen_plan: 'clinic' });
    expect(send.mock.calls[0][1]).toMatchObject({ tier: 'clinic' });
  });

  it.each(['yearly', 'monthly'])('sends %s billing from the link, and Workspace can say it', async (billing) => {
    captureSignupLink(`?signup=1&plan=clinic&billing=${billing}`);
    await requestChosenPlan(clinic);
    expect(send.mock.calls[0][1]).toMatchObject({ tier: 'clinic', billing });
    expect(await chosenPlanToMention('c1', 'lite')).toEqual({ tier: 'clinic', billing, requestId: 'r1' });
  });

  it('uses the billing kept with the account, but never pairs it with a newer link', async () => {
    const account = { chosen_plan: 'solo', chosen_billing: 'yearly' };
    await requestChosenPlan(clinic, account);
    expect(send.mock.calls[0][1]).toMatchObject({ tier: 'solo', billing: 'yearly' });
    captureSignupLink('?signup=1&plan=clinic');
    await requestChosenPlan(clinic, account);
    expect(send.mock.calls[1][1]).toMatchObject({ tier: 'clinic', billing: null });
  });

  it('ignores a billing it does not know, and keeps the plan', async () => {
    captureSignupLink('?signup=1&plan=solo&billing=weekly');
    await requestChosenPlan(clinic);
    expect(send.mock.calls[0][1]).toMatchObject({ tier: 'solo', billing: null });
  });

  it('does nothing without a choice, or with one that is not a plan', async () => {
    await requestChosenPlan(clinic, null);
    await requestChosenPlan(clinic, { chosen_plan: 'lite' });
    expect(send).not.toHaveBeenCalled();
  });

  it('a request that fails is not an error for the person, and nothing is promised', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    send.mockRejectedValueOnce(new Error('offline'));
    captureSignupLink('?signup=1&plan=solo');
    await expect(requestChosenPlan(clinic)).resolves.toBeNull();
    expect(await chosenPlanToMention('c1', 'lite')).toBeNull();
  });
});
