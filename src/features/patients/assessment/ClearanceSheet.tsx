import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/Button';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { CLEARANCE_LEVELS, CLEARANCE_OUTCOMES, CLEAR_ANYWAY_REASONS } from '@/domain/sports/clearance';
import type { ClearanceLevel, ClearanceOutcome, ClearanceRecord } from '@/domain/sports/types';
import { assessmentInputCls } from './AssessmentControls';

const chip = 'inline-flex min-h-11 items-center rounded-full border px-4 text-label font-medium';
const on = 'border-[var(--teal-mid)] bg-[var(--teal-mist)] text-[var(--teal-strong)]';
const off = 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]';

export interface ClearanceFields {
  outcome: ClearanceOutcome;
  level?: ClearanceLevel;
  limits?: string;
  reviewOn?: string;
  note?: string;
  /** Why the athlete is cleared with goals not met. */
  reasonCode?: string;
  reason?: string;
}

/** The return-to-sport decision: cleared, cleared with limits or not yet, with the level, limits and a review date. */
export function ClearanceSheet({ existing, goals, canTakeBack = false, today, onSubmit, onClose }: {
  /** The saved clearance when editing one. */
  existing?: ClearanceRecord;
  /** The goals that decide it: how many there are and how many are met. */
  goals?: { met: number; total: number };
  /** The clearance was made in this note, so it can still become "Not yet". */
  canTakeBack?: boolean;
  today: string;
  /** Returns an error message to show, or null when it was saved. */
  onSubmit: (f: ClearanceFields) => string | null;
  onClose: () => void;
}) {
  const ref = useDialogBehavior<HTMLDivElement>(true, onClose);
  const editing = Boolean(existing && existing.outcome !== 'not_yet');
  const [outcome, setOutcome] = useState<ClearanceOutcome | ''>(existing?.outcome ?? '');
  const [level, setLevel] = useState<ClearanceLevel | ''>(existing?.level ?? '');
  const [limits, setLimits] = useState(existing?.limits ?? '');
  const [reviewOn, setReviewOn] = useState(existing?.reviewOn ?? '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [reasonCode, setReasonCode] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const open = goals && !editing ? goals.total - goals.met : 0;
  const cleared = outcome === 'cleared' || outcome === 'cleared_with_limits';
  function save() {
    if (!outcome) { setError('Pick a decision'); return; }
    const err = onSubmit({
      outcome,
      ...(cleared && level ? { level } : {}),
      ...(outcome === 'cleared_with_limits' ? { limits } : {}),
      ...(reviewOn ? { reviewOn } : {}),
      ...(outcome === 'not_yet' ? { note } : {}),
      ...(cleared && open > 0 && reasonCode ? { reasonCode, ...(reasonCode === 'other' ? { reason } : {}) } : {}),
    });
    if (err) setError(err);
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" data-testid="clearance-sheet">
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Return-to-sport decision" className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold text-[var(--ink)]">{editing ? 'Edit clearance' : 'Return-to-sport decision'}</h3>
            {goals && !editing && goals.total > 0 && <p className="text-sm text-[var(--muted)]">{goals.met} of {goals.total} goals met</p>}
          </div>
          <Button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-xl">×</Button>
        </div>

        <div role="group" aria-label="Decision" className="flex flex-wrap gap-2">
          {CLEARANCE_OUTCOMES.filter((o) => !(editing && !canTakeBack && o.outcome === 'not_yet')).map((o) => (
            <Button key={o.outcome} type="button" aria-pressed={outcome === o.outcome} data-testid={`clearance-${o.outcome}`} onClick={() => { setOutcome(o.outcome); setError(''); }} className={`${chip} ${outcome === o.outcome ? on : off}`}>
              {o.label}
            </Button>
          ))}
        </div>

        {cleared && (
          <div role="group" aria-label="Level" className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Level</p>
            <div className="flex flex-wrap gap-2">
              {CLEARANCE_LEVELS.map((l) => (
                <Button key={l.level} type="button" aria-pressed={level === l.level} data-testid={`clearance-level-${l.level}`} onClick={() => setLevel(l.level)} className={`${chip} ${level === l.level ? on : off}`}>
                  {l.label}
                </Button>
              ))}
            </div>
          </div>
        )}

        {cleared && open > 0 && goals && (
          <div data-testid="clearance-reasons" className="space-y-2 rounded-xl bg-[var(--amber-light)] px-3 py-3">
            <p className="text-sm font-semibold text-[var(--ink)]">{open} of {goals.total} goals are not met. Why clear now?</p>
            <div role="group" aria-label="Reason" className="flex flex-wrap gap-2">
              {CLEAR_ANYWAY_REASONS.map((r) => (
                <Button key={r.code} type="button" aria-pressed={reasonCode === r.code} onClick={() => { setReasonCode(r.code); setError(''); }} className={`${chip} ${reasonCode === r.code ? on : off}`}>
                  {r.label}
                </Button>
              ))}
            </div>
            {reasonCode === 'other' && (
              <input aria-label="Reason in your words" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={`${assessmentInputCls} !min-h-11`} />
            )}
            <p className="text-caption text-[var(--muted)]">Saved with the decision and printed on the report.</p>
          </div>
        )}

        {outcome === 'cleared_with_limits' && (
          <label className="block text-xs text-[var(--muted)]">
            What the athlete may not do yet
            <input aria-label="Limits" maxLength={200} value={limits} onChange={(e) => setLimits(e.target.value)} placeholder="e.g. no contact until 20 Apr" className={`${assessmentInputCls} !min-h-11`} />
          </label>
        )}
        {outcome === 'not_yet' && (
          <label className="block text-xs text-[var(--muted)]">
            Next step (optional with a date)
            <input aria-label="Next step" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. re-test hops on 20 Dec" className={`${assessmentInputCls} !min-h-11`} />
          </label>
        )}
        {outcome && (
          <label className="block text-xs text-[var(--muted)]">
            {outcome === 'not_yet' ? 'Test again on' : 'Review limits or decision on (optional)'}
            <input type="date" aria-label="Review date" min={today} value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} className={`${assessmentInputCls} !min-h-11`} />
          </label>
        )}

        {error && <p role="alert" className="text-sm text-[var(--rust-text)]">{error}</p>}
        <div className="flex gap-2">
          <Button type="button" data-testid="clearance-save" onClick={save} className={`${chip} border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white`}>
            {editing && cleared ? 'Save changes' : outcome === 'not_yet' ? 'Save decision' : 'Confirm clearance'}
          </Button>
          <Button type="button" onClick={onClose} className={`${chip} ${off}`}>Cancel</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
