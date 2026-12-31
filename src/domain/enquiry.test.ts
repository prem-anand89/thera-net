import { describe, expect, it } from 'vitest';
import {
  CLOSE_REASONS,
  closeReasonLabel,
  contactLine,
  countFollowUpsDue,
  enquiriesForTab,
  enquiryKind,
  enquiryStage,
  enquiryTab,
  followUpState,
  primaryAction,
  topicLabel,
  countNeedsAttention,
  enquiryAlertLabel,
  enquiryAlerts,
  enquiryStatus,
  rowUrgency,
  linkableEnquiry,
  needsAttention,
  wantedSoon,
  reopenFollowUp,
  workOrder,
} from './enquiry';

const NOW = new Date('2026-12-19T12:00:00Z').getTime();

describe('enquiry kind and primary action', () => {
  it('reads a row with no kind as an appointment request', () => {
    expect(enquiryKind({})).toBe('appointment');
    expect(enquiryKind({ kind: 'general' })).toBe('general');
  });
  it('leads with Book for an appointment request and Update for a general enquiry', () => {
    expect(primaryAction({})).toBe('book');
    expect(primaryAction({ kind: 'appointment' })).toBe('book');
    expect(primaryAction({ kind: 'general' })).toBe('update');
  });
});

describe('enquiryStage', () => {
  it('is New until a contact is recorded, then Contacted', () => {
    expect(enquiryStage({ firstContactAt: null, lastContactAt: null, lastContactResult: null })).toBe('new');
    expect(enquiryStage({})).toBe('new');
    expect(enquiryStage({ firstContactAt: '2026-12-19T10:00:00Z', lastContactAt: '2026-12-19T10:00:00Z', lastContactResult: 'no_reply' })).toBe('contacted');
  });
});

describe('contactLine', () => {
  it('is null with no contact', () => {
    expect(contactLine({ lastContactResult: null, lastContactAt: null }, NOW)).toBeNull();
  });
  it('shows the result and how long ago', () => {
    expect(contactLine({ lastContactResult: 'spoke', lastContactAt: '2026-12-19T10:00:00Z' }, NOW)).toBe('Spoke, 2 h ago');
    expect(contactLine({ lastContactResult: 'no_reply', lastContactAt: '2026-12-19T11:50:00Z' }, NOW)).toBe('No answer, 10 min ago');
  });
});

describe('followUpState', () => {
  it('compares the date with today', () => {
    expect(followUpState({ followUpOn: null }, '2026-12-19')).toBeNull();
    expect(followUpState({ followUpOn: '2026-12-18' }, '2026-12-19')).toBe('overdue');
    expect(followUpState({ followUpOn: '2026-12-19' }, '2026-12-19')).toBe('today');
    expect(followUpState({ followUpOn: '2026-12-20' }, '2026-12-19')).toBe('upcoming');
  });
  it('counts only open rows due today or earlier', () => {
    const rows = [
      { status: 'pending' as const, followUpOn: '2026-12-18' },
      { status: 'pending' as const, followUpOn: '2026-12-19' },
      { status: 'pending' as const, followUpOn: '2026-12-25' },
      { status: 'pending' as const, followUpOn: null },
      { status: 'declined' as const, followUpOn: '2026-12-18' },
    ];
    expect(countFollowUpsDue(rows, '2026-12-19')).toBe(2);
  });
});

describe('close reasons', () => {
  it('lists the eight reasons in order, without lapsed', () => {
    expect(CLOSE_REASONS.map((r) => r.value)).toEqual([
      'chose_another_provider', 'cost', 'timing_or_location', 'not_suitable', 'unable_to_contact', 'information_only', 'duplicate', 'other',
    ]);
  });
  it('labels lapsed, a known reason, and a legacy row with none', () => {
    expect(closeReasonLabel('lapsed')).toBe('Closed automatically');
    expect(closeReasonLabel('not_suitable')).toBe('Not suitable for our services');
    expect(closeReasonLabel(null)).toBe('Not recorded');
    expect(closeReasonLabel(undefined)).toBe('Not recorded');
  });
  it('labels topics', () => {
    expect(topicLabel('condition_or_service')).toBe('Condition or service');
    expect(topicLabel(null)).toBeNull();
  });
});

describe('tabs', () => {
  const row = (id: string, status: 'pending' | 'confirmed' | 'declined', createdAt: string, closedAt: string | null = null) => ({ id, status, createdAt, closedAt, updatedAt: createdAt });
  it('maps status to tab', () => {
    expect(enquiryTab({ status: 'pending' })).toBe('open');
    expect(enquiryTab({ status: 'confirmed' })).toBe('booked');
    expect(enquiryTab({ status: 'declined' })).toBe('closed');
  });
  it('orders Open oldest first and Closed by when it was closed, newest first', () => {
    const rows = [
      row('a', 'pending', '2026-12-02T00:00:00Z'),
      row('b', 'pending', '2026-12-01T00:00:00Z'),
      row('c', 'declined', '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z'),
      row('d', 'declined', '2026-12-05T00:00:00Z', '2026-12-08T00:00:00Z'),
      row('e', 'confirmed', '2026-12-05T00:00:00Z'),
    ];
    expect(enquiriesForTab(rows, 'open').map((r) => r.id)).toEqual(['b', 'a']);
    expect(enquiriesForTab(rows, 'closed').map((r) => r.id)).toEqual(['c', 'd']);
    expect(enquiriesForTab(rows, 'booked').map((r) => r.id)).toEqual(['e']);
  });
});

