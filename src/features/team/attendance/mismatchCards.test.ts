import { describe, expect, it } from 'vitest';
import type { AttendanceMismatch } from '@/services/attendanceService';
import { mismatchDayLabel, mismatchSentence, sortMismatches } from './mismatchCards';

const base = { therapistId: 't1', name: 'Sama', day: '2026-12-20' };
const none = { visits: null, appointments: null, firstAt: null, sessionId: null, startedAt: null, endedAt: null, hours: null };
const mk = (o: Partial<AttendanceMismatch> & Pick<AttendanceMismatch, 'kind'>, d: Partial<AttendanceMismatch['detail']> = {}): AttendanceMismatch => ({ ...base, ...o, detail: { ...none, ...d } });

describe('mismatchCards', () => {
  it('says visits with plural forms', () => {
    expect(mismatchSentence(mk({ kind: 'visit_no_clock' }, { visits: 1 }), 'Asia/Kolkata')).toBe('1 visit logged, no clock-in.');
    expect(mismatchSentence(mk({ kind: 'visit_no_clock' }, { visits: 3 }), 'Asia/Kolkata')).toBe('3 visits logged, no clock-in.');
  });
  it('says appointments with the first time in the clinic zone', () => {
    const one = mismatchSentence(mk({ kind: 'appt_outside_clock' }, { appointments: 1, firstAt: '2026-12-20T04:45:00Z' }), 'Asia/Kolkata');
    expect(one).toBe('1 appointment attended outside clocked-in time (first at 10:15 AM).');
    expect(mismatchSentence(mk({ kind: 'appt_outside_clock' }, { appointments: 2, firstAt: '2026-12-20T04:45:00Z' }), 'America/New_York')).toBe(
      '2 appointments attended outside clocked-in time (first at 11:45 PM).'
    );
  });
  it('says hours and the in-out times for a clocked day with no visits', () => {
    const m = mk({ kind: 'clocked_no_visit' }, { hours: 7.5, startedAt: '2026-12-20T03:30:00Z', endedAt: '2026-12-20T11:00:00Z' });
    expect(mismatchSentence(m, 'Asia/Kolkata')).toBe('Clocked in 7h 30m (9:00 AM-4:30 PM), no visits logged.');
    expect(mismatchSentence(mk({ kind: 'clocked_no_visit' }, { hours: 8 }), 'Asia/Kolkata')).toBe('Clocked in 8h, no visits logged.');
  });
  it('labels a clinic day without shifting it', () => {
    expect(mismatchDayLabel('2026-12-20')).toBe('Sun 20 Dec');
  });
  it('sorts newest day first, then by name', () => {
    const out = sortMismatches([mk({ kind: 'visit_no_clock', day: '2026-12-18' }), mk({ kind: 'visit_no_clock', day: '2026-12-20', name: 'Zed' }), mk({ kind: 'visit_no_clock', day: '2026-12-20', name: 'Anu' })]);
    expect(out.map((m) => `${m.day} ${m.name}`)).toEqual(['2026-12-20 Anu', '2026-12-20 Zed', '2026-12-18 Sama']);
  });
});
