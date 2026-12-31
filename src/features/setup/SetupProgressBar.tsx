import { Link } from '@tanstack/react-router';
import { isCountedStep } from '@/domain/setupGuide';
import { useSetupProgress } from './useSetupProgress';
import { SetupTicks } from './SetupTicks';

/** The pinned "N of M done" setup bar on Settings and the account menu. Shows while
 *  setup still has open items (see `isSetupNudgeVisible`); links to the full list at /setup. */
export function SetupProgressBar({
  clinicId,
  className,
}: {
  clinicId: string;
  className?: string;
}) {
  const setup = useSetupProgress(clinicId);
  if (!setup?.nudgeVisible) return null;
  return (
    <div
      className={`flex min-h-11 items-center gap-3 rounded-xl border border-[var(--teal-light)] bg-[var(--teal-mist)] px-3.5 py-2 hover:border-[var(--teal)]/40 ${className ?? ''}`}
    >
      <Link to="/setup" className="flex min-w-0 flex-1 items-center gap-3">
        <SetupTicks statuses={setup.steps.filter(isCountedStep).map((s) => s.status)} />
        <span className="min-w-0 flex-1 truncate text-sm text-[var(--ink)]">
          <span className="font-num font-medium tabular-nums">
            {setup.done} of {setup.total} done:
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
