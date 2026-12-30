import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { absenceItems, coverFor, shortDays, staleLeave, type Absence, type CalendarItem, type DayCover, type StaleLeave, itemsFromRequests } from '@/domain/leaveCalendar';
import type { LeaveBalance, LeaveRequest } from '@/domain/leave';
import { zonedInstant } from '@/domain/shiftTimes';
import type { Clinic } from '@/domain/types';
import { toFriendlyMessage } from '@/lib/errors';
import { attendanceService, type AttendanceSession, type TrackingEntry } from '@/services/attendanceService';
import { leaveService } from '@/services/leaveService';
import { absencesFor, leavePersonKeyOf } from '@/features/team/attendance/absences';
import { useLeavePeople, type LeavePerson } from '../useLeavePeople';
import { LEAVE_CHANGED_EVENT } from '../useTeamLeaveNav';

export interface LeaveCalendarData {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  people: LeavePerson[];
  rows: LeaveRequest[];
  items: CalendarItem[];
  cover: DayCover[];
  short: string[];
  absences: Absence[];
  balances: LeaveBalance[];
  /** Leave whose stored days no longer match the person's current hours (recount offered). */
  stale: StaleLeave[];
  reload: () => Promise<void>;
}

/**
 * Loads and joins what the leave calendar draws for the visible days: leave (approved and waiting), who is in, and absences.
 * Absences are the attendance Month register's "A" (one rule, never re-derived here). A failed attendance read leaves the
 * absences out quietly; a failed leave read is an error.
 */
export function useLeaveCalendarData(clinic: Clinic, days: readonly string[]): LeaveCalendarData {
  const people = useLeavePeople(clinic, true, { pastHours: true });
  const [rows, setRows] = useState<LeaveRequest[]>([]);
  const [sessions, setSessions] = useState<AttendanceSession[] | null>(null);
  const [tracking, setTracking] = useState<TrackingEntry[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const first = days[0];
  const last = days[days.length - 1];
  const zone = clinicTimezone(clinic);

  const load = useCallback(async () => {
    if (!first || !last) return;
    const mine = ++seq.current;
    try {
      const leave = await leaveService.listRange(clinic.id, first, last);
      if (mine !== seq.current) return;
      setRows(leave);
      setError(null);
      setStatus('ready');
    } catch (e) {
      if (mine !== seq.current) return;
      setError(toFriendlyMessage(e));
      setStatus('error');
      return;
    }
    leaveService.balances(clinic.id).then((b) => mine === seq.current && setBalances(b)).catch(() => setBalances([]));
    if (!clinic.hrEnabled) {
      setSessions(null);
      return;
    }
    try {
      const [s, t] = await Promise.all([
        attendanceService.day(clinic.id, zonedInstant(first, 0, zone).toISOString(), zonedInstant(last, 24 * 60, zone).toISOString()),
        attendanceService.tracking(clinic.id),
      ]);
      if (mine !== seq.current) return;
      setSessions(s);
      setTracking(t);
    } catch {
      if (mine === seq.current) setSessions(null);
    }
  }, [clinic.id, clinic.hrEnabled, first, last, zone]);

  useEffect(() => {
    setStatus('loading');
    void load();
  }, [load]);
  useEffect(() => {
    const on = () => void load();
    window.addEventListener(LEAVE_CHANGED_EVENT, on);
    return () => window.removeEventListener(LEAVE_CHANGED_EVENT, on);
  }, [load]);

  const roster = useMemo(() => people ?? [], [people]);

  const absences = useMemo<Absence[]>(
    () => (sessions ? absencesFor({ clinic, days, people: roster, sessions, tracking, leave: rows }) : []),
    [sessions, tracking, roster, rows, days, clinic]
  );

  const items = useMemo(() => [...itemsFromRequests(rows, leavePersonKeyOf), ...absenceItems(absences)], [rows, absences]);
  const cover = useMemo(
    () =>
      coverFor(
        days,
        roster.filter((p) => p.kind === 'therapist').map((p) => ({ key: p.key, worksOn: (d: string) => p.workingOn(d).length > 0 && !p.closedOn(d) })),
        items
      ),
    [days, roster, items]
  );
  const short = useMemo(() => shortDays(cover, clinic.minTherapistsIn ?? null), [cover, clinic.minTherapistsIn]);

  const today = clinicToday(clinic);
  const stale = useMemo(() => staleLeave(rows, roster, today), [rows, roster, today]);
  return { status, error, people: roster, rows, items, cover, short, absences, balances, stale, reload: load };
}
