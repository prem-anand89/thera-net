import { describe, expect, it } from 'vitest';
import type { AttendanceSession } from '@/services/attendanceService';
import type { CellCode, Register, RegisterCell, RegisterRow } from './monthRegister';
import { daysToCheck, monthList, startGap } from './registerView';

const s = (sessionId: string, needsCheck = false) => ({ sessionId, needsCheck }) as AttendanceSession;
const cell = (d: number, code: CellCode, sessions: AttendanceSession[] = []): RegisterCell => ({ date: `2026-12-0${d}`, code, extra: false, check: sessions.some((x) => x.needsCheck), hours: 0, sessions });
const row = (cells: RegisterCell[]): RegisterRow => ({ key: 't:a', name: 'Sama', kind: 'therapist', personId: 'a', cells, totals: { presentDays: 0, absentDays: 0, leaveDays: 0, hours: 0 } });

describe('daysToCheck', () => {
  it('counts a night shift once, on the day it began', () => {
    const night = s('n', true);
    const out = daysToCheck({ rows: [row([cell(1, 'P', [night]), cell(2, 'WO', [night]), cell(3, 'P', [s('b', true)])])] } as unknown as Register);
    expect(out.map((x) => x.cell.date)).toEqual(['2026-12-01', '2026-12-03']);
  });
});

describe('startGap', () => {
  const today = '2026-12-04';
  it('covers the days before the first clock-in, or up to today for someone who never has', () => {
    expect(startGap(row([cell(1, ''), cell(2, 'WO'), cell(3, 'P', [s('a')]), cell(4, '')]), '2026-12-03', today)).toEqual({ days: 2, never: false });
    expect(startGap(row([cell(1, ''), cell(2, ''), cell(3, ''), cell(4, ''), cell(5, '')]), null, today)).toEqual({ days: 4, never: true });
  });
  it('is null when nothing is blank for that reason, or the start is not known', () => {
    expect(startGap(row([cell(1, 'WO'), cell(2, 'P', [s('a')])]), '2026-12-02', today)).toBeNull();
    expect(startGap(row([cell(1, '')]), undefined, today)).toBeNull();
    expect(startGap(row([cell(1, 'A'), cell(4, '')]), '2026-11-01', today)).toBeNull();
  });
});

describe('monthList', () => {
  it('is latest first, lists each session once, and leaves out days off and blanks', () => {
    const night = s('n');
    const out = monthList(row([cell(1, 'P', [night]), cell(2, 'WO', [night]), cell(3, 'A'), cell(4, 'L'), cell(5, '')]));
    expect(out.map((x) => [x.cell.date.slice(-1), x.sessions.length])).toEqual([['4', 0], ['3', 0], ['1', 1]]);
  });
});
