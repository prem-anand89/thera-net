import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { clinicStaffService, repos } from '@/services';
import { therapistColor, UNASSIGNED_COLOR } from '@/components/schedule/scheduleColors';
import { departmentHours } from '@/domain/departmentHours';
import { closedForPerson, staffWorkingOn, therapistWorkingOn } from '@/domain/leave';
import type { Interval } from '@/domain/schedule';
import type { ClinicStaff } from '@/domain/clinicStaff';
import type { Clinic } from '@/domain/types';
import { CLINIC_STAFF_CHANGED_EVENT } from '@/services/clinicStaffService';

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
}

/**
 * The people on the two rosters (treating therapists, support staff) with their working hours and closed days. The
 * support-staff roster is server-only and read only by an admin or manager (`canReadStaff`); it is left empty for anyone else.
 */
export function useLeavePeople(clinic: Clinic, canReadStaff: boolean, opts?: { includeOwnStaff?: boolean }): LeavePerson[] | undefined {
  const includeOwnStaff = opts?.includeOwnStaff ?? false;
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, false), [clinic.id]);
  // Inactive types too: someone still on one keeps its hours until they are moved.
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const closedDates = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);
  const [staff, setStaff] = useState<ClinicStaff[] | undefined>(canReadStaff || includeOwnStaff ? undefined : []);

  // Their hours can be changed on the same page (Team › Attendance), so read them again when they are.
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

  return useMemo(() => {
    if (!therapists || !templates || !closedDates || !staff) return undefined;
    const opHours = departmentHours(clinic, 'clinic').clinicHours;
    const people: LeavePerson[] = therapists.map((t) => ({
      key: `t:${t.id}`,
      label: t.name,
      therapistId: t.id,
      kind: 'therapist',
      color: therapistColor(t.id, t.color),
      photoPath: t.photoPath ?? null,
      userId: t.userId ?? null,
      workingOn: (date) => therapistWorkingOn(t.workingHours, date, opHours),
      closedOn: (date) => closedForPerson(clinic, t.careLocations, date, closedDates),
    }));
    for (const s of staff.filter((row) => row.active && !row.deleted)) {
      people.push({
        key: `s:${s.id}`,
        label: s.name,
        staffId: s.id,
        kind: 'staff',
        color: UNASSIGNED_COLOR,
        userId: s.userId,
        workingOn: (date) => staffWorkingOn(s.shiftSchedule, templates, date, opHours),
        closedOn: (date) => closedForPerson(clinic, ['clinic'], date, closedDates),
      });
    }
    return people;
  }, [clinic, therapists, templates, closedDates, staff]);
}
