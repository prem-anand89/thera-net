import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { Pill, linkChip, pillAccent, pillAttention, pillPrimary } from '@/components/ui';
import { Pager, usePagination } from '@/components/Pager';
import { PlanLock } from '@/components/PlanLock';
import { PLAN_TIER_LABELS, minimumTierFor } from '@/domain/plans';
import { clinicalDateFor, compareNotesByClinicalDateDesc } from '@/domain/assessment/clinicalPicture';
import { clinicTimezone } from '@/domain/clinicRegion';
import { formatDateDMOrYear } from '@/domain/fiscalYear';
import { noteSummary, type HeaderNoteAction } from '@/domain/noteEntry';
import type { ConsultationNote, ConsultationNoteStatus } from '@/domain/types';
import { isNoteReopened } from '@/services/consultationNoteService';

const STATUS_PILL: Record<ConsultationNoteStatus, { tone: 'green' | 'amber' | 'slate'; label: string }> = {
  draft: { tone: 'amber', label: 'Draft' },
  completed: { tone: 'green', label: 'Completed' },
  archived: { tone: 'slate', label: 'Archived' },
};

type NoteFilter = 'all' | 'assessment' | 'session';

const isSession = (n: ConsultationNote) => n.noteMode === 'session';

/**
 * The patient profile's Notes tab (clinical roles only): every note newest first with its one-line summary, filter
 * chips with counts, "Write N session notes" (the batch page, same visits Needs attention uses), the header's note
 * action repeated, and the session log / insurer packet links.
 */
