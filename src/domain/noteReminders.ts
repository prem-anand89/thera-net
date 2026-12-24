/**
 * Which logged visits the app reminds therapists to write a note for (Settings > After a visit, `clinics.note_reminders`).
 * One place: the visit rows, the Patient page, "notes pending", the Ledger filter and the Visit logged card all read it.
 *  - 'every': each visit still without a completed note (`clinicalStatus: 'pending'`).
 *  - 'key' (the default): of those, only the first visit, the first visit after 90 days away, a visit logged with a
 *    different condition, and the latest visit if a progress review was due by then (a skipped review asks once, not at
 *    every visit, and a patient who stopped coming is not flagged later).
 *  - 'off': `clinicalDocsEnabled` is off. Needed because the database column defaults to 'pending', so a visit of such a
 *    clinic reads as pending too once it has synced.
 * A completed assessment that belongs to no visit (started from the patient page) stands for the first visit.
 * A reminder only: a note can be added to any visit. A flare-up is known only once someone writes it down, so it cannot
 * be asked for here. Pure. (Claude, 2026-12-24)
 */
import { progressReviewStatus } from './assessment/clinicalPicture';
import { daysApart, LONG_GAP_DAYS } from './problems';
import type { Clinic, ConsultationNote, ProgressReviewCadence, UUID, Visit } from './types';

export type NoteReminders = NonNullable<Clinic['noteReminders']>;

/** Unset (a row cached before the setting existed) reads as the default. */
export const noteRemindersOf = (clinic: Pick<Clinic, 'noteReminders'>): NoteReminders =>
  clinic.noteReminders === 'every' ? 'every' : 'key';

/** What to remind about right now: nothing while the clinic has note reminders switched off. */
export const reminderModeOf = (clinic: Pick<Clinic, 'noteReminders' | 'clinicalDocsEnabled'>): NoteReminders | 'off' =>
  clinic.clinicalDocsEnabled ? noteRemindersOf(clinic) : 'off';

export type ReminderVisit = Pick<Visit, 'id' | 'patientId' | 'visitDate' | 'condition' | 'clinicalStatus' | 'deleted'>;

const conditionOf = (v: ReminderVisit) => (v.condition ?? '').trim().toLowerCase();

function keyVisitIds(
  visits: readonly ReminderVisit[],
  notes: readonly ConsultationNote[] | undefined,
  opts: { today: string; timeZone?: string; cadence?: ProgressReviewCadence | null }
): string[] {
  const days = new Map<string, ReminderVisit[]>();
  for (const v of [...visits].sort((a, b) => a.visitDate.localeCompare(b.visitDate))) {
    days.set(v.visitDate, [...(days.get(v.visitDate) ?? []), v]);
  }
  const dates = [...days.keys()];
  const seen = dates.filter((d) => d <= opts.today);
  const latest = seen[seen.length - 1];
  const ids: string[] = [];
  let previous = '';
  let condition = '';
  for (const [date, rows] of days) {
    const named = rows.map(conditionOf).filter(Boolean);
    const changed = Boolean(condition) && named.some((c) => c !== condition);
    const pending = rows.filter((v) => v.clinicalStatus === 'pending');
    // One note covers the day, whichever of its visits it was written on.
    if (pending.length > 0 && pending.length === rows.length) {
      const key =
        !previous ||
        daysApart(previous, date) > LONG_GAP_DAYS ||
        changed ||
        (date === latest && reviewDue());
      if (key) ids.push(...pending.map((v) => v.id));
    }
    previous = date;
    condition = named[named.length - 1] ?? condition;
  }
  return ids;

  function reviewDue(): boolean {
    if (!notes) return false;
    const visitDates = new Map(visits.map((v) => [v.id, v.visitDate]));
    return progressReviewStatus(notes, latest, opts.cadence, visitDates, opts.timeZone, visits.map((v) => v.visitDate)).due;
  }
}

/** Pass every visit of each patient, not a filtered list: the rule compares a visit with the ones before it. */
export function noteDueVisitIds(opts: {
  mode: NoteReminders | 'off';
  visits: readonly ReminderVisit[];
  /** Undefined for someone who cannot read notes (front desk): the progress-review rule is then left out. */
  notes: readonly ConsultationNote[] | undefined;
  today: string;
  timeZone?: string;
  /** Each patient's own review cadence, where the therapist changed it. */
  cadenceOf?: ReadonlyMap<UUID, ProgressReviewCadence>;
}): ReadonlySet<UUID> {
  if (opts.mode === 'off') return new Set();
  const live = opts.visits.filter((v) => !v.deleted);

  const byPatient = new Map<UUID, ReminderVisit[]>();
  for (const v of live) {
    const rows = byPatient.get(v.patientId);
    if (rows) rows.push(v);
    else byPatient.set(v.patientId, [v]);
  }
  const notesOf = new Map<UUID, ConsultationNote[]>();
  for (const n of opts.notes ?? []) {
    const rows = notesOf.get(n.patientId);
    if (rows) rows.push(n);
    else notesOf.set(n.patientId, [n]);
  }
  const due = new Set<UUID>();
  for (const [patientId, all] of byPatient) {
    if (!all.some((v) => v.clinicalStatus === 'pending')) continue;
    const assessedOutsideVisit = (notesOf.get(patientId) ?? []).some(
      (n) => n.noteMode !== 'session' && n.status === 'completed' && !n.visitId
    );
    const firstOn = all.reduce((d, v) => (v.visitDate < d ? v.visitDate : d), all[0].visitDate);
    const rows = assessedOutsideVisit
      ? all.map((v) => (v.visitDate === firstOn ? { ...v, clinicalStatus: 'documented' as const } : v))
      : all;
    if (opts.mode === 'every') {
      for (const v of rows) if (v.clinicalStatus === 'pending') due.add(v.id);
      continue;
    }
    const ids = keyVisitIds(rows, opts.notes && (notesOf.get(patientId) ?? []), {
      today: opts.today,
      timeZone: opts.timeZone,
      cadence: opts.cadenceOf?.get(patientId),
    });
    for (const id of ids) due.add(id);
  }
  return due;
}