describe('needsAttention', () => {
  const base = { status: 'pending' as const, followUpOn: null, firstContactAt: null, lastContactAt: null, lastContactResult: null };
  const now = new Date('2026-12-20T12:00:00Z').getTime();
  it('counts a New enquiry over 24 h old, not a fresh one', () => {
    expect(needsAttention({ ...base, createdAt: '2026-12-19T10:00:00Z' }, '2026-12-20', now)).toBe(true);
    expect(needsAttention({ ...base, createdAt: '2026-12-20T06:00:00Z' }, '2026-12-20', now)).toBe(false);
  });
  it('does not count a contacted enquiry just for its age', () => {
    expect(needsAttention({ ...base, createdAt: '2026-12-10T10:00:00Z', lastContactResult: 'spoke', lastContactAt: '2026-12-19T10:00:00Z' }, '2026-12-20', now)).toBe(false);
  });
  it('counts a follow-up due today or overdue, not an upcoming one', () => {
    const row = { ...base, createdAt: '2026-12-19T10:00:00Z', lastContactResult: 'spoke' as const };
    expect(needsAttention({ ...row, followUpOn: '2026-12-20' }, '2026-12-20', now)).toBe(true);
    expect(needsAttention({ ...row, followUpOn: '2026-12-18' }, '2026-12-20', now)).toBe(true);
    expect(needsAttention({ ...row, followUpOn: '2026-12-21' }, '2026-12-20', now)).toBe(false);
  });
  it('ignores closed rows and counts the list', () => {
    const rows = [{ ...base, createdAt: '2026-12-01T00:00:00Z' }, { ...base, status: 'declined' as const, createdAt: '2026-12-01T00:00:00Z' }];
    expect(countNeedsAttention(rows, '2026-12-20', now)).toBe(1);
  });
});

describe('reopen follow-up', () => {
  it('sends today + 3 when the row would lapse again at once', () => {
    expect(reopenFollowUp({ preferredDate: '2026-12-01', createdAt: '2026-11-20T00:00:00Z' }, '2026-12-20')).toBe('2026-12-23');
    expect(reopenFollowUp({ preferredDate: null, createdAt: '2026-11-01T00:00:00Z' }, '2026-12-20')).toBe('2026-12-23');
  });
  it('leaves it to the server when the row is still fresh', () => {
    expect(reopenFollowUp({ preferredDate: '2026-12-25', createdAt: '2026-12-01T00:00:00Z' }, '2026-12-20')).toBeNull();
    expect(reopenFollowUp({ preferredDate: null, createdAt: '2026-12-10T00:00:00Z' }, '2026-12-20')).toBeNull();
  });
});

describe('workOrder', () => {
  const base = { status: 'pending' as const, followUpOn: null, firstContactAt: null, lastContactAt: null, lastContactResult: null, preferredDate: null as string | null };
  const now = new Date('2026-12-20T12:00:00Z').getTime();
  it('puts needs-attention first, then the rest, then past-day rows', () => {
    const fresh = { ...base, createdAt: '2026-12-20T09:00:00Z', id: 'fresh' };
    const old = { ...base, createdAt: '2026-12-10T09:00:00Z', id: 'old' };
    const contacted = { ...base, createdAt: '2026-12-05T09:00:00Z', lastContactResult: 'spoke' as const, id: 'contacted' };
    const past = { ...base, createdAt: '2026-12-01T09:00:00Z', preferredDate: '2026-12-10', id: 'past' };
    const dealtWith = { ...past, lastContactResult: 'spoke' as const };
    expect(workOrder([dealtWith, fresh, contacted, old], '2026-12-20', now).map((r) => r.id)).toEqual(['old', 'contacted', 'fresh', 'past']);
  });
  it('puts a new request for today, tomorrow or a day already gone before everything else, soonest day first', () => {
    const old = { ...base, createdAt: '2026-12-10T09:00:00Z', id: 'old' };
    const want = (id: string, day: string) => ({ ...base, createdAt: '2026-12-20T09:00:00Z', preferredDate: day, id });
    const rows = [old, want('later', '2026-12-24'), want('tomorrow', '2026-12-21'), want('missed', '2026-12-18'), want('today', '2026-12-20')];
    expect(workOrder(rows, '2026-12-20', now).map((r) => r.id)).toEqual(['missed', 'today', 'tomorrow', 'old', 'later']);
  });
});

