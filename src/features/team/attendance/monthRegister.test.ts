import { describe, expect, it } from 'vitest';
import type { AttendanceSession } from '@/services/attendanceService';
import { buildRegister, monthDates, type RegisterPerson } from './monthRegister';

const ZONE = 'Asia/Kolkata';
const NOW = new Date('2026-12-19T10:00:00Z'); // 15:30 on the 19th in the clinic
const TODAY = '2026-12-19';

const person = (o: Partial<RegisterPerson> = {}): RegisterPerson => ({
  key: 't:a', name: 'Sama', kind: 'therapist', personId: 'a', tracked: true, firstSessionDay: '2026-01-05',
  // 9:00 to 17:00 on Monday to Saturday
  workingOn: (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() === 0 ? [] : [{ start: 9 * 60, end: 17 * 60 }]),
  closedOn: () => false, ...o,
});
const sess = (startedAt: string, endedAt: string | null, o: Partial<AttendanceSession> = {}): AttendanceSession => ({
  sessionId: `s-${startedAt}`, kind: 'therapist', personId: 'a', name: 'Sama', source: 'login', atDesk: false, startedAt, endedAt, endKind: null,
  needsCheck: false, offDay: false, scheduledStartAt: null, scheduledEndAt: null, clockedByName: null, endedByName: null, edited: false, pendingRequest: null, ...o,
});
const build = (o: Partial<Parameters<typeof buildRegister>[0]> = {}) =>
  buildRegister({ year: 2026, month: 12, zone: ZONE, people: [person()], sessions: [], leaveDaysByPerson: new Map(), today: TODAY, now: NOW, ...o });
const cell = (r: ReturnType<typeof build>, date: string, row = 0) => r.rows[row].cells.find((c) => c.date === date)!;

describe('monthDates', () => {
  it('lists every day of the month', () => {
    expect(monthDates(2026, 12)).toHaveLength(31);
    expect(monthDates(2028, 2)).toHaveLength(29);
    expect(monthDates(2026, 12)[0]).toBe('2026-12-01');
  });
});

