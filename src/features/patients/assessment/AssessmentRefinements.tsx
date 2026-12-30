import { readFm } from '@/domain/fm/fmPayload';
import {
  createContext,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Button } from '@/components/Button';
import { safetyParts } from '@/domain/assessment/sentences/safety';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { AssessmentSectionKey } from './useAssessmentEditor';

/* -------------------------------------------------------------------------- */
/* Part 1: Single-toast Undo after ✕ (6 s, sits above phone bottom bar)       */
/* -------------------------------------------------------------------------- */

const UNDO_TOAST_MS = 6000;

/** `verb` starts the toast text (default "Removed"; e.g. "Carried forward" for a one-tap copy that Undo reverses). */
export type NotifyRemoveFn = (label: string, undo: () => void, verb?: string) => void;

interface ActiveUndoToast {
  id: number;
  label: string;
  verb: string;
  undo: () => void;
}

const NOOP_NOTIFY_REMOVE: NotifyRemoveFn = () => {};

const AssessmentUndoContext = createContext<NotifyRemoveFn>(NOOP_NOTIFY_REMOVE);

export function useUndoRemove(): NotifyRemoveFn {
  return useContext(AssessmentUndoContext);
}

/**
 * Provides one shared Undo toast across all assessment sections.
 * A new removal replaces any visible toast (the earlier removal stays removed).
 */
export function AssessmentUndoProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ActiveUndoToast | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextIdRef = useRef(1);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const notifyRemove = useCallback<NotifyRemoveFn>(
    (label, undo, verb = 'Removed') => {
      clearTimer();
      const id = nextIdRef.current++;
      const cleanLabel = label.trim() || 'item';
      setToast({ id, label: cleanLabel, verb, undo });
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setToast((cur) => (cur && cur.id === id ? null : cur));
      }, UNDO_TOAST_MS);
    },
    [clearTimer],
  );

  const handleUndo = useCallback(() => {
    if (!toast) return;
    clearTimer();
    const fn = toast.undo;
    setToast(null);
    fn();
  }, [toast, clearTimer]);

  return (
    <AssessmentUndoContext.Provider value={notifyRemove}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="undo-toast"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--ink)] px-3.5 py-2 text-xs font-medium text-[var(--surface)] shadow-lg tab:bottom-6"
        >
          <span className="truncate">{toast.verb} {toast.label}</span>
          <span aria-hidden="true" className="opacity-60">
            ·
          </span>
          <Button
            type="button"
            onClick={handleUndo}
            className="shrink-0 font-semibold text-[var(--teal-light)] underline-offset-2 hover:underline"
          >
            Undo
          </Button>
        </div>
      )}
    </AssessmentUndoContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/* Part 3: Soft reminder confirmation sheet at Complete (never blocking)      */
/* -------------------------------------------------------------------------- */

export interface CompleteReminderItem {
  key: string;
  label: string;
  section: AssessmentSectionKey;
  tone: 'concern' | 'neutral';
}

export interface CompleteReminderSummaries {
  objective: string;
  intervention: string;
}

export function getCompleteReminders(
  payload: AssessmentPayloadV14,
  summaries: CompleteReminderSummaries,
): CompleteReminderItem[] {
  const items: CompleteReminderItem[] = [];

  const redFlags = payload.screening.redFlags ?? {};
  const redFlagYesCount = Object.values(redFlags).filter((v) => v === 'Yes').length;
  if (redFlagYesCount > 0) {
    items.push({
      key: 'red-flags',
      label: `${redFlagYesCount} red flag${redFlagYesCount > 1 ? 's' : ''} marked Yes in Safety`,
      section: 'safety',
      tone: 'concern',
    });
  }

  const safetyScreened = Boolean(
    payload.statements?.noRedFlagsReviewed ||
      payload.screening.redFlagBulkNegative ||
      Object.keys(redFlags).length > 0,
  );
  // One answer is not a screening: remind while any red flag that applies is open. Notes completed before that rule keep theirs.
  const open = payload.screening.redFlagScope ? safetyParts(payload, 'fold') : null;
  const partly = open !== null && open.answered > 0 && open.unansweredShort.length > 0;
  if (open ? open.unansweredShort.length > 0 : !safetyScreened) {
    items.push({
      key: 'safety',
      label: partly
        ? `${open.unansweredShort.length} of ${open.applicable} red flags not answered`
        : 'Safety not screened',
      section: 'safety',
      tone: 'neutral',
    });
  }

  // A check-up note records no diagnosis by design.
  if (!payload.checkup && !payload.impression?.workingDiagnosis?.trim()) {
    items.push({
      key: 'diagnosis',
      label: 'No working diagnosis',
      section: 'impression',
      tone: 'neutral',
    });
  }

  const hasGoal = Boolean(payload.plan.goals?.some((g) => g.description?.trim()));
  if (!hasGoal) {
    items.push({
      key: 'goal',
      label: 'No goal set',
      section: 'plan',
      tone: 'neutral',
    });
  }

  const hasTreatment = Boolean(
    summaries.intervention ||
      payload.treatment.interventionDosage?.length ||
      readFm(payload)?.cells?.some((c) => c.treated && c.grade),
  );
  if (!hasTreatment) {
    items.push({
      key: 'treatment',
      label: 'No treatment recorded',
      section: 'intervention',
      tone: 'neutral',
    });
  }

  const hasObjective = Boolean(
    summaries.objective ||
      payload.statements?.screenedNoOtherDeficits ||
      payload.notes?.objective?.trim(),
  );
  if (!hasObjective) {
    items.push({
      key: 'objective',
      label: 'Objective empty',
      section: 'objective',
      tone: 'neutral',
    });
  }

  // FM: graded points but nothing marked treated (a soft nudge, never blocking).
  const fmCells = readFm(payload)?.cells ?? [];
  if (fmCells.some((c) => c.grade) && !fmCells.some((c) => c.treated)) {
    items.push({
      key: 'fm-treated',
      label: 'FM: points graded, none marked treated',
      section: 'intervention',
      tone: 'neutral',
    });
  }

  return items;
}