describe('wantedSoon', () => {
  const base = { status: 'pending' as const, createdAt: '2026-12-20T09:00:00Z', followUpOn: null, firstContactAt: null, lastContactAt: null, lastContactResult: null };
  const now = new Date('2026-12-20T12:00:00Z').getTime();
  it('counts at once, without waiting 24 hours, and says so', () => {
    expect(needsAttention({ ...base, preferredDate: '2026-12-20' }, '2026-12-20', now)).toBe(true);
    expect(needsAttention({ ...base, preferredDate: '2026-12-22' }, '2026-12-20', now)).toBe(false);
    expect(enquiryStatus({ ...base, preferredDate: '2026-12-20' }, '2026-12-20')).toEqual({ label: 'Wants today', tone: 'due' });
    expect(enquiryStatus({ ...base, preferredDate: '2026-12-21' }, '2026-12-20')).toEqual({ label: 'Wants tomorrow', tone: 'due' });
    expect(enquiryStatus({ ...base, preferredDate: '2026-12-18' }, '2026-12-20').tone).toBe('overdue');
  });
  it('is over once someone has contacted them or set a day to call', () => {
    expect(wantedSoon({ ...base, preferredDate: '2026-12-20', lastContactResult: 'spoke' }, '2026-12-20')).toBe(false);
    expect(wantedSoon({ ...base, preferredDate: '2026-12-20', followUpOn: '2026-12-22' }, '2026-12-20')).toBe(false);
  });
});

describe('linkableEnquiry', () => {
  const row = (id: string, over: Record<string, unknown> = {}) => ({ id, status: 'pending' as const, kind: 'appointment' as const, phone: '+91 98200 00111', createdAt: '2026-12-10T00:00:00Z', ...over });
  it('finds the open appointment request for the same number whatever its format', () => {
    expect(linkableEnquiry([row('a')], '09820000111', '+91')?.id).toBe('a');
  });
  it('takes the oldest when there are several, and ignores closed, general and other numbers', () => {
    const rows = [row('new', { createdAt: '2026-12-15T00:00:00Z' }), row('old'), row('closed', { status: 'declined' }), row('gen', { kind: 'general' }), row('other', { phone: '9811112222' })];
    expect(linkableEnquiry(rows, '9820000111', '+91')?.id).toBe('old');
  });
  it('never matches a short or empty number', () => {
    expect(linkableEnquiry([row('a', { phone: '123' })], '123', '+91')).toBeNull();
    expect(linkableEnquiry([row('a')], '', '+91')).toBeNull();
  });
});

describe('status words, row colour and alerts', () => {
  const today = '2026-12-20';
  const now = new Date('2026-12-20T12:00:00Z').getTime();
  const row = { status: 'pending' as const, createdAt: '2026-12-10T10:00:00Z', followUpOn: null as string | null, firstContactAt: null, lastContactAt: null, lastContactResult: null };
  const spoke = { ...row, lastContactResult: 'spoke' as const };
  it('says what to do next', () => {
    expect(enquiryStatus(row, today).label).toBe('New');
    expect(enquiryStatus({ ...row, followUpOn: '2026-12-23' }, today).label).toBe('Follow-up 23 Dec');
    expect(enquiryStatus({ ...spoke, followUpOn: '2026-12-29' }, today).label).toBe('Follow-up 29 Dec');
    expect(enquiryStatus({ ...spoke, followUpOn: today }, today).label).toBe('Follow-up today');
    expect(enquiryStatus({ ...spoke, followUpOn: '2026-12-18' }, today).label).toBe('Overdue since 18 Dec');
    expect(enquiryStatus(spoke, today).label).toBe('No follow-up date');
  });
  it('colours by age only while nobody has dealt with it, then by the reminder', () => {
    expect(rowUrgency(row, today, now)).toBe('rust');
    expect(rowUrgency(spoke, today, now)).toBe('normal');
    expect(rowUrgency({ ...spoke, followUpOn: '2026-12-29' }, today, now)).toBe('normal');
    expect(rowUrgency({ ...spoke, followUpOn: today }, today, now)).toBe('amber');
    expect(rowUrgency({ ...spoke, followUpOn: '2026-12-18' }, today, now)).toBe('rust');
  });
  it('a later reminder keeps a reopened, never contacted row out of needs attention', () => {
    expect(needsAttention({ ...row, followUpOn: '2026-12-23' }, today, now)).toBe(false);
  });
  it('alerts on new enquiries at once and on calls due, not on people waiting for a later call', () => {
    const alert = enquiryAlerts(
      [row, { ...spoke, followUpOn: today }, { ...spoke, followUpOn: '2026-12-29' }, spoke, { ...row, status: 'declined' as const }],
      today
    );
    expect(alert).toEqual({ fresh: 1, callsDue: 1, total: 2 });
    expect(enquiryAlertLabel(alert)).toBe('1 new enquiry, 1 enquiry call due');
    expect(enquiryAlertLabel({ fresh: 0, callsDue: 2, total: 2 })).toBe('2 enquiry calls due');
  });
});
