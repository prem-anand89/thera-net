import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { clinicStaffService, repos } from '@/services';
import { therapistColor, UNASSIGNED_COLOR } from '@/components/schedule/scheduleColors';
import { departmentHours } from '@/domain/departmentHours';
import { closedForPerson, staffWorkingOn, therapistWorkingOn } from '@/domain/leave';
import type { Interval } from '@/domain/schedule';
import type { ClinicStaff } from '@/domain/clinicStaff';
import { NO_HOURS_HISTORY, hoursHistory, type HoursHistory } from '@/domain/hoursHistory';
import type { Clinic } from '@/domain/types';
import { CLINIC_STAFF_CHANGED_EVENT } from '@/services/clinicStaffService';
import { HOURS_START_CHANGED_EVENT, hoursHistoryService } from '@/services/hoursHistoryService';

/** Someone leave can be recorded for, with what is needed to count their leave days. */
export interface LeavePerson {
  /** Therapists only. */
  photoPath?: string | null;
  key: string;
  label: string;
  /** Which roster row: exactly one is set. */
  therapistId?: string;
  staffId?: string;
  kind: 'therapist' | 'staff';
  /** Their schedule colour (slate for support staff). */
  color: string;
  userId: string | null;
  workingOn: (date: string) => Interval[];
  closedOn: (date: string) => boolean;
  /**
   * With `pastHours` asked for: set while the hours of past days are still being read, or when they could not be. Until
   * then `workingOn` answers past days with today's hours, so nothing may be counted as absent. Unset = past days are right.
   */
  pastHours?: 'loading' | 'failed';
}

/** Hours as they were before each change, read again whenever `changedKey` (the live hours) or a start date changes. */
function usePastHours(clinicId: string, on: boolean, changedKey: string): { history: HoursHistory; state?: 'loading' | 'failed' } {
  const [got, setGot] = useState<{ clinicId: string; history: HoursHistory; failed: boolean } | null>(null);
  const seq = useRef(0);
  const load = useCallback(() => {
    if (!on) return;
    const mine = ++seq.current;
    hoursHistoryService.list(clinicId).then(
      (entries) => mine === seq.current && setGot({ clinicId, history: hoursHistory(entries), failed: false }),
      () => mine === seq.current && setGot({ clinicId, history: NO_HOURS_HISTORY, failed: true })
    );
  }, [clinicId, on]);
  useEffect(() => {
    load();
    return () => {
      seq.current += 1;
    };
  }, [load, changedKey]);
  useEffect(() => {
    window.addEventListener(HOURS_START_CHANGED_EVENT, load);
    window.addEventListener('online', load);
    return () => {
      window.removeEventListener(HOURS_START_CHANGED_EVENT, load);
      window.removeEventListener('online', load);
    };
  }, [load]);
  if (!on) return { history: NO_HOURS_HISTORY };
  if (got?.clinicId !== clinicId) return { history: NO_HOURS_HISTORY, state: 'loading' };
  return { history: got.history, state: got.failed ? 'failed' : undefined };
}

/**
 * The people on the two rosters (treating therapists, support staff) with their working hours and closed days. The
 * support-staff roster is server-only and read only by an admin or manager (`canReadStaff`); it is left empty for anyone else.
 *
 * `pastHours`: past days answer with the hours that applied THEN (`work_hours_history`). Ask for it wherever past days are
 * judged (the month register, absences, loss of pay), and check `pastHoursState` before counting.
 */
