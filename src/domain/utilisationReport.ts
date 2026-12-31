import { therapistUtilisation, visitInvolvement, type Utilisation, type UtilisationVisit } from './utilisation';
import type { UtilisationBucket } from './utilisationPeriods';
import type { WorkingHours } from './types';
import type { ClinicHoursInput, Interval } from './schedule';

export type ReportTherapist = {
  id: string;
  name: string;
  active: boolean;
  workingHours?: WorkingHours | null;
  photoPath?: string | null;
};

export type TherapistBucketRow = {
  therapistId: string;
  name: string;
  photoPath?: string | null;
  utilisation: Utilisation;
  /** Visits this therapist was the primary therapist on in the period. */
  visitCount: number;
  /** Visits this therapist delivered at least one service line on (visits without lines: as primary), each once. */
  patientsTreated: number;
  /** Visits this therapist delivered a line on without being the primary. */
  assistedVisitCount: number;
  /** Total billed revenue in paise attributed to this therapist in the period. */
  revenuePaise: number;
};

export type BucketReport = {
  bucket: UtilisationBucket;
  /** Clinic-wide: total work done / total available time across the therapists who have shift hours. */
  clinicRatio: number | null;
  /** Clinic-wide: total booked worked minutes in the bucket. */
  clinicWorkedMinutes: number;
  /** Clinic-wide: total available minutes across included therapists in the bucket. */
  clinicAvailableMinutes: number;
  /** Clinic-wide: total billed revenue in paise in the bucket. */
  clinicRevenuePaise: number;
  /** Prior bucket clinic utilisation ratio (for period-over-period comparison). */
  priorClinicRatio: number | null;
  /** Prior bucket clinic worked minutes (for period-over-period comparison). */
  priorClinicWorkedMinutes: number | null;
  /** Prior bucket clinic available minutes (for period-over-period comparison). */
  priorClinicAvailableMinutes: number | null;
  /** Prior bucket clinic revenue in paise (for period-over-period comparison). */
  priorClinicRevenuePaise: number | null;
  rows: TherapistBucketRow[];
};

type ReportVisit = UtilisationVisit & {
  actualBillPaise?: number;
};

/**
 * Utilisation and revenue per period for the whole clinic and each therapist. A period
 * includes every active therapist plus any inactive one who logged work in it,
 * so a departed therapist's history isn't dropped from past periods.
 */
export function clinicUtilisationReport(input: {
  buckets: UtilisationBucket[];
  therapists: ReportTherapist[];
  visits: ReportVisit[];
  clinicHours: ClinicHoursInput;
  closedWeekdays?: number[];
  closedDates: { closedDate: string; label: string | null }[];
  slotMinutes: number;
  asOf: { date: string; minutes: number };
  /** The time each person was there to work (`loadUtilisationDays`), by therapist id. */
  workingOn?: ReadonlyMap<string, (date: string) => Interval[]>;
  /** What revenue and visit counts are taken from, when that is less than the work counted (one department). */
  countedVisits?: ReportVisit[];
  /** Optional payBase-attributed revenue per bucket key and therapist id (overrides raw primary actualBillPaise). */
  revenueByBucket?: ReadonlyMap<string, ReadonlyMap<string, number>>;
}): BucketReport[] {
  const reportsWithoutPrior = input.buckets.map((bucket) => {
    const inRange = input.visits.filter((v) => v.visitDate >= bucket.from && v.visitDate <= bucket.to);
    const worked = new Set<string>();
    for (const v of inRange) {
      worked.add(v.therapistId);
      if (v.sharedTherapistId) worked.add(v.sharedTherapistId);
      for (const i of v.items ?? []) if (!i.deleted && i.assistingTherapistId) worked.add(i.assistingTherapistId);
    }
    const counted = (input.countedVisits ?? input.visits).filter((v) => v.visitDate >= bucket.from && v.visitDate <= bucket.to);
    const bucketRev = input.revenueByBucket?.get(bucket.key);
    const rows = input.therapists
      .filter((t) => t.active || worked.has(t.id))
      .map((t): TherapistBucketRow => {
        const therapistVisits = counted.filter((v) => v.therapistId === t.id);
        const revenuePaise =
          bucketRev !== undefined
            ? (bucketRev.get(t.id) ?? 0)
            : therapistVisits.reduce((sum, v) => sum + (v.actualBillPaise ?? 0), 0);
        const involvement = counted.map((v) => visitInvolvement(v, t.id));
        return {
          therapistId: t.id,
          name: t.name,
          photoPath: t.photoPath,
          visitCount: therapistVisits.length,
          patientsTreated: involvement.filter((i) => i.treated).length,
          assistedVisitCount: involvement.filter((i) => i.assisted).length,
          revenuePaise,
          utilisation: therapistUtilisation({
            visits: inRange,
            therapistId: t.id,
            workingHours: t.workingHours,
            from: bucket.from,
            to: bucket.to,
            clinicHours: input.clinicHours,
            closedWeekdays: input.closedWeekdays,
            closedDates: input.closedDates,
            slotMinutes: input.slotMinutes,
            asOf: input.asOf,
            workingOn: input.workingOn?.get(t.id),
          }),
        };
      });
    // Only people with shift hours have a figure; guessing the clinic's whole day for the others would pull it down.
    const withHours = rows.filter((r) => !r.utilisation.usesClinicHours);
    const available = withHours.reduce((s, r) => s + r.utilisation.availableMinutes, 0);
    const done = withHours.reduce((s, r) => s + r.utilisation.workedMinutes, 0);
    const clinicRatio = available > 0 ? done / available : null;
    const clinicRevenuePaise = counted.reduce((sum, v) => sum + (v.actualBillPaise ?? 0), 0);

    return {
      bucket,
      clinicRatio,
      clinicWorkedMinutes: done,
      clinicAvailableMinutes: available,
      clinicRevenuePaise,
      rows,
    };
  });

  return reportsWithoutPrior.map((report, i) => {
    const prior = i > 0 ? reportsWithoutPrior[i - 1] : null;
    return {
      ...report,
      priorClinicRatio: prior ? prior.clinicRatio : null,
      priorClinicWorkedMinutes: prior ? prior.clinicWorkedMinutes : null,
      priorClinicAvailableMinutes: prior ? prior.clinicAvailableMinutes : null,
      priorClinicRevenuePaise: prior ? prior.clinicRevenuePaise : null,
    };
  });
}
