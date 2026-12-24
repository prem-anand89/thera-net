import type { AttendanceSession } from '@/services/attendanceService';
import type { Register, RegisterCell, RegisterRow } from './monthRegister';

/** What the month table says beyond its marks. Pure: works on a built register. */

/** Each auto-closed session once, on the first day it touches (a night shift is on two days but is one thing to check). */
export function daysToCheck(register: Register): { row: RegisterRow; cell: RegisterCell }[] {
  const seen = new Set<string>();
  const out: { row: RegisterRow; cell: RegisterCell }[] = [];
  for (const row of register.rows)
    for (const cell of row.cells) {
      const fresh = cell.sessions.filter((s) => s.needsCheck && !seen.has(s.sessionId));
      if (fresh.length === 0) continue;
      fresh.forEach((s) => seen.add(s.sessionId));
      out.push({ row, cell });
    }
  return out.sort((a, b) => a.cell.date.localeCompare(b.cell.date));
}

/**
 * Why a row begins with blank days: nobody is marked absent before their first clock-in ever. `days` is how many days at
 * the start of the month that covers (never past today). `first` is `undefined` when it is not known (no tracking entry):
 * then nothing is claimed. Null when no working day is blank for that reason.
 */
export function startGap(row: RegisterRow, first: string | null | undefined, today: string): { days: number; never: boolean } | null {
  if (first === undefined) return null;
  const never = first === null && row.cells.every((c) => c.sessions.length === 0);
  const end = row.cells.findIndex((c) => c.date > today || c.sessions.length > 0 || (first !== null && c.date >= first));
  const days = end === -1 ? row.cells.length : end;
  if (!row.cells.slice(0, days).some((c) => c.code === '')) return null;
  return { days, never };
}

/** A person's month as a list, latest first: their clock-ins, absences and leave. Each session is listed once, on the day it began. */
export function monthList(row: RegisterRow): { cell: RegisterCell; sessions: AttendanceSession[] }[] {
  const seen = new Set<string>();
  return row.cells
    .map((cell) => {
      const sessions = cell.sessions.filter((s) => !seen.has(s.sessionId));
      sessions.forEach((s) => seen.add(s.sessionId));
      return { cell, sessions };
    })
    .filter(({ cell, sessions }) => sessions.length > 0 || cell.code === 'A' || cell.code === 'L')
    .reverse();
}
