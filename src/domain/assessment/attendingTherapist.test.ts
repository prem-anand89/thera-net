import { describe, expect, it } from 'vitest';
import { attendingSourceLabel, defaultAttendingTherapist } from './attendingTherapist';

const base = { isAdmin: true, myTherapistId: null, linkedVisitTherapistId: null, lastVisitTherapistId: null, activeTherapistIds: ['a', 'b', 'c'] };

describe('defaultAttendingTherapist', () => {
  it('a non-admin is always themselves, never a colleague from the visit', () => {
    expect(defaultAttendingTherapist({ ...base, isAdmin: false, myTherapistId: 'a', linkedVisitTherapistId: 'b' })).toEqual({ therapistId: 'a', source: 'self' });
    expect(defaultAttendingTherapist({ ...base, isAdmin: false })).toBeNull();
  });

  it("an admin takes the linked visit's therapist first", () => {
    expect(defaultAttendingTherapist({ ...base, myTherapistId: 'a', linkedVisitTherapistId: 'b', lastVisitTherapistId: 'c' })).toEqual({ therapistId: 'b', source: 'linked-visit' });
  });

  it('then their own therapist profile, then the most recent visit', () => {
    expect(defaultAttendingTherapist({ ...base, myTherapistId: 'a', lastVisitTherapistId: 'c' })).toEqual({ therapistId: 'a', source: 'own-profile' });
    expect(defaultAttendingTherapist({ ...base, lastVisitTherapistId: 'c' })).toEqual({ therapistId: 'c', source: 'last-visit' });
  });

  it("takes the appointment's therapist after the linked visit and before their own profile", () => {
    expect(defaultAttendingTherapist({ ...base, myTherapistId: 'a', appointmentTherapistId: 'b', lastVisitTherapistId: 'c' })).toEqual({ therapistId: 'b', source: 'appointment' });
    expect(defaultAttendingTherapist({ ...base, myTherapistId: 'a', linkedVisitTherapistId: 'c', appointmentTherapistId: 'b' })).toEqual({ therapistId: 'c', source: 'linked-visit' });
    expect(defaultAttendingTherapist({ ...base, myTherapistId: 'a', appointmentTherapistId: 'gone' })).toEqual({ therapistId: 'a', source: 'own-profile' });
    expect(defaultAttendingTherapist({ ...base, isAdmin: false, myTherapistId: 'a', appointmentTherapistId: 'b' })).toEqual({ therapistId: 'a', source: 'self' });
    expect(attendingSourceLabel('appointment')).toBe('From the appointment');
  });

  it('is null (the editor asks) when nothing applies, never the first therapist in the list', () => {
    expect(defaultAttendingTherapist(base)).toBeNull();
  });

  it('skips a therapist who is no longer active', () => {
    expect(defaultAttendingTherapist({ ...base, linkedVisitTherapistId: 'gone', lastVisitTherapistId: 'c' })).toEqual({ therapistId: 'c', source: 'last-visit' });
    expect(defaultAttendingTherapist({ ...base, lastVisitTherapistId: 'gone' })).toBeNull();
  });
});

describe('attendingSourceLabel', () => {
  it('names where the default came from', () => {
    expect(attendingSourceLabel('last-visit')).toMatch(/most recent visit/);
    expect(attendingSourceLabel(null)).toBe('');
  });
});
