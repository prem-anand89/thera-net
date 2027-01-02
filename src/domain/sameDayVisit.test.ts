import { describe, expect, it } from 'vitest';
import { appointmentForVisit, visitForNote, visitsOnDate } from './sameDayVisit';
import type { Appointment, Visit } from './types';

const visit = (id: string, over: Partial<Visit> = {}) => ({ id, visitDate: '2026-12-31', deleted: false, location: 'clinic', therapistId: 't1', ...over }) as Visit;
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

it('visitsOnDate leaves out deleted, other-day and ward visits', () => {
  const rows = [visit('a'), visit('b', { deleted: true }), visit('c', { visitDate: '2026-12-30' }), visit('d', { location: 'ward' }), visit('e', { location: 'home' })];
  expect(ids(visitsOnDate(rows, '2026-12-31'))).toEqual(['a', 'e']);
});

describe('appointmentForVisit', () => {
  // 1 PM in India.
  const at = { zone: 'Asia/Kolkata', now: new Date('2026-12-31T07:30:00Z') };
  const mine = { patientId: 'p1', therapistId: 't1', visitDate: '2026-12-31' };
  const appt = (id: string, over: Partial<Appointment> = {}) =>
    ({ id, patientId: 'p1', therapistId: 't1', status: 'confirmed', visitId: null, scheduledAt: '2026-12-31T06:30:00Z', ...over }) as Appointment;
  const found = (...rows: Appointment[]) => appointmentForVisit(rows, mine, at)?.id ?? null;

  it('finds the only open one of the day, with the same therapist or none chosen', () => {
    expect(found(appt('a'), appt('b', { patientId: 'p2' }), appt('c', { scheduledAt: '2026-12-30T06:30:00Z' }), appt('d', { status: 'cancelled' }))).toBe('a');
    expect(found(appt('a', { therapistId: null, status: 'arrived' }))).toBe('a');
  });
  it('leaves it when there is any doubt', () => {
    expect(found(appt('a'), appt('b', { scheduledAt: '2026-12-31T08:00:00Z' }))).toBeNull();
    expect(found(appt('a', { therapistId: 't2' }))).toBeNull();
    expect(found(appt('a', { visitId: 'v0' }))).toBeNull();
    expect(found(appt('a', { location: 'ward' }))).toBeNull();
  });
  it('an appointment later in the day stays on the schedule, unless the patient has arrived', () => {
    expect(found(appt('a', { scheduledAt: '2026-12-31T08:15:00Z' }))).toBe('a');
    expect(found(appt('a', { scheduledAt: '2026-12-31T12:00:00Z' }))).toBeNull();
    expect(found(appt('a', { scheduledAt: '2026-12-31T12:00:00Z', status: 'arrived' }))).toBe('a');
  });
});

describe('visitForNote', () => {
  const day = '2026-12-31';
  it("takes the therapist's own visit first, and one with an open draft continues it", () => {
    expect(visitForNote([visit('a', { therapistId: 't2' }), visit('b')], [], day, 't1')).toMatchObject({ visit: { id: 'b' }, draftId: null });
    expect(visitForNote([visit('a')], [{ id: 'n1', visitId: 'a', status: 'draft' }], day, 't1')).toMatchObject({ draftId: 'n1' });
  });
  it('is nothing when the visit has its finished note, or there is no visit today', () => {
    expect(visitForNote([visit('a')], [{ id: 'n1', visitId: 'a', status: 'completed' }], day, 't1')).toBeNull();
    expect(visitForNote([visit('a', { visitDate: '2026-12-30' })], [], day, 't1')).toBeNull();
  });
});
