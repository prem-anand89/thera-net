/**
 * The browser's "Save as PDF" file name for a printed note (print review, 2026-11-27): patient, MRN, document type
 * and date, so two assessments of one patient never overwrite each other and a shared file says what it is.
 * e.g. "Sulochana - 12314 - Initial Assessment - 27 Nov 2026".
 */
import { dateInZone } from './assessment/clinicalPicture';
import { dmy } from './assessment/sentences/secondary';

/** Quiet print line when a completed note was reopened and edited; null when unset or invalid. */
export function editedAfterCompletionLine(
  editedAfterCompletionAt: string | null | undefined,
  timeZone: string
): string | null {
  if (!editedAfterCompletionAt) return null;
  const parsed = new Date(editedAfterCompletionAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return `Edited after completion on ${dmy(dateInZone(parsed, timeZone))}`;
}

/**
 * The line under the note's own date: when it was edited after completion, or when it was last saved if that was another
 * day (written up late). Null when the note was saved on its own day.
 */
export function savedLine(
  note: { updatedAt: string; editedAfterCompletionAt?: string | null },
  clinicalDate: string,
  timeZone: string
): string | null {
  const edited = editedAfterCompletionLine(note.editedAfterCompletionAt, timeZone);
  if (edited) return edited;
  const at = new Date(note.updatedAt);
  if (Number.isNaN(at.getTime())) return null;
  const saved = dateInZone(at, timeZone);
  return saved === clinicalDate ? null : `Last saved on ${dmy(saved)}`;
}

export function notePrintTitle(opts: {
  patientName: string;
  mrno?: string | null;
  noteMode?: string | null;
  isV14: boolean;
  /** v1.4 plan phase: "Discharge" names the file "Discharge Summary". */
  phase?: string | null;
  checkup?: boolean;
  /** The note's date in the clinic's zone, `YYYY-MM-DD`. */
  date?: string | null;
}): string {
  const kind = opts.isV14
    ? opts.checkup
      ? 'Check-up'
      : opts.phase === 'Discharge'
      ? 'Discharge Summary'
      : opts.noteMode === 'followup'
        ? 'Re-assessment'
        : 'Initial Assessment'
    : opts.noteMode === 'session'
      ? 'Session note'
      : opts.noteMode === 'followup'
        ? 'Follow-up'
        : 'Initial Evaluation';
  return [opts.patientName.trim(), opts.mrno?.trim(), kind, opts.date ? dmy(opts.date) : '']
    .filter(Boolean)
    .join(' - ');
}
