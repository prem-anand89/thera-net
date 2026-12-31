import { describe, expect, it } from 'vitest';
import { noteAwaitingVisit, noteTreatments } from './noteForVisit';
import { treatmentIdsForLabels } from './treatmentOptions';
import type { ConsultationNote } from './types';

const note = (id: string, over: Partial<ConsultationNote> = {}) =>
  ({ id, visitId: null, appointmentId: null, updatedAt: '2026-12-31T06:00:00Z', assessmentPayload: { kind: 'session', intervention: { treatments: ['Taping'] } }, ...over }) as ConsultationNote;
const at = { day: '2026-12-31', zone: 'Asia/Kolkata' };

describe('noteAwaitingVisit', () => {
  it('finds the session note of today that has no visit yet', () => {
    expect(noteAwaitingVisit([note('a')], at)?.id).toBe('a');
    expect(noteAwaitingVisit([note('a', { visitId: 'v' })], at)).toBeNull();
    expect(noteAwaitingVisit([note('a', { updatedAt: '2026-12-30T06:00:00Z' })], at)).toBeNull();
    expect(noteAwaitingVisit([note('a', { assessmentPayload: { version: '1.4' } })], at)).toBeNull();
  });
  it('goes by the clinic day, not the UTC one', () => {
    expect(noteAwaitingVisit([note('a', { updatedAt: '2026-12-30T20:00:00Z' })], at)?.id).toBe('a');
  });
  it('takes the note of this appointment first, and never that of another one', () => {
    const notes = [note('mine', { appointmentId: 'ap1' }), note('loose', { updatedAt: '2026-12-31T08:00:00Z' }), note('other', { appointmentId: 'ap2', updatedAt: '2026-12-31T09:00:00Z' })];
    expect(noteAwaitingVisit(notes, { ...at, appointmentId: 'ap1' })?.id).toBe('mine');
    expect(noteAwaitingVisit(notes, at)?.id).toBe('loose');
  });
});

describe('note treatments as clinic treatments', () => {
  it('matches by name whatever the case, once each, and leaves out what the clinic does not offer', () => {
    const catalog = [{ id: 't1', name: 'taping', active: true }, { id: 't2', name: 'Cupping', active: false }];
    expect(treatmentIdsForLabels(['Taping', 'TAPING', 'Cupping', 'Laser'], catalog)).toEqual(['t1']);
    expect(noteTreatments(note('a'))).toEqual(['Taping']);
    expect(noteTreatments(null)).toEqual([]);
  });
});
