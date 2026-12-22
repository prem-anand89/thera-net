import { describe, expect, it } from 'vitest';
import { appointmentReason, attendanceByPatient, patientFlags, type PatientFlagContext } from './patientFlags';
import type { Appointment } from './types';

const appt = (over: Partial<Appointment>): Appointment => ({
  id: 'a', clinicId: 'c', patientId: 'p1', patientName: 'Priya', patientPhone: '+91 98200 00001', therapistId: 't1',
  scheduledAt: '2026-10-01T04:30:00Z', durationMinutes: 30, status: 'confirmed', requestId: null, visitId: null,
  rescheduleCount: 0, previousScheduledAt: null, createdAt: '', updatedAt: '', ...over,
});

const ctx = (over: Partial<PatientFlagContext> = {}): PatientFlagContext => ({
  patientIdsWithVisits: new Set(['p1']),
  packages: new Map(),
  balanceDue: new Set(),
  attendance: new Map(),
  conditionByPatient: new Map(),
  requestNotes: new Map(),
  ...over,
});

describe('patientFlags', () => {
  it('flags a patient with no visits, or an unlinked one, as new', () => {
    expect(patientFlags(appt({ patientId: 'p2' }), ctx()).map((f) => f.label)).toEqual(['New patient']);
    expect(patientFlags(appt({ patientId: null }), ctx()).map((f) => f.key)).toEqual(['new']);
    expect(patientFlags(appt({}), ctx())).toEqual([]);
  });

  it('shows the package session this appointment is, balance due and repeated misses', () => {
    const flags = patientFlags(
      appt({}),
      ctx({
        packages: new Map([['p1', { logged: 2, total: 6 }]]),
        balanceDue: new Set(['p1']),
        attendance: new Map([['p1', { attended: 0, noShows: 3, cancelled: 0 }]]),
      })
    );
    expect(flags.map((f) => f.label)).toEqual(['Package 3/6', 'Balance due', '3 no-shows']);
    // Once the visit is logged, it counts as one already logged.
    expect(patientFlags(appt({ visitId: 'v' }), ctx({ packages: new Map([['p1', { logged: 3, total: 6 }]]) }))[0].label).toBe('Package 3/6');
  });

  it('is empty while the context loads', () => {
    expect(patientFlags(appt({ patientId: null }), undefined)).toEqual([]);
  });
});

describe('appointmentReason', () => {
  it('prefers the condition on file, then what the patient wrote', () => {
    const c = ctx({ conditionByPatient: new Map([['p1', 'Low back pain']]), requestNotes: new Map([['r1', 'Knee hurts']]) });
    expect(appointmentReason(appt({ requestId: 'r1' }), c)).toEqual({ text: 'Low back pain', fromPatient: false });
    expect(appointmentReason(appt({ patientId: null, requestId: 'r1' }), c)).toEqual({ text: 'Patient says: Knee hurts', fromPatient: true });
    expect(appointmentReason(appt({ patientId: null }), c)).toBeNull();
  });
});

describe('attendanceByPatient', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const past = (id: string, over: Partial<Appointment>) =>
    appt({ id, scheduledAt: `2026-11-${id.padStart(2, '0')}T10:00:00Z`, ...over });

  it('keys unlinked patients by their phone digits and ignores anything outside the window', () => {
    const counts = attendanceByPatient(
      [
        past('1', { patientId: null, status: 'no_show' }),
        past('2', { patientId: null, patientPhone: '9820000001', status: 'no_show' }),
        past('3', { patientPhone: '+91 98200 00009', status: 'no_show', scheduledAt: '2026-01-01T10:00:00Z' }),
      ],
      now
    );
    expect([...counts.values()].map((v) => v.noShows).sort()).toEqual([0, 2]);
  });

  it("adds bookings made under the patient's number before they were linked", () => {
    const counts = attendanceByPatient(
      [past('1', { patientId: null, status: 'no_show' }), past('2', { status: 'no_show' })],
      now
    );
    expect(counts.get('p1')?.noShows).toBe(2);
  });
});
