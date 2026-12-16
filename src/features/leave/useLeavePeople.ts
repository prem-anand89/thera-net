import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { clinicStaffService, repos } from '@/services';
import { departmentHours } from '@/domain/departmentHours';
import { closedForPerson, staffWorkingOn, therapistWorkingOn } from '@/domain/leave';
import type { Interval } from '@/domain/schedule';
import type { ClinicStaff } from '@/domain/clinicStaff';
import type { Clinic } from '@/domain/types';

/** Someone leave can be recorded for, with what is needed to count their leave days. */
export interface LeavePerson {
  key: string;
  label: string;
  /** Which roster row: exactly one is set. */
  therapistId?: string;
  staffId?: string;
  userId: string | null;
  workingOn: (date: string) => Interval[];
  closedOn: (date: string) => boolean;
}

/**
 * The people on the two rosters (treating therapists, support staff) with their working hours and closed days. The
 * support-staff roster is server-only and read only by an admin or manager (`canReadStaff`); it is left empty for anyone else.
 */
export function useLeavePeople(clinic: Clinic, canReadStaff: boolean): LeavePerson[] | undefined {
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, false), [clinic.id]);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id), [clinic.id]);
  const closedDates = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);
  const [staff, setStaff] = useState<ClinicStaff[] | undefined>(canReadStaff ? undefined : []);

  useEffect(() => {
    if (!canReadStaff) {
      setStaff([]);
      return;
    }
    let cancelled = false;
    clinicStaffService
      .list(clinic.id)
      .then((rows) => {
        if (!cancelled) setStaff(rows);
      })
      .catch(() => {
        if (!cancelled) setStaff([]);
      });
    return () => {
      cancelled = true;
    };
  }, [clinic.id, canReadStaff]);

  return useMemo(() => {
    if (!therapists || !templates || !closedDates || !staff) return undefined;
    const opHours = departmentHours(clinic, 'clinic').clinicHours;
    const people: LeavePerson[] = therapists.map((t) => ({
      key: `t:${t.id}`,
      label: t.name,
      therapistId: t.id,
      userId: t.userId ?? null,
      workingOn: (date) => therapistWorkingOn(t.workingHours, date, opHours),
      closedOn: (date) => closedForPerson(clinic, t.careLocations, date, closedDates),
    }));
    for (const s of staff.filter((row) => row.active && !row.deleted)) {
      people.push({
        key: `s:${s.id}`,
        label: s.name,
        staffId: s.id,
        userId: s.userId,
        workingOn: (date) => staffWorkingOn(s.shiftSchedule, templates, date, opHours),
        closedOn: (date) => closedForPerson(clinic, ['clinic'], date, closedDates),
      });
    }
    return people;
  }, [clinic, therapists, templates, closedDates, staff]);
}