export function useLeavePeople(clinic: Clinic, canReadStaff: boolean, opts?: { includeOwnStaff?: boolean; pastHours?: boolean }): LeavePerson[] | undefined {
  const includeOwnStaff = opts?.includeOwnStaff ?? false;
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, false), [clinic.id]);
  // Inactive types too: someone still on one keeps its hours until they are moved.
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const closedDates = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);
  const [staff, setStaff] = useState<ClinicStaff[] | undefined>(canReadStaff || includeOwnStaff ? undefined : []);

  // Their hours can be changed on the same page (Team › Shifts), so read them again when they are.
  const [staffRev, setStaffRev] = useState(0);
  useEffect(() => {
    const again = () => setStaffRev((n) => n + 1);
    window.addEventListener(CLINIC_STAFF_CHANGED_EVENT, again);
    return () => window.removeEventListener(CLINIC_STAFF_CHANGED_EVENT, again);
  }, []);

  useEffect(() => {
    if (!canReadStaff && !includeOwnStaff) {
      setStaff([]);
      return;
    }
    let cancelled = false;
    // Someone who cannot read the roster still has their own staff record (a support-staff login).
    (canReadStaff ? clinicStaffService.list(clinic.id) : clinicStaffService.mine(clinic.id).then((r) => (r ? [r] : [])))
      .then((rows) => {
        if (!cancelled) setStaff(rows);
      })
      .catch(() => {
        if (!cancelled) setStaff([]);
      });
    return () => {
      cancelled = true;
    };
  }, [clinic.id, canReadStaff, includeOwnStaff, staffRev]);

  const wantsPast = opts?.pastHours ?? false;
  const changedKey = useMemo(
    () =>
      wantsPast
        ? JSON.stringify([
            [clinic.bookingStartHour, clinic.bookingEndHour, clinic.operatingHours, clinic.closedWeekdays, clinic.departmentHours],
            therapists?.map((t) => [t.id, t.workingHours, t.careLocations]),
            templates?.map((t) => [t.id, t.startMinute, t.endMinute]),
            staff?.map((s) => [s.id, s.shiftSchedule]),
          ])
        : '',
    [wantsPast, clinic, therapists, templates, staff]
  );
  const { history, state: pastHours } = usePastHours(clinic.id, wantsPast, changedKey);

  return useMemo(() => {
    if (!therapists || !templates || !closedDates || !staff) return undefined;
    const clinicOn = (date: string): Clinic => ({ ...clinic, ...history.on('clinic', clinic.id, date) }) as Clinic;
    const opHoursOn = (date: string) => departmentHours(clinicOn(date), 'clinic').clinicHours;
    const templatesOn = (date: string) =>
      history.shiftIds.length === 0
        ? templates
        : [
            ...templates.map((t) => ({ ...t, ...history.on('shift', t.id, date) })),
            // Deleted since: only its last times are known, from here.
            ...history.shiftIds.flatMap((id) => {
              const was = templates.some((t) => t.id === id) ? null : history.on('shift', id, date);
              return was ? [{ id, ...was }] : [];
            }),
          ];
    const people: LeavePerson[] = therapists.map((t) => ({
      key: `t:${t.id}`,
      label: t.name,
      therapistId: t.id,
      kind: 'therapist',
      color: therapistColor(t.id, t.color),
      photoPath: t.photoPath ?? null,
      userId: t.userId ?? null,
      workingOn: (date) => therapistWorkingOn((history.on('therapist', t.id, date) ?? t).workingHours, date, opHoursOn(date)),
      closedOn: (date) => closedForPerson(clinicOn(date), (history.on('therapist', t.id, date) ?? t).careLocations, date, closedDates),
      ...(pastHours && { pastHours }),
    }));
    for (const s of staff.filter((row) => row.active && !row.deleted)) {
      people.push({
        key: `s:${s.id}`,
        label: s.name,
        staffId: s.id,
        kind: 'staff',
        color: UNASSIGNED_COLOR,
        userId: s.userId,
        workingOn: (date) => staffWorkingOn((history.on('staff', s.id, date) ?? s).shiftSchedule, templatesOn(date), date, opHoursOn(date)),
        closedOn: (date) => closedForPerson(clinicOn(date), ['clinic'], date, closedDates),
        ...(pastHours && { pastHours }),
      });
    }
    return people;
  }, [clinic, therapists, templates, closedDates, staff, history, pastHours]);
}
