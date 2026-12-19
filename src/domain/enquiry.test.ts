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
} from './enquiry';

const NOW = new Date('2026-12-19T12:00:00Z').getTime();

describe('enquiry kind and primary action', () => {
  it('reads a row with no kind as an appointment request', () => {
    expect(enquiryKind({})).toBe('appointment');
    expect(enquiryKind({ kind: 'general' })).toBe('general');
  });
  it('leads with Book for an appointment request and Contacted for a general enquiry', () => {
    expect(primaryAction({})).toBe('book');
    expect(primaryAction({ kind: 'appointment' })).toBe('book');
    expect(primaryAction({ kind: 'general' })).toBe('contacted');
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
    expect(contactLine({ lastContactResult: 'spoke', lastContactAt: '2026-12-19T10:00:00Z' }, NOW)).toBe('Spoke to them, 2 h ago');
    expect(contactLine({ lastContactResult: 'no_reply', lastContactAt: '2026-12-19T11:50:00Z' }, NOW)).toBe('No reply, 10 min ago');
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
    expect(closeReasonLabel('lapsed')).toBe('Lapsed');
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
