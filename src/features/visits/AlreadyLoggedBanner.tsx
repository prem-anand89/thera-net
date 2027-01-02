import { SheetDialog, btnPrimary, btnSecondary } from '@/components/ui';

export interface LoggedVisit {
  id: string;
  therapistName: string | null;
}

interface AlreadyLoggedProps {
  patientName: string;
  visits: LoggedVisit[];
  /** "today", or "on 30/12". */
  when: string;
  onOpen: (visitId: string) => void;
  onSecondVisit: () => void;
}

function alreadyLoggedText({ patientName, visits, when }: Pick<AlreadyLoggedProps, 'patientName' | 'visits' | 'when'>): string {
  const who = visits[0]?.therapistName ? ` by ${visits[0].therapistName}` : '';
  return `${patientName} already has ${visits.length === 1 ? 'a visit' : `${visits.length} visits`} logged ${when}${who}.`;
}

/**
 * Shown on Log visit when the chosen patient already has a visit logged on the date being entered. Names who logged
 * it but never a time (a visit's created-at is when it synced, not when it happened). Open that visit goes to the
 * existing visit (add treatments, change the bill); the other button says the second visit is intended.
 */
export function AlreadyLoggedBanner({ onOpen, onSecondVisit, ...said }: AlreadyLoggedProps) {
  if (said.visits.length === 0) return null;
  return (
    <div role="status" className="space-y-2 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]">
      <p className="font-medium">{alreadyLoggedText(said)}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnSecondary} onClick={() => onOpen(said.visits[0].id)}>
          Open that visit
        </button>
        <button type="button" className={btnSecondary} onClick={onSecondVisit}>
          This is a second visit
        </button>
      </div>
    </div>
  );
}

/** Save stops here when the banner was not answered: the front desk and the therapist often log the same visit. */
export function SecondVisitDialog({ onClose, onOpen, onSecondVisit, ...said }: AlreadyLoggedProps & { onClose: () => void }) {
  if (said.visits.length === 0) return null;
  return (
    <SheetDialog
      open
      title="Already logged"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onSecondVisit}>
            Save a second visit
          </button>
          <button type="button" className={btnPrimary} onClick={() => onOpen(said.visits[0].id)}>
            Open that visit
          </button>
        </>
      }
    >
      <p className="text-sm text-[var(--ink)]">{alreadyLoggedText(said)}</p>
      <p className="mt-2 text-sm text-[var(--muted)]">Save a second visit only if the patient came twice.</p>
    </SheetDialog>
  );
}
