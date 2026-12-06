import { Link } from '@tanstack/react-router';
import { useSetupProgress } from './useSetupProgress';
import { SetupTicks } from './SetupTicks';

/** The pinned "Step 1 of N" bar on Workspace and Settings. Shows only while
 *  the clinic still lacks the basics (see `isSetupNudgeVisible`); links to
 *  the full list at /setup. On Workspace, `hideUntilFirstVisit` keeps it
 *  hidden while `FirstRunCards` is showing, so a new admin sees one prompt. */
export function SetupProgressBar({
  clinicId,
  className,
  hideUntilFirstVisit = false,
}: {
  clinicId: string;
  className?: string;
  hideUntilFirstVisit?: boolean;
}) {
  const setup = useSetupProgress(clinicId);
  if (!setup?.nudgeVisible) return null;
  if (hideUntilFirstVisit && !setup.signals.visitLogged) return null;
  const stepNumber = setup.next ? setup.steps.findIndex((s) => s.id === setup.next!.id) + 1 : setup.total;
  return (
    <div
      className={`flex min-h-11 items-center gap-3 rounded-xl border border-[var(--teal-light)] bg-[var(--teal-mist)] px-3.5 py-2 hover:border-[var(--teal)]/40 ${className ?? ''}`}
    >
      <Link to="/setup" className="flex min-w-0 flex-1 items-center gap-3">
        <SetupTicks statuses={setup.steps.filter((s) => s.group !== 'optional').map((s) => s.status)} />
        <span className="min-w-0 flex-1 truncate text-sm text-[var(--ink)]">
          <span className="font-medium">
            Step {stepNumber} of {setup.total}:
          </span>{' '}
          {setup.next?.title}
        </span>
        <span className="shrink-0 text-sm font-medium text-[var(--teal)]">Continue</span>
      </Link>
      {setup.canHide && (
        <button
          type="button"
          className="shrink-0 text-sm text-[var(--muted)] hover:underline"
          onClick={() => void setup.hide()}
        >
          Hide
        </button>
      )}
    </div>
  );
}