export function PatientNotesTab({
  patientId,
  notes,
  therapistName,
  needsNoteVisitIds,
  olderNeedsNoteVisitIds = [],
  timezone,
  visitDates,
  canWriteNotes,
  noteAction,
  backTo,
  effectiveBack,
  sessionLogEnrollmentId,
  printLocked = false,
}: {
  patientId: string;
  notes: readonly ConsultationNote[];
  therapistName: (id: string) => string;
  /** Recent (this month) visits still flagged for a note, oldest first: the same ones Needs attention and the tab label count. */
  needsNoteVisitIds: readonly string[];
  /** Pending visits older than the "this month" window: kept off the main button, offered on a muted line. */
  olderNeedsNoteVisitIds?: readonly string[];
  /** The clinic's time zone, for the note dates. Defaults to the clinic default zone. */
  timezone?: string;
  /** Visit id → visit date (YYYY-MM-DD), so a note is listed on its visit's day. */
  visitDates?: ReadonlyMap<string, string>;
  /** Clinical-notes access and at least one visit (same gate as Needs attention). */
  canWriteNotes: boolean;
  noteAction: HeaderNoteAction | null;
  backTo?: PatientProfileBackTarget;
  effectiveBack: PatientProfileBackTarget;
  /** Enrollment for "View session log" / "Insurer packet", or null to hide those links. */
  sessionLogEnrollmentId: string | null;
  /** There is a session log, but the plan does not print it: admins get a pill saying which plan does. */
  printLocked?: boolean;
}) {
  const [filter, setFilter] = useState<NoteFilter>('all');
  const backSearch = backTo ? { from: backTo } : undefined;
  const zone = timezone ?? clinicTimezone(null);
  // By the day of the visit or assessment, as printed: editing an old note does not move it to the top.
  const sorted = [...notes].sort((a, b) => compareNotesByClinicalDateDesc(a, b, visitDates, zone));
  const counts: Record<NoteFilter, number> = {
    all: sorted.length,
    assessment: sorted.filter((n) => !isSession(n)).length,
    session: sorted.filter(isSession).length,
  };
  const shown = sorted.filter((n) => filter === 'all' || (filter === 'session' ? isSession(n) : !isSession(n)));
  const paged = usePagination(shown, `${patientId}:${filter}`, 'patientNotes', 25);
  const due = canWriteNotes ? needsNoteVisitIds.length : 0;
  const olderDue = canWriteNotes ? olderNeedsNoteVisitIds.length : 0;
  const noteDate = (n: ConsultationNote) => formatDateDMOrYear(clinicalDateFor(n, visitDates, zone));

  const noteButton = (() => {
    if (!noteAction) return null;
    const cls = noteAction.kind === 'reassess' && noteAction.due ? pillAttention : pillAccent;
    if (noteAction.kind === 'continue') {
      return (
        <Link to="/patients/$patientId/notes/$noteId" params={{ patientId, noteId: noteAction.noteId }} search={backSearch} className={cls}>
          Continue draft
        </Link>
      );
    }
    return (
      <Link to="/patients/$patientId/notes/new" params={{ patientId }} search={backSearch} className={cls}>
        {noteAction.kind === 'reassess' ? (noteAction.due ? 'Start re-assessment' : 'Re-assessment') : 'New assessment'}
      </Link>
    );
  })();

  return (
    <section aria-label="Notes" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {due > 0 && (
          <Link
            to="/patients/$patientId/notes/session-batch"
            params={{ patientId }}
            search={{ visitIds: [...needsNoteVisitIds], from: effectiveBack }}
            className={pillPrimary}
          >
            {due === 1 ? 'Add the missing note' : `Add ${due} missing notes`}
          </Link>
        )}
        {olderDue > 0 && (
          <Link
            to="/patients/$patientId/notes/session-batch"
            params={{ patientId }}
            search={{ visitIds: [...olderNeedsNoteVisitIds], from: effectiveBack }}
            className={linkChip}
          >
            {olderDue} older {olderDue === 1 ? 'needs' : 'need'} a note
          </Link>
        )}
        {noteButton}
        {sessionLogEnrollmentId && (
          <span className="ml-auto flex flex-wrap gap-2">
            <Link
              to="/patients/$patientId/session-log/$enrollmentId"
              params={{ patientId, enrollmentId: sessionLogEnrollmentId }}
              search={{ from: effectiveBack }}
              className={linkChip}
            >
              View session log
            </Link>
            <Link
              to="/patients/$patientId/insurer-packet/$enrollmentId"
              params={{ patientId, enrollmentId: sessionLogEnrollmentId }}
              search={{ from: effectiveBack }}
              className={linkChip}
            >
              Insurer packet
            </Link>
          </span>
        )}
        {printLocked && (
          <span className="ml-auto empty:hidden">
            <PlanLock ask={{ feature: 'notePrinting' }}>Print session log · {PLAN_TIER_LABELS[minimumTierFor('notePrinting')]}</PlanLock>
          </span>
        )}
      </div>

      <div role="group" aria-label="Filter notes" className="flex flex-wrap gap-1.5 text-xs">
        {(
          [
            ['all', 'All'],
            ['assessment', 'Assessments'],
            ['session', 'Session notes'],
          ] as [NoteFilter, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            className={`min-h-9 rounded-full border px-3 font-medium ${
              filter === key
                ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal)]'
                : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--paper)]'
            }`}
            onClick={() => setFilter(key)}
          >
            {label} ({counts[key]})
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--muted)]">
          No notes yet.
        </p>
      ) : (
        <>
          <ul className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
            {paged.visible.map((n) => {
            const summary = noteSummary(n);
            return (
              <li key={n.id}>
                <Link
                  to="/patients/$patientId/notes/$noteId"
                  params={{ patientId, noteId: n.id }}
                  search={backSearch}
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm hover:bg-[var(--paper)] tab:grid-cols-[4.5rem_7rem_minmax(0,1fr)_9rem_minmax(6rem,auto)]"
                >
                  <span className="font-num text-[var(--ink)]">{noteDate(n)}</span>
                  <span className="justify-self-start">
                    <Pill tone={isSession(n) ? 'slate' : 'teal'}>{isSession(n) ? 'Session note' : 'Assessment'}</Pill>
                  </span>
                  <span
                    className={`col-span-3 min-w-0 truncate tab:col-span-1 ${summary ? 'text-[var(--ink)]' : 'text-[var(--muted)]'}`}
                    title={summary || undefined}
                  >
                    {summary || 'No summary'}
                  </span>
                  <span className="truncate text-xs text-[var(--muted)]">{therapistName(n.therapistId)}</span>
                  <span className="flex flex-wrap items-center justify-end gap-1 justify-self-end tab:justify-start tab:justify-self-start">
                    <Pill tone={STATUS_PILL[n.status].tone}>{STATUS_PILL[n.status].label}</Pill>
                    {isNoteReopened(n) && <Pill tone="amber">Reopened</Pill>}
                  </span>
                </Link>
              </li>
            );
          })}
          </ul>
          <Pager list={paged} noun="notes" />
        </>
      )}
    </section>
  );
}
