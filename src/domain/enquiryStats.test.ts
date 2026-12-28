import { describe, expect, it } from 'vitest';
import { enquiryJourney, openEnquiries } from './enquiryStats';
import type { Appointment, AppointmentRequest, Visit } from './types';

const NOW = Date.parse('2026-12-28T06:00:00Z');
const ctx = { now: NOW, today: '2026-12-28', timeZone: 'Asia/Kolkata' };
const DEC = { from: '2026-12-01', to: '2026-12-31' };

const req = (id: string, over: Partial<AppointmentRequest> = {}) =>
  ({ id, status: 'pending', kind: 'appointment', source: 'staff', createdAt: '2026-12-02T05:00:00Z', ...over }) as AppointmentRequest;
const appt = (requestId: string, over: Partial<Appointment> = {}) =>
  ({ id: `a-${requestId}`, requestId, patientId: `p-${requestId}`, status: 'arrived', scheduledAt: '2026-12-03T05:00:00Z',
    createdAt: '2026-12-02T06:00:00Z', ...over }) as Appointment;
const visit = (id: string, patientId: string, visitDate: string, bill = 100000) =>
  ({ id, patientId, visitDate, actualBillPaise: bill }) as Visit;

describe('enquiry journey', () => {
  it('follows requests from booked, to came, to came back, to billed', () => {
    const s = enquiryJourney(
      [req('1', { status: 'confirmed' }), req('2', { status: 'confirmed' }), req('3', { status: 'confirmed' }), req('4')],
      [
        appt('1'),
        appt('2', { scheduledAt: '2026-12-20T05:00:00Z' }),
        appt('3', { status: 'confirmed', scheduledAt: '2026-12-30T05:00:00Z' }),
      ],
      [
        visit('v0', 'p-1', '2026-11-01', 999), // before the appointment: not from this enquiry
        visit('v1', 'p-1', '2026-12-03'),
        visit('v2', 'p-1', '2026-12-08', 50000),
        visit('v3', 'p-2', '2026-12-20'),
      ],
      DEC,
      ctx
    );
    expect(s.asked).toBe(4);
    expect(s.booked).toBe(3);
    expect(s.toCome).toBe(1);
    expect(s.dueSoFar).toBe(2);
    expect(s.came).toBe(2);
    // p-2 first came 8 days ago, so they are not yet counted either way.
    expect(s.backEligible).toBe(1);
    expect(s.cameBack).toBe(1);
    expect(s.tooSoon).toBe(1);
    expect(s.billedPaise).toBe(250000);
    expect(s.stillOpen).toBe(1);
  });

  it("uses the clinic's date, and leaves duplicates out altogether", () => {
    const s = enquiryJourney(
      [
        req('late', { createdAt: '2026-11-30T20:00:00Z' }), // 1 Dec in India
        req('old', { createdAt: '2026-11-30T10:00:00Z' }),
        req('dup', { status: 'declined', closedReason: 'duplicate' }),
      ],
      [],
      [],
      DEC,
      ctx
    );
    expect(s.asked).toBe(1);
    expect(s.whyNot).toEqual([]);
  });

  it('says why people did not book, and how questions ended', () => {
    const q = (id: string, over: Partial<AppointmentRequest>) => req(id, { kind: 'general', topic: 'fees', ...over });
    const s = enquiryJourney(
      [
        req('c1', { status: 'declined', closedReason: 'cost' }),
        req('c2', { status: 'declined', closedReason: 'cost' }),
        req('l', { status: 'declined', closedReason: 'lapsed' }),
        req('became', { topic: 'availability', source: 'online' }),
        q('answered', { status: 'declined', closedReason: 'information_only' }),
        q('dropped', { status: 'declined', closedReason: 'cost', topic: 'condition_or_service' }),
        q('open', { topic: null }),
      ],
      [],
      [],
      DEC,
      ctx
    );
    expect(s.asked).toBe(4);
    expect(s.whyNot).toEqual([
      { label: 'Cost', count: 2 },
      { label: 'Closed automatically', count: 1 },
    ]);
    expect(s.questions).toEqual({ total: 4, becameRequest: 1, answered: 1, droppedOut: 1, stillOpen: 1 });
    expect(s.topics).toEqual([
      { label: 'Fees', count: 1 },
      { label: 'Condition or service', count: 1 },
      { label: 'Availability', count: 1 },
    ]);
    expect(s.addedByStaff).toBe(3);
    expect(s.cameOnline).toBe(1);
  });

  it('counts a reply as quick when contact or booking came within a day', () => {
    const s = enquiryJourney(
      [
        req('called', { firstContactAt: '2026-12-02T20:00:00Z' }),
        req('slow', { firstContactAt: '2026-12-05T05:00:00Z' }),
        req('booked', { status: 'confirmed' }),
      ],
      [appt('booked')],
      [],
      DEC,
      ctx
    );
    expect(s.repliedWithinDay).toBe(2);
  });
});

describe('open enquiries', () => {
  it('counts every open one, whatever month it arrived', () => {
    expect(
      openEnquiries(
        [
          req('1', { createdAt: '2026-05-01T00:00:00Z', followUpOn: '2026-12-01', lastContactResult: 'no_reply' }),
          req('2'),
          req('3', { status: 'confirmed' }),
        ],
        '2026-12-28'
      )
    ).toEqual({ open: 2, callsOverdue: 1, notContacted: 1 });
  });
});
