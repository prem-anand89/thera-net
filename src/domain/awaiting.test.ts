import { describe, expect, it } from 'vitest';
import type { AppointmentRequest } from './types';
import { bookedAppointmentLabel, ageClass, ageLabel, countOpenOverHours, awaitingDuplicateNotes, bookedNoteFor, awaitingMessage, awaitingOrder, awaitingWants, isPastDay, openingFor } from './awaiting';
import { matchingWaitlistEntries } from './waitlistMatch';

const req = (id: string, over: Partial<AppointmentRequest> = {}): AppointmentRequest =>
  ({
    id,
    clinicId: 'c1',
    name: id,
    phone: '9820000001',
    email: null,
    preferredTherapistId: null,
    notes: null,
    preferredDate: null,
    preferredTimeText: null,
    status: 'pending',
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '',
    ...over,
  }) as AppointmentRequest;

describe('awaitingOrder', () => {
  it('lists public and staff entries together, oldest first, pending only', () => {
    const list = awaitingOrder(
      [
        req('b', { createdAt: '2026-11-03T09:00:00Z', isWaitlist: true }),
        req('a', { createdAt: '2026-11-02T09:00:00Z' }),
        req('gone', { status: 'declined' } as never),
      ],
      '2026-11-05'
    );
    expect(list.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('sinks an entry whose day has passed to the bottom, but keeps it', () => {
    const list = awaitingOrder(
      [
        req('old', { createdAt: '2026-10-01T09:00:00Z', preferredDate: '2026-11-03' }),
        req('new', { createdAt: '2026-11-04T09:00:00Z', preferredDate: '2026-11-07' }),
        req('open', { createdAt: '2026-11-04T10:00:00Z' }),
      ],
      '2026-11-05'
    );
    expect(list.map((r) => r.id)).toEqual(['new', 'open', 'old']);
    expect(isPastDay(list[2], '2026-11-05')).toBe(true);
    expect(isPastDay(req('today', { preferredDate: '2026-11-05' }), '2026-11-05')).toBe(false);
  });
});

describe('awaitingWants', () => {
  it('says "Preferred date passed (3 Nov)" once the day has passed', () => {
    expect(awaitingWants(req('x', { preferredDate: '2026-11-03' }), '2026-11-05')).toBe('Preferred date passed (3 Nov)');
  });
  it('gives the day and part of the day, or "Any day"', () => {
    expect(awaitingWants(req('x', { preferredDate: '2026-11-06', preferredTimeOfDay: 'morning' }), '2026-11-05')).toBe('Fri, 6 Nov, morning');
    expect(awaitingWants(req('x', { preferredTimeOfDay: 'any' }), '2026-11-05')).toBe('Any day');
    expect(awaitingWants(req('x', { preferredTimeText: 'after 5pm' }), '2026-11-05')).toBe('Any day, after 5pm');
  });
});

describe('awaitingMessage', () => {
  it('after a missed call says so and asks for a reply, for either kind', () => {
    expect(awaitingMessage({ patientName: 'Suresh', clinicName: 'Test Clinic', kind: 'general', missedCall: true })).toBe('Hi Suresh, this is Test Clinic. We tried to call you about your enquiry. Please reply here or call us when it suits you.');
  });
  it('notes the request and promises a call, never a slot', () => {
    const text = awaitingMessage({ patientName: 'Suresh', clinicName: 'Beyond Mechanics' });
    expect(text).toBe("Hi Suresh, this is Beyond Mechanics. We've noted your request for an appointment and will call you as soon as a time is free.");
    expect(text).not.toMatch(/confirmed|booked/i);
  });
  it('has its own wording for a general enquiry and does not mention an appointment', () => {
    const text = awaitingMessage({ patientName: 'Asha', clinicName: 'Beyond Mechanics', kind: 'general' });
    expect(text).toContain('Asha');
    expect(text).not.toMatch(/appointment|slot/i);
  });
});

describe('awaitingDuplicateNotes', () => {
  const appt = (over = {}) => ({ id: 'a', patientName: 'Suresh', patientPhone: '+91 98200 00001', scheduledAt: new Date(2099, 0, 5, 10, 30).toISOString(), status: 'confirmed', ...over }) as never;
  it('says so when the number is already has an open enquiry, or already has an upcoming appointment', () => {
    expect(awaitingDuplicateNotes('9820000001', [req('Suresh', { createdAt: '2026-11-03T10:00:00Z' })], [], new Date(2026, 10, 5))).toEqual(['Suresh already has an open enquiry (added 3 Nov).']);
    expect(awaitingDuplicateNotes('9820000001', [], [appt()], new Date(2026, 10, 5))[0]).toMatch(/Suresh already has an appointment on .*Jan/);
  });
  it('stays quiet for another number, a past or cancelled appointment, a dismissed request or a short number', () => {
    expect(awaitingDuplicateNotes('9820000002', [req('x')], [appt()], new Date(2026, 10, 5))).toEqual([]);
    expect(awaitingDuplicateNotes('9820000001', [], [appt({ scheduledAt: new Date(2020, 0, 1).toISOString() }), appt({ status: 'cancelled' })], new Date(2026, 10, 5))).toEqual([]);
    expect(awaitingDuplicateNotes('9820000001', [req('x', { status: 'declined' } as never)], [], new Date(2026, 10, 5))).toEqual([]);
    expect(awaitingDuplicateNotes('123', [req('x')], [], new Date())).toEqual([]);
  });
});

describe('bookedNoteFor', () => {
  const appt = (over = {}) => ({ id: 'a', patientName: 'Ananya', patientPhone: '812731273', scheduledAt: new Date(2099, 10, 6, 9, 30).toISOString(), status: 'confirmed', ...over }) as never;
  it('names the next upcoming booking for the same phone', () => {
    expect(bookedNoteFor({ phone: '+91 8127312731' }, [appt()], new Date(2026, 10, 5))).toBeNull();
    expect(bookedNoteFor({ phone: '812731273' }, [appt({ scheduledAt: new Date(2099, 11, 1, 9).toISOString() }), appt()], new Date(2026, 10, 5))).toMatch(/^Already booked for .*6 Nov/);
  });
  it('says nothing for cancelled, past or other-number bookings', () => {
    expect(bookedNoteFor({ phone: '812731273' }, [appt({ status: 'cancelled' }), appt({ scheduledAt: new Date(2020, 0, 1).toISOString() }), appt({ patientPhone: '999999999' })], new Date(2026, 10, 5))).toBeNull();
  });
});

describe('openingFor', () => {
  it('turns a freed appointment into the slot waiting entries are matched against', () => {
    const when = new Date(2026, 10, 6, 10, 30).toISOString();
    const opening = openingFor({ scheduledAt: when, therapistId: 't1' });
    expect(opening).toEqual({ date: '2026-11-06', therapistId: 't1', timeOfDay: 'morning' });
    const entries = [
      req('fits', { preferredDate: '2026-11-06', preferredTimeOfDay: 'morning' }),
      req('wrongDay', { preferredDate: '2026-11-07' }),
      req('wrongPart', { preferredDate: '2026-11-06', preferredTimeOfDay: 'evening' }),
    ];
    expect(matchingWaitlistEntries(entries, opening).map((r) => r.id)).toEqual(['fits']);
  });
});

describe('countOpenOverHours', () => {
  const now = new Date('2026-11-05T12:00:00Z').getTime();
  it('counts only open requests older than the cut-off', () => {
    const list = [
      { status: 'pending' as const, createdAt: '2026-11-04T10:00:00Z' },
      { status: 'pending' as const, createdAt: '2026-11-05T10:00:00Z' },
      { status: 'declined' as const, createdAt: '2026-11-01T10:00:00Z' },
    ];
    expect(countOpenOverHours(list, 24, now)).toBe(1);
  });
});

describe('age cues', () => {
  const now = new Date('2026-11-05T12:00:00Z').getTime();
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  it('classifies by how long the request has waited', () => {
    expect(ageClass(ago(23), now)).toBe('normal');
    expect(ageClass(ago(24), now)).toBe('normal');
    expect(ageClass(ago(25), now)).toBe('amber');
    expect(ageClass(ago(72), now)).toBe('amber');
    expect(ageClass(ago(73), now)).toBe('rust');
  });
  it('labels the age in minutes, hours or days', () => {
    expect(ageLabel(ago(0.5), now)).toBe('30 min ago');
    expect(ageLabel(ago(27), now)).toBe('27 h ago');
    expect(ageLabel(ago(24 * 3), now)).toBe('3 days ago');
  });
});

describe('bookedAppointmentLabel', () => {
  const appointments = [{ id: 'ap1', scheduledAt: '2026-11-06T04:00:00Z' }];
  it('gives the linked appointment in the clinic zone, or null when it is not here', () => {
    expect(bookedAppointmentLabel({ appointmentId: 'ap1' }, appointments, 'Asia/Kolkata')).toMatch(/^Appointment Fri, 6 Nov, 9:30\s?am$/i);
    expect(bookedAppointmentLabel({ appointmentId: 'gone' }, appointments)).toBeNull();
    expect(bookedAppointmentLabel({ appointmentId: null }, appointments)).toBeNull();
  });
});