describe('buildRegister codes', () => {
  it('P for a full day clocked in', () => {
    const r = build({ sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T11:30:00Z')] }); // 9:00 to 17:00 clinic
    expect(cell(r, '2026-12-15')).toMatchObject({ code: 'P', extra: false, check: false, hours: 8 });
  });
  it('half a shift exactly is P; under half is ½', () => {
    const half = build({ sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T07:30:00Z')] }); // 4h of 8h
    expect(cell(half, '2026-12-15').code).toBe('P');
    const less = build({ sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T07:29:00Z')] });
    expect(cell(less, '2026-12-15').code).toBe('½');
  });
  it('A for a scheduled past workday with nothing recorded', () => {
    expect(cell(build(), '2026-12-15').code).toBe('A');
  });
  it('WO when nothing is scheduled (Sunday)', () => {
    expect(cell(build(), '2026-12-13').code).toBe('WO');
  });
  it('H on a closed date with no session', () => {
    const r = build({ closedDates: new Set(['2026-12-15']), people: [person({ closedOn: (d) => d === '2026-12-15' })] });
    expect(cell(r, '2026-12-15').code).toBe('H');
    expect(r.days.find((d) => d.date === '2026-12-15')!.closed).toBe(true);
  });
  it('L for approved leave; leave beats A', () => {
    const r = build({ leaveDaysByPerson: new Map([['t:a', new Map([['2026-12-15', 'full' as const]])]]) });
    expect(cell(r, '2026-12-15').code).toBe('L');
    expect(r.rows[0].totals).toMatchObject({ leaveDays: 1 });
  });
  it('a session on a full leave day shows P', () => {
    const r = build({
      leaveDaysByPerson: new Map([['t:a', new Map([['2026-12-15', 'full' as const]])]]),
      sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T11:30:00Z')],
    });
    expect(cell(r, '2026-12-15').code).toBe('P');
  });
  it('half-day leave with a session shows ½L, without one shows L', () => {
    const leave = new Map([['t:a', new Map([['2026-12-15', 'am' as const], ['2026-12-16', 'pm' as const]])]]);
    const r = build({ leaveDaysByPerson: leave, sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T07:30:00Z')] });
    expect(cell(r, '2026-12-15').code).toBe('½L');
    expect(cell(r, '2026-12-16').code).toBe('L');
    // 15th: half leave + half present. 16th: half leave, and the other half was a working half not worked.
    expect(r.rows[0].totals.leaveDays).toBe(1);
  });
  it('half-day leave with no session counts half leave and half absent', () => {
    const leave = new Map([['t:a', new Map([['2026-12-16', 'am' as const]])]]);
    const r = build({ leaveDaysByPerson: leave, people: [person({ workingOn: (d) => (d === '2026-12-16' ? [{ start: 540, end: 1020 }] : []) })] });
    expect(cell(r, '2026-12-16').code).toBe('L');
    expect(r.rows[0].totals).toMatchObject({ leaveDays: 0.5, absentDays: 0.5 });
  });
  it('half-day leave before the first clock-in counts half leave and no absence', () => {
    const leave = new Map([['t:a', new Map([['2026-12-16', 'am' as const]])]]);
    const r = build({ leaveDaysByPerson: leave, people: [person({ firstSessionDay: '2026-12-17', workingOn: (d) => (d === '2026-12-16' ? [{ start: 540, end: 1020 }] : []) })] });
    expect(r.rows[0].totals).toMatchObject({ leaveDays: 0.5, absentDays: 0 });
  });
  it('future days are blank', () => {
    const r = build();
    expect(cell(r, '2026-12-20').code).toBe('');
    expect(cell(r, '2026-12-31')).toMatchObject({ code: '', hours: 0, sessions: [] });
  });
  it('today is blank until the shift has ended, then A', () => {
    expect(cell(build(), TODAY).code).toBe(''); // 15:30, shift ends 17:00
    expect(cell(build({ now: new Date('2026-12-19T12:00:00Z') }), TODAY).code).toBe('A'); // 17:30
  });
});

describe('buildRegister before the first clock-in', () => {
  it('a tracked person is never absent before their first clock-in', () => {
    const r = build({ people: [person({ firstSessionDay: '2026-12-14' })] });
    expect(cell(r, '2026-12-10').code).toBe('');
    expect(cell(r, '2026-12-15').code).toBe('A');
    // 14th to 18th are Monday to Friday, all missed (the 19th's shift has not ended at NOW).
    expect(r.rows[0].totals.absentDays).toBe(5);
  });
  it('a tracked person who never clocked in has no absences', () => {
    const r = build({ people: [person({ firstSessionDay: null })] });
    expect(r.rows[0].cells.some((c) => c.code === 'A')).toBe(false);
    expect(r.rows[0].totals.absentDays).toBe(0);
  });
  it('leave and weekly offs still show before the first clock-in', () => {
    const r = build({ people: [person({ firstSessionDay: null })], leaveDaysByPerson: new Map([['t:a', new Map([['2026-12-10', 'full' as const]])]]) });
    expect(cell(r, '2026-12-10').code).toBe('L');
    expect(cell(r, '2026-12-13').code).toBe('WO');
  });
});

describe('buildRegister in-progress and night shifts', () => {
  it('shows P, not ½, for today while the shift is still running', () => {
    const r = build({ sessions: [sess('2026-12-19T03:30:00Z', null)] }); // in at 9:00, now 15:30, shift ends 17:00
    expect(cell(r, TODAY).code).toBe('P');
    const done = build({ now: new Date('2026-12-19T12:00:00Z'), sessions: [sess('2026-12-19T03:30:00Z', '2026-12-19T05:00:00Z')] });
    expect(cell(done, TODAY).code).toBe('½');
  });
  it('the morning after a night shift into an off Tuesday is WO, not P (the hours still count)', () => {
    // Mon 14th 22:00 to Tue 15th 06:00; make Tuesday the 15th an off day
    const off15 = person({ workingOn: (d) => (d === '2026-12-15' || d === '2026-12-13' ? [] : [{ start: 540, end: 1020 }]) });
    const r = build({ people: [off15], sessions: [sess('2026-12-14T16:30:00Z', '2026-12-15T00:30:00Z')] });
    expect(cell(r, '2026-12-15')).toMatchObject({ code: 'WO', extra: false, hours: 6 });
    expect(cell(r, '2026-12-14')).toMatchObject({ code: 'P', extra: false });
    expect(r.rows[0].totals.presentDays).toBe(1); // one shift is one present day, not two
  });
  it('a night shift into a scheduled Tuesday still shows A when the Tuesday shift was missed', () => {
    const r = build({ sessions: [sess('2026-12-14T16:30:00Z', '2026-12-15T00:30:00Z')] });
    expect(cell(r, '2026-12-15')).toMatchObject({ code: 'A', extra: false, hours: 6 });
    expect(cell(r, '2026-12-14').code).toBe('P'); // 8h in total against an 8h shift
    expect(r.rows[0].totals).toMatchObject({ presentDays: 1, absentDays: expect.any(Number), hours: 8 });
  });
  it('a half day counts 0.5 present, and half-day leave with a session counts 0.5 present and 0.5 leave', () => {
    const half = person({ workingOn: () => [{ start: 540, end: 780 }] });
    const r = build({
      people: [half],
      leaveDaysByPerson: new Map([['t:a', new Map([['2026-12-15', 'pm' as const]])]]),
      sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T05:30:00Z'), sess('2026-12-16T03:30:00Z', '2026-12-16T04:30:00Z')],
    });
    expect(cell(r, '2026-12-15').code).toBe('½L');
    expect(cell(r, '2026-12-16').code).toBe('½'); // 1h against a 4h shift
    expect(r.rows[0].totals).toMatchObject({ presentDays: 1, leaveDays: 0.5 });
  });
  it('half-day leave with a session on a half shift is ½L', () => {
    const half = person({ workingOn: () => [{ start: 540, end: 780 }] });
    const r = build({ people: [half], leaveDaysByPerson: new Map([['t:a', new Map([['2026-12-15', 'pm' as const]])]]), sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T05:30:00Z')] });
    expect(cell(r, '2026-12-15').code).toBe('½L');
  });
});

describe('buildRegister sessions', () => {
  it('a night shift counts on both days it touches, hours split at clinic midnight', () => {
    // 22:00 on the 14th to 06:00 on the 15th, clinic time
    const r = build({ sessions: [sess('2026-12-14T16:30:00Z', '2026-12-15T00:30:00Z')] });
    expect(cell(r, '2026-12-14')).toMatchObject({ hours: 2 });
    expect(cell(r, '2026-12-15')).toMatchObject({ hours: 6 });
    expect(cell(r, '2026-12-14').sessions).toHaveLength(1);
    expect(cell(r, '2026-12-15').sessions).toHaveLength(1);
    expect(r.rows[0].totals.hours).toBe(8);
  });
  it('reads days in the clinic zone, not UTC', () => {
    // 00:30 on the 16th in the clinic is still the 15th in UTC
    const r = build({ sessions: [sess('2026-12-15T19:00:00Z', '2026-12-15T20:00:00Z')] });
    expect(cell(r, '2026-12-16')).toMatchObject({ hours: 1 });
    expect(cell(r, '2026-12-15').sessions).toHaveLength(0);
    // and a UTC clinic reads it as the 15th
    const utc = build({ zone: 'UTC', sessions: [sess('2026-12-15T19:00:00Z', '2026-12-15T20:00:00Z')] });
    expect(cell(utc, '2026-12-15').hours).toBe(1);
  });
  it('an open session counts to now', () => {
    const r = build({ sessions: [sess('2026-12-19T03:30:00Z', null)] }); // 9:00, now 15:30
    expect(cell(r, TODAY)).toMatchObject({ code: 'P', hours: 6.5 });
  });
  it('works on a day off is marked extra', () => {
    const r = build({ sessions: [sess('2026-12-13T04:30:00Z', '2026-12-13T08:30:00Z')] }); // Sunday
    expect(cell(r, '2026-12-13')).toMatchObject({ code: 'P', extra: true });
  });
  it('a session recorded as a day off is extra', () => {
    const r = build({ sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T11:30:00Z', { offDay: true })] });
    expect(cell(r, '2026-12-15').extra).toBe(true);
  });
  it('needs_check sets the check flag', () => {
    const r = build({ sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T11:30:00Z', { needsCheck: true })] });
    expect(cell(r, '2026-12-15').check).toBe(true);
  });
  it('lists tracked people only, and matches sessions by kind and id', () => {
    const r = build({
      people: [person(), person({ key: 's:b', name: 'Bea', kind: 'staff', personId: 'b', tracked: false }), person({ key: 's:a', name: 'Al', kind: 'staff', personId: 'a' })],
      sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T11:30:00Z')],
    });
    expect(r.rows.map((x) => x.name)).toEqual(['Al', 'Sama']);
    expect(cell(r, '2026-12-15', 0).code).toBe('A');
    expect(cell(r, '2026-12-15', 1).code).toBe('P');
  });
  it('totals present, absent and hours', () => {
    const r = build({ sessions: [sess('2026-12-15T03:30:00Z', '2026-12-15T11:30:00Z'), sess('2026-12-16T03:30:00Z', '2026-12-16T05:30:00Z')] });
    expect(r.rows[0].totals.presentDays).toBe(1.5); // one full day plus a half day
    expect(r.rows[0].totals.hours).toBe(10);
    expect(cell(r, '2026-12-16').code).toBe('½');
    expect(r.rows[0].totals.absentDays).toBeGreaterThan(0);
  });
});
