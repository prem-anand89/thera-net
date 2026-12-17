import { useCallback, useEffect, useState } from 'react';
import type { Clinic } from '@/domain/types';
import { clinicToday, clinicCountryCode } from '@/domain/clinicRegion';
import { leaveRangeLabel, leaveTypeShortLabel, type LeaveRequest } from '@/domain/leave';
import { leaveService } from '@/services/leaveService';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { useLeaveLookup } from '@/features/leave/useLeaveLookup';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import type { PeopleRow } from './peopleRows';
import { todayLine, type TodayLine } from './todayLine';

/** Days ahead that count as "upcoming" on a card. */
const UPCOMING_DAYS = 30;

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * What each People card says about today and the weeks ahead. Leave is read only when HR is on (`canManageHr`); without
 * it the card falls back to the account status, so nothing is shown that the viewer cannot see.
 */
export function usePeopleToday(clinic: Clinic, canManageHr: boolean) {
  const leavePeople = useLeavePeople(clinic, canManageHr);
  const leaveLookup = useLeaveLookup(clinic.id);
  const [leave, setLeave] = useState<LeaveRequest[]>([]);
  const today = clinicToday(clinic);
  const india = clinicCountryCode(clinic) === '+91';

  const load = useCallback(async () => {
    if (!canManageHr) return;
    try {
      setLeave(await leaveService.list(clinic.id));
    } catch {
      setLeave([]);
    }
  }, [canManageHr, clinic.id]);
  useEffect(() => {
    void load();
    window.addEventListener(LEAVE_CHANGED_EVENT, load);
    return () => window.removeEventListener(LEAVE_CHANGED_EVENT, load);
  }, [load]);

  const mine = (row: PeopleRow) => (r: LeaveRequest) => (row.kind === 'therapist' ? r.therapistId === row.id : row.kind === 'staff' ? r.staffId === row.id : false);

  const todayFor = (row: PeopleRow): TodayLine => {
    const lp = row.kind === 'login' ? undefined : leavePeople?.find((p) => (row.kind === 'therapist' ? p.therapistId === row.id : p.staffId === row.id));
    return todayLine({
      row,
      workingOn: lp ? lp.workingOn(today) : null,
      closed: lp ? lp.closedOn(today) : false,
      leave: row.kind === 'therapist' ? leaveLookup(row.id, today) : [],
    });
  };

  const upcomingFor = (row: PeopleRow): string | null => {
    const limit = addDays(today, UPCOMING_DAYS);
    const next = leave
      .filter(mine(row))
      .filter((r) => r.status === 'approved' && r.endDate >= today && r.startDate <= limit)
      .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
    return next ? `Away ${leaveRangeLabel(next.startDate, next.endDate)} · ${leaveTypeShortLabel(next.leaveType, india)}` : null;
  };

  const waitingFor = (row: PeopleRow): number => leave.filter(mine(row)).filter((r) => r.status === 'pending').length;

  return { todayFor, upcomingFor, waitingFor };
}
