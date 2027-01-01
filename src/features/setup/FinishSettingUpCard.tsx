import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { openHelp } from '@/components/help';
import { btnPrimary, btnSecondary, pillSmAccent, pillSmNeutral } from '@/components/ui';
import type { SetupSheetId, SetupStep } from '@/domain/setupGuide';
import type { UUID } from '@/domain/types';
import { SetupActionSheet } from './SetupActionSheet';
import { useSetupProgress } from './useSetupProgress';

/**
 * Unified "Finish setting up" card on Workspace (admins only, F1).
 * Replaces both FirstRunCards and the Workspace SetupProgressBar.
 * - Header: "Finish setting up", "N of M done" + progress bar, and Hide (reopen from AccountMenu).
 * - Shows "You're all set" with a tick for the rest of the clinic-local day all items finish, then disappears for good.
 */
export function FinishSettingUpCard({
  clinicId,
  isAdmin,
  onOpenSheet,
}: {
  clinicId: UUID;
  isAdmin: boolean;
  /** Optional override for tests; defaults to opening the built-in focused SetupActionSheet (F2). */
  onOpenSheet?: (sheet: SetupSheetId) => void;
}) {
  const setup = useSetupProgress(clinicId);
  const [activeSheet, setActiveSheet] = useState<SetupSheetId | null>(null);
  if (!isAdmin || !setup || setup.cardMode === 'hidden') return null;

  const openSheet = onOpenSheet ?? setActiveSheet;

  if (setup.cardMode === 'all-set') {
    return (
      <section
        data-testid="finish-setting-up-all-set"
        aria-label="Setup complete"
        className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--moss)]/30 bg-[var(--teal-mist)] px-4 py-3.5"
      >
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--moss)] text-sm font-bold text-white"
          >
            ✓
          </span>
          <div>
            <p className="text-sm font-semibold text-[var(--ink)]">You&apos;re all set</p>
            <p className="text-xs text-[var(--muted)]">
              Everything on your setup list is done. You can change any setting from Clinic settings.
            </p>
          </div>
        </div>
        <button
          type="button"
          className="shrink-0 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] hover:underline"
          onClick={() => void setup.hide()}
        >
          Hide
        </button>
      </section>
    );
  }

  const cardSteps = setup.steps.filter((s) => s.group !== 'optional');
  const pct = setup.total > 0 ? Math.round((setup.done / setup.total) * 100) : 0;

  return (
    <section
      data-testid="finish-setting-up-card"
      aria-label="Finish setting up"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold text-[var(--ink)]">Finish setting up</h2>
        <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
          <span data-testid="finish-setting-up-count" className="font-num font-medium tabular-nums">
            {setup.done} of {setup.total} done
          </span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className="font-medium text-[var(--teal)] hover:underline"
            onClick={() => void setup.hide()}
          >
            Hide
          </button>
        </div>
      </div>

      <div
        role="progressbar"
        aria-valuenow={setup.done}
        aria-valuemin={0}
        aria-valuemax={setup.total}
        aria-label={`${setup.done} of ${setup.total} setup items done`}
        className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--paper)]"
      >
        <div
          className="h-full rounded-full bg-[var(--moss)] transition-[width] duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ol className="mt-3 divide-y divide-[var(--border)]/70">
        {cardSteps.map((step) => {
          const done = step.status === 'done';
          const isNext = step.status === 'next';
          return (
            <li
              key={step.id}
              data-testid={`setup-item-${step.id}`}
              className="flex flex-wrap items-center gap-3 py-2.5 first:pt-1 last:pb-1"
            >
              <span
                aria-hidden="true"
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  done
                    ? 'bg-[var(--moss)] text-white'
                    : isNext
                      ? 'border-2 border-[var(--teal)] bg-[var(--surface)] text-[var(--teal)]'
                      : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                }`}
              >
                {done ? '✓' : isNext ? '1' : ''}
              </span>
              <div className="min-w-0 flex-1">
                <p
                  className={`text-sm font-medium ${
                    done ? 'text-[var(--muted)] line-through' : 'text-[var(--ink)]'
                  }`}
                >
                  {step.title}
                </p>
                {!done && <p className="text-xs text-[var(--muted)]">{step.why}</p>}
              </div>
              {!done && <CardStepAction step={step} primary={isNext} onOpenSheet={openSheet} />}
            </li>
          );
        })}
      </ol>

      <p className="mt-3 border-t border-[var(--border)]/60 pt-2.5 text-xs text-[var(--muted)]">
        Each item ticks itself when done. Hidden? Reopen it from the account menu.
      </p>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm text-[var(--ink)]">
          <span className="font-medium">Need help setting up?</span> <span className="text-[var(--muted)]">We can do it with you on a call.</span>
        </p>
        <span className="flex gap-2">
          <button type="button" className={pillSmAccent} onClick={() => openHelp('call')}>
            Ask for a call
          </button>
          <button type="button" className={pillSmNeutral} onClick={() => openHelp()}>
            Guides
          </button>
        </span>
      </div>

      {activeSheet && (
        <SetupActionSheet
          sheet={activeSheet}
          onClose={() => setActiveSheet(null)}
          onDone={(id) => void setup.setManualDone(id, true)}
        />
      )}
    </section>
  );
}

function CardStepAction({
  step,
  primary,
  onOpenSheet,
}: {
  step: SetupStep;
  primary: boolean;
  onOpenSheet?: (sheet: SetupSheetId) => void;
}) {
  const cls = `${primary ? btnPrimary : btnSecondary} min-h-9 shrink-0 px-3 text-xs`;
  const label = step.action ?? 'Open';

  if (step.sheet && onOpenSheet) {
    return (
      <button type="button" className={cls} onClick={() => onOpenSheet(step.sheet!)}>
        {label}
      </button>
    );
  }
  if (step.link?.kind === 'new-visit') {
    return (
      <Link to="/visits/new" search={{ from: '/workspace', fromSetup: true }} className={cls}>
        {label}
      </Link>
    );
  }
  if (step.link?.kind === 'team') {
    return (
      <Link to="/team" search={{ tab: step.link.tab, fromSetup: true }} className={cls}>
        {label}
      </Link>
    );
  }
  if (step.link?.kind === 'settings') {
    return (
      <Link
        to="/settings"
        search={{
          tab: step.link.tab,
          card: step.link.card,
          fromSetup: true,
        }}
        className={cls}
      >
        {label}
      </Link>
    );
  }
  return null;
}
