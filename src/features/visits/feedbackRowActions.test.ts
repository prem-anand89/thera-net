import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toFriendlyMessage } from '@/lib/errors';

const askForFeedback = vi.fn();
const resend = vi.fn();
const askForGoogleReview = vi.fn();
const error = vi.fn();
vi.mock('@/services', () => ({ feedbackService: { askForFeedback, resend, askForGoogleReview } }));
vi.mock('@/lib/notify', () => ({ notify: { error: (m: string) => error(m) } }));

const { feedbackRowActions } = await import('./feedbackRowActions');

const row = { visitId: 'v1', patientName: 'Asha', patientPhone: '9876543210', googleReviewUrl: 'https://g.example/r' };
const actions = feedbackRowActions({ id: 'c1', name: 'Clinic' }, new Map([['v1', { token: 't' }]]) as never);

describe('feedback actions on a visit row', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['asking for feedback', askForFeedback, () => actions.onAskForFeedback(row as never)],
    ['resending', resend, () => actions.onResendFeedback(row as never)],
    ['asking for a Google review', askForGoogleReview, () => actions.onAskForGoogleReview(row as never)],
  ])('says so when %s fails', async (_name, service, run) => {
    const failure = new Error('No connection');
    service.mockRejectedValue(failure);
    run();
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith(toFriendlyMessage(failure)));
  });
});
