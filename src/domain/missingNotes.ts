/**
 * Visits that need a note, split by age, for the Patient Profile ("3 visits in the last 30 days need a note" + "21 older"). The
 * caller passes only the visits the clinic wants a reminder for (`noteReminders.ts`).
 * Only the last `windowDays` days (today counted) are "missing"; older ones are a quiet link, so a patient with old
 * imported visits is not flagged forever (owner, 2026-12-01). Pure. (Claude)
 */
export interface MissingNotesInput {
  id: string;
  visitDate: string;
  clinicalStatus?: 'pending' | 'documented' | 'reviewed';
}

export interface MissingNotes {
  /** Visit ids needing a note within the window, oldest first (the batch page walks them in this order). */
  recentIds: string[];
  /** Visit ids needing a note older than the window, oldest first. */
  olderIds: string[];
}

function windowStart(today: string, windowDays: number): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (windowDays - 1));
  return d.toISOString().slice(0, 10);
}

export function splitMissingNotes(visits: readonly MissingNotesInput[], today: string, windowDays = 30): MissingNotes {
  const start = windowStart(today, windowDays);
  const pending = visits
    .filter((v) => v.clinicalStatus === 'pending')
    .slice()
    .sort((a, b) => a.visitDate.localeCompare(b.visitDate));
  return {
    recentIds: pending.filter((v) => v.visitDate >= start).map((v) => v.id),
    olderIds: pending.filter((v) => v.visitDate < start).map((v) => v.id),
  };
}
