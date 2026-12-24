import { describe, expect, it } from 'vitest';
import { noteDueVisitIds, noteRemindersOf, reminderModeOf, type ReminderVisit } from './noteReminders';
import type { ConsultationNote } from './types';

const visit = (id: string, visitDate: string, over: Partial<ReminderVisit> = {}): ReminderVisit =>
  ({ id, patientId: 'p1', visitDate, condition: 'Knee pain', clinicalStatus: 'pending', deleted: false, ...over }) as ReminderVisit;
const sessionNote = (id: string, visitId: string): ConsultationNote =>
  ({ id, patientId: 'p1', visitId, noteMode: 'session', status: 'completed', updatedAt: '2026-12-01T10:00:00Z', assessmentPayload: { version: '1.0', kind: 'session', subjective: { oneLiner: '' } } }) as unknown as ConsultationNote;
const assessment = (id: string, visitId: string): ConsultationNote =>
  ({ id, patientId: 'p1', visitId, noteMode: 'assessment', status: 'completed', updatedAt: '2026-12-01T10:00:00Z', assessmentPayload: { version: '1.4' } }) as unknown as ConsultationNote;
const key = (visits: ReminderVisit[], over: Partial<Parameters<typeof noteDueVisitIds>[0]> = {}) => [
  ...noteDueVisitIds({ mode: 'key', visits, notes: [], today: '2026-12-24', ...over }),
];

describe('note reminders', () => {
  it('reads as key visits only until the clinic chooses', () => {
    expect(noteRemindersOf({})).toBe('key');
    expect(noteRemindersOf({ noteReminders: 'every' })).toBe('every');
  });

  it('every: each pending visit, never a documented or deleted one', () => {
    const visits = [visit('a', '2026-12-01'), visit('b', '2026-12-02', { clinicalStatus: 'documented' }), visit('c', '2026-12-03', { deleted: true }), visit('d', '2026-12-04')];
    expect([...noteDueVisitIds({ mode: 'every', visits, notes: [], today: '2026-12-24' })]).toEqual(['a', 'd']);
  });

  it('key: the first visit, not the routine ones after it', () => {
    expect(key([visit('b', '2026-12-03'), visit('a', '2026-12-01'), visit('c', '2026-12-05')])).toEqual(['a']);
  });

  it('key: a documented first visit leaves the next one alone', () => {
    expect(key([visit('a', '2026-12-01', { clinicalStatus: 'documented' }), visit('b', '2026-12-03')])).toEqual([]);
  });

  it('key: the first visit after more than 90 days away', () => {
    const first = visit('a', '2026-06-01', { clinicalStatus: 'documented' });
    expect(key([first, visit('b', '2026-08-30')])).toEqual([]);
    expect(key([first, visit('b', '2026-08-31'), visit('c', '2026-09-02')])).toEqual(['b']);
  });

  it('key: a visit logged with another condition; blank or re-cased is not a change', () => {
    const first = visit('a', '2026-12-01', { clinicalStatus: 'documented' });
    expect(key([first, visit('b', '2026-12-03', { condition: ' knee PAIN ' }), visit('c', '2026-12-05', { condition: null }), visit('d', '2026-12-07')])).toEqual([]);
    expect(key([first, visit('b', '2026-12-03', { condition: 'Low back pain' }), visit('c', '2026-12-05', { condition: 'Low back pain' })])).toEqual(['b']);
  });

  it('key: only the latest visit while a progress review is due', () => {
    const visits = ['01', '02', '03', '04', '05', '07', '08', '09'].map((d, i) => visit(`v${i}`, `2026-12-${d}`, i === 0 ? { clinicalStatus: 'documented' } : {}));
    expect(key(visits.slice(0, 4), { notes: [assessment('n', 'v0')] })).toEqual([]);
    expect(key(visits, { notes: [assessment('n', 'v0')] })).toEqual(['v7']);
    // The therapist turned reviews off for this patient.
    expect(key(visits, { notes: [assessment('n', 'v0')], cadenceOf: new Map([['p1', 'off' as const]]) })).toEqual([]);
    // Front desk cannot read notes, so the review rule is left out.
    expect(key(visits, { notes: undefined })).toEqual([]);
  });

  it('key: a patient who stopped coming is not flagged weeks later', () => {
    const visits = [visit('a', '2026-11-01', { clinicalStatus: 'documented' }), visit('b', '2026-11-03')];
    expect(key(visits, { notes: [assessment('n', 'a')], today: '2026-12-24' })).toEqual([]);
  });

  it('key: one note covers two visits on the same day', () => {
    expect(key([visit('a', '2026-12-01', { clinicalStatus: 'documented' }), visit('b', '2026-12-01')], { notes: [sessionNote('n', 'a')] })).toEqual([]);
    expect(key([visit('a', '2026-12-01'), visit('b', '2026-12-01')])).toEqual(['a', 'b']);
  });

  it('off: nothing, though a synced visit of such a clinic still reads as pending', () => {
    expect(reminderModeOf({ clinicalDocsEnabled: false, noteReminders: 'every' })).toBe('off');
    expect(reminderModeOf({ clinicalDocsEnabled: true })).toBe('key');
    expect([...noteDueVisitIds({ mode: 'off', visits: [visit('a', '2026-12-01')], notes: [], today: '2026-12-24' })]).toEqual([]);
  });

  it('a completed assessment with no visit of its own stands for the first visit only', () => {
    const visits = [visit('a', '2026-12-01'), visit('b', '2026-12-03')];
    const notes = [{ ...assessment('n', 'x'), visitId: null }];
    expect(key(visits, { notes })).toEqual([]);
    expect([...noteDueVisitIds({ mode: 'every', visits, notes, today: '2026-12-24' })]).toEqual(['b']);
    expect(key(visits, { notes: [{ ...notes[0], status: 'draft' }] })).toEqual(['a']);
  });

  it('keeps patients apart', () => {
    expect(key([visit('a', '2026-12-01', { clinicalStatus: 'documented' }), visit('x', '2026-12-05', { patientId: 'p2' }), visit('b', '2026-12-06')])).toEqual(['x']);
  });
});
