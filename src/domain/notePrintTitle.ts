/**
 * The browser's "Save as PDF" file name for a printed note (print review, 2026-11-27): patient, MRN, document type
 * and date, so two assessments of one patient never overwrite each other and a shared file says what it is.
 * e.g. "Sulochana - 12314 - Initial Assessment - 27 Nov 2026".
 */
import { dmy } from './assessment/sentences/secondary';

export function notePrintTitle(opts: {
  patientName: string;
  mrno?: string | null;
  noteMode?: string | null;
  isV14: boolean;
  /** v1.4 plan phase: "Discharge" names the file "Discharge Summary". */
  phase?: string | null;
  /** The note's date in the clinic's zone, `YYYY-MM-DD`. */
  date?: string | null;
}): string {
  const kind = opts.isV14
    ? opts.phase === 'Discharge'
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
