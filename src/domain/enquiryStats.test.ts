import { describe, it, expect } from 'vitest';
import { enquiryStats, formatWait } from './enquiryStats';
import type { Appointment, AppointmentRequest } from './types';

const NOW = new Date('2026-12-19T10:00:00Z').getTime();
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

function req(id: string, hoursAgo: number, over: Partial<AppointmentRequest> = {}): AppointmentRequest {
  return { id, createdAt: ago(hoursAgo), status: 'pending', source: 'online', ...over } as AppointmentRequest;
}
function appt(requestId: string, hoursAgo: number, status: Appointment['status']): Appointment {
  return { id: `a-${requestId}`, requestId, createdAt: ago(hoursAgo), status } as Appointment;
}

describe('enquiryStats by kind', () => {
  it('counts appointment requests and general enquiries on their own', () => {
    const requests = [
      req('a', 10, { status: 'confirmed' }),
      req('b', 10),
      req('c', 10, { kind: 'general', status: 'declined' }),
      req('d', 10, { kind: 'general' }),
    ];
    const s = enquiryStats(requests, [appt('a', 8, 'arrived')], 90, NOW);
    expect(s.byKind.appointment).toEqual({ received: 2, booked: 1, attended: 1, closed: 0, open: 1 });
    expect(s.byKind.general).toEqual({ received: 2, booked: 0, attended: 0, closed: 1, open: 1 });
    expect(s.received).toBe(4);
  });
});

describe('enquiryStats follow-up numbers', () => {
  it('counts overdue follow-ups on open rows and the median first-contact time', () => {
    const requests = [
      req('a', 10, { followUpOn: '2026-12-18', firstContactAt: ago(9) }),
      req('b', 10, { followUpOn: '2026-12-19', firstContactAt: ago(5) }),
      req('c', 10, { status: 'declined', followUpOn: '2026-12-01' }),
      req('d', 10),
    ];
    const s = enquiryStats(requests, [], 90, NOW, [], '2026-12-19');
    expect(s.followUpsOverdue).toBe(1);
    expect(s.medianFirstContactMs).toBe(3 * 3_600_000);
    expect(enquiryStats(requests, [], 90, NOW).followUpsOverdue).toBe(0);
  });
});

describe('enquiryStats', () => {
  it('an empty clinic shows zeros and no median', () => {
    const s = enquiryStats([], [], 90, NOW);
    expect(s.received).toBe(0);
    expect(s.open).toBe(0);
    expect(s.medianToBookedMs).toBeNull();
    expect(formatWait(s.medianToBookedMs)).toBe('–');
  });

  it('counts each outcome, attended via the linked appointment, and open by age', () => {
    const requests = [
      req('r1', 2),
      req('r2', 30),
      req('r3', 24 * 4),
      req('r4', 24 * 9),
      req('r5', 100, { status: 'confirmed', source: 'staff' }),
      req('r6', 50, { status: 'confirmed' }),
      req('r7', 40, { status: 'declined' }),
      req('r8', 24 * 100),
    ];
    const appointments = [appt('r5', 98, 'arrived'), appt('r6', 40, 'confirmed')];
    const s = enquiryStats(requests, appointments, 90, NOW);
    expect(s.received).toBe(7);
    expect(s.open).toBe(4);
    expect(s.openOver24h).toBe(3);
    expect(s.openByAge).toEqual({ today: 1, oneToTwoDays: 1, threeToSevenDays: 1, overSevenDays: 1 });
    expect(s.booked).toBe(2);
    expect(s.attended).toBe(1);
    expect(s.closed).toBe(1);
    expect(s.bookedBySource).toEqual({ online: 1, staff: 1, notRecorded: 0 });
    // waits: r5 2 h, r6 10 h, median 6 h
    expect(s.medianToBookedMs).toBe(6 * 3_600_000);
    expect(formatWait(s.medianToBookedMs)).toBe('6 h');
  });

  it('30 days leaves out older requests', () => {
    const s = enquiryStats([req('a', 24 * 40), req('b', 24 * 5)], [], 30, NOW);
    expect(s.received).toBe(1);
  });
});

describe('formatWait', () => {
  it('reads minutes, hours and days', () => {
    expect(formatWait(10 * 60_000)).toBe('10 min');
    expect(formatWait(30 * 3_600_000)).toBe('30 h');
    expect(formatWait(5 * 24 * 3_600_000)).toBe('5 days');
  });
});

describe('enquiryStats: closed by reason and booked by Referral source', () => {
  const sources = [
    { id: 's1', name: 'Google' },
    { id: 's2', name: 'Doctor referral' },
  ];

  it('counts closed rows by reason in list order, with Closed automatically and Not recorded last, leaving zero rows out', () => {
    const requests = [
      req('a', 5, { status: 'declined', closedReason: 'cost' }),
      req('b', 6, { status: 'declined', closedReason: 'cost' }),
      req('c', 7, { status: 'declined', closedReason: 'chose_another_provider' }),
      req('d', 8, { status: 'declined', closedReason: 'lapsed' }),
      req('e', 9, { status: 'declined' }),
      req('f', 10),
    ];
    const s = enquiryStats(requests, [], 90, NOW);
    expect(s.closedByReason).toEqual([
      { label: 'Chose another provider', count: 1 },
      { label: 'Cost', count: 2 },
      { label: 'Closed automatically', count: 1 },
      { label: 'Not recorded', count: 1 },
    ]);
    expect(s.closed).toBe(5);
  });

  it('counts booked rows by Referral source name, most first, Not recorded last, and keeps the Online / Staff origin', () => {
    const requests = [
      req('a', 5, { status: 'confirmed', referringSourceId: 's2' }),
      req('b', 6, { status: 'confirmed', referringSourceId: 's1', source: 'staff' }),
      req('c', 7, { status: 'confirmed', referringSourceId: 's1' }),
      req('d', 8, { status: 'confirmed' }),
      req('e', 9, { status: 'confirmed', referringSourceId: 'gone' }),
      req('f', 10, { status: 'declined', referringSourceId: 's1' }),
    ];
    const s = enquiryStats(requests, [], 90, NOW, sources);
    expect(s.bookedByReferralSource).toEqual([
      { label: 'Google', count: 2 },
      { label: 'Doctor referral', count: 1 },
      { label: 'Not recorded', count: 2 },
    ]);
    expect(s.bookedBySource).toEqual({ online: 4, staff: 1, notRecorded: 0 });
  });
});
