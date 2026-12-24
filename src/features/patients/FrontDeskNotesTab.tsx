import { Link } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { Button } from '@/components/Button';
import { ErrorNote, Pill, btnSecondary, pillAccent } from '@/components/ui';
import { formatDateDMY } from '@/domain/fiscalYear';
import { frontDeskNotes } from '@/services/frontDeskNotes';
import { useFrontDeskNotes } from './useFrontDeskNotes';

/** The Notes tab for a front-desk login: completed notes to open and print, nothing to write or edit. */
export function FrontDeskNotesTab({
  patientId,
  therapistName,
  visitDates,
  timezone,
  backTo,
}: {
  patientId: string;
  therapistName: (id: string) => string;
  visitDates: ReadonlyMap<string, string>;
  timezone: string;
  backTo: PatientProfileBackTarget;
}) {
  const { notes, error, retry } = useFrontDeskNotes(() => frontDeskNotes.list(patientId), patientId);
  if (error) {
    return (
      <div className="space-y-2">
        <ErrorNote message={error} />
        <Button type="button" className={btnSecondary} onClick={retry}>
          Try again
        </Button>
      </div>
    );
  }
  if (!notes) return <p className="p-4 text-sm text-[var(--muted)]">Loading notes…</p>;

  const dateOf = (n: (typeof notes)[number]) =>
    (n.visitId && visitDates.get(n.visitId)) ||
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(n.updatedAt));
  // Session notes print together, one log per episode of care.
  const logs = new Map<string, typeof notes>();
  for (const n of notes) {
    if (n.noteMode === 'session' && n.enrollmentId) logs.set(n.enrollmentId, [...(logs.get(n.enrollmentId) ?? []), n]);
  }
  const assessments = notes.filter((n) => n.noteMode !== 'session');

  return (
    <section aria-label="Notes" className="space-y-2">
      {assessments.length + logs.size === 0 ? (
        <p className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--muted)]">
          No completed notes yet.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
          {assessments.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
              <span className="font-num text-[var(--ink)]">{formatDateDMY(dateOf(n))}</span>
              <Pill tone="teal">{n.noteMode === 'followup' ? 'Re-assessment' : 'Assessment'}</Pill>
              <span className="min-w-0 truncate text-xs text-[var(--muted)]">{therapistName(n.therapistId)}</span>
              <Link
                to="/patients/$patientId/notes/$noteId/print"
                params={{ patientId, noteId: n.id }}
                search={{ from: backTo }}
                className={`${pillAccent} ml-auto`}
              >
                View and print
              </Link>
            </li>
          ))}
          {[...logs].map(([enrollmentId, sessions]) => {
            const dates = sessions.map(dateOf).sort();
            return (
              <li key={enrollmentId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                <span className="font-num text-[var(--ink)]">
                  {formatDateDMY(dates[0])}
                  {dates.length > 1 && ` – ${formatDateDMY(dates[dates.length - 1])}`}
                </span>
                <Pill tone="slate">Session notes ({sessions.length})</Pill>
                <Link
                  to="/patients/$patientId/session-log/$enrollmentId"
                  params={{ patientId, enrollmentId }}
                  search={{ from: backTo }}
                  className={`${pillAccent} ml-auto`}
                >
                  View and print
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <p className="px-1 text-xs text-[var(--muted)]">Only completed notes show here. The therapist prints a note that is still being written.</p>
    </section>
  );
}
