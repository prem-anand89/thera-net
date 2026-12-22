import { Link } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { Button } from '@/components/Button';
import { linkChip, pillSmAccent, pillSmPrimary } from '@/components/ui';
import type { Appointment } from '@/domain/types';

/**
 * Quiet banner shown on the note right after it was completed in this editor session (no modal, no redirect).
 * "Complete visit & payment" reuses the appointment's existing visit-logging flow (/visits/new); it is offered only
 * when the caller passes an appointment (the user may collect payment and no visit is logged yet).
 */
export function AssessmentCompletedBanner({
  patientId,
  noteId,
  backTo,
  completeVisitAppointment,
  showHomeProgram,
  canPrint,
  onDismiss,
}: {
  patientId: string;
  noteId: string | undefined;
  backTo?: PatientProfileBackTarget;
  completeVisitAppointment: Appointment | null;
  showHomeProgram: boolean;
  canPrint: boolean;
  onDismiss: () => void;
}) {
  const hasComplete = Boolean(completeVisitAppointment);
  const a = completeVisitAppointment;
  return (
    <div
      role="status"
      data-testid="assessment-completed-banner"
      className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[var(--teal)]/40 bg-[var(--teal-mist)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
    >
      <span className="font-semibold text-[var(--teal-strong)]">Assessment completed</span>
      <span className="flex flex-1 flex-wrap items-center gap-2">
        {a && (
          <Link
            to="/visits/new"
            search={{
              appointmentId: a.id,
              prefillName: a.patientName,
              prefillPhone: a.patientPhone,
              ...(a.patientId ? { patientId: a.patientId } : {}),
              from: '/workspace',
            }}
            className={pillSmPrimary}
          >
            Complete visit &amp; payment
          </Link>
        )}
        {canPrint && noteId && (
          <Link
            to="/patients/$patientId/notes/$noteId/print"
            params={{ patientId, noteId }}
            search={{ ...(backTo ? { from: backTo } : {}), returnToNote: '1' }}
            className={hasComplete ? pillSmAccent : pillSmPrimary}
          >
            Print / Save PDF
          </Link>
        )}
        {canPrint && noteId && (
          <Link
            to="/patients/$patientId/notes/$noteId/summary"
            params={{ patientId, noteId }}
            search={backTo ? { from: backTo } : {}}
            className={pillSmAccent}
          >
            Patient summary
          </Link>
        )}
        {showHomeProgram && (
          <Link
            to="/patients/$patientId"
            params={{ patientId }}
            search={{ view: 'home-program' }}
            className={pillSmAccent}
          >
            Home program
          </Link>
        )}
        <Link to="/workspace" className={linkChip}>
          Back to Today
        </Link>
        <Link to="/patients/$patientId" params={{ patientId }} className={linkChip}>
          View patient
        </Link>
      </span>
      <Button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="ml-auto rounded-md px-2 py-0.5 text-base leading-none text-[var(--muted)] hover:text-[var(--ink)]"
      >
        ×
      </Button>
    </div>
  );
}