export function CompleteReminderSheet({
  open,
  items,
  busy,
  onJump,
  onCompleteAnyway,
  onClose,
}: {
  open: boolean;
  items: readonly CompleteReminderItem[];
  busy: boolean;
  onJump: (section: AssessmentSectionKey) => void;
  onCompleteAnyway: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 tab:items-center tab:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Review before completing"
      data-testid="complete-reminder-sheet"
    >
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl tab:rounded-2xl">
        <h2 className="font-display text-base font-semibold text-[var(--ink)]">
          Before completing
        </h2>
        <p className="mt-1 text-xs text-[var(--muted)]">
          Nothing here stops you completing — tap any item to jump to that section, or complete now.
        </p>

        <ul className="mt-3.5 space-y-2">
          {items.map((item) => (
            <li key={item.key}>
              <Button
                type="button"
                data-tone={item.tone === 'concern' ? 'concern' : undefined}
                onClick={() => {
                  onClose();
                  onJump(item.section);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                  item.tone === 'concern'
                    ? 'border-[var(--rust)]/40 bg-[var(--rust-light)] font-semibold text-[var(--rust-text)] hover:border-[var(--rust)]'
                    : 'border-[var(--border)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]'
                }`}
              >
                <span>{item.label}</span>
                <span aria-hidden="true" className="shrink-0 opacity-75">
                  →
                </span>
              </Button>
            </li>
          ))}
        </ul>

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)] disabled:opacity-50"
          >
            Go back
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={onCompleteAnyway}
            className="rounded-lg bg-[var(--teal)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--teal-strong)] disabled:opacity-50"
          >
            Complete anyway
          </Button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Part 5: Enter / Shift+Enter navigation across numeric inputs               */
/* -------------------------------------------------------------------------- */

const NUMBER_FIELD_SELECTOR =
  'input[type="number"]:not(:disabled):not([readonly]), input[inputmode="numeric"]:not(:disabled):not([readonly])';

/**
 * Moves focus on Enter (forward) and Shift+Enter (backward) between numeric inputs
 * in reading order inside the nearest `[data-number-nav-root]` (or current container).
 * Textareas and non-numeric inputs are untouched.
 */
export function handleNumberEnterNav(e: ReactKeyboardEvent<HTMLElement>): void {
  if (e.key !== 'Enter' || e.defaultPrevented) return;
  const target = e.target;
  if (!(target instanceof HTMLInputElement)) return;
  const isNumericInput =
    target.type === 'number' || target.getAttribute('inputmode') === 'numeric';
  if (!isNumericInput || target.disabled || target.readOnly) return;

  const root =
    (e.currentTarget.closest('[data-number-nav-root]') as HTMLElement | null) ?? e.currentTarget;
  const candidates = Array.from(
    root.querySelectorAll<HTMLInputElement>(NUMBER_FIELD_SELECTOR),
  ).filter((el) => !el.disabled && !el.readOnly && el.tabIndex !== -1);

  const idx = candidates.indexOf(target);
  if (idx < 0) return;

  e.preventDefault();
  const nextIdx = e.shiftKey ? idx - 1 : idx + 1;
  const next = candidates[nextIdx];
  if (next) {
    next.focus();
    try {
      next.select?.();
    } catch {
      // ignore selection errors on numeric inputs
    }
  }
}
