import { useState, type ReactNode } from 'react';
import { Button } from '@/components/Button';
import { OVERRIDE_REASONS } from '@/domain/sports/overrides';
import { assessmentInputCls } from './AssessmentControls';
import { goalChoice, goalPill, goalPillPrimary } from './goalStyles';

export interface MoveOnBarProps {
  count: { met: number; total: number; all: boolean };
  /** Pre-op: targets, which never hold up the surgery. */
  preOp: boolean;
  nextName: string;
  /** Absent when this note cannot move the pathway on (signed, already moved, surgery still ahead, phase 4). */
  onMove?: (reason?: { reasonCode: string; note?: string }) => string | null;
  /** The move made in this note. */
  moved?: { text: string; why?: string; onUndo?: () => void };
  /** The next stage is well before its usual time (therapist only, never a block). */
  early?: string | null;
  /** The knee has reacted since the last move (therapist only, never a block). */
  reaction?: string | null;
  /** Test day and decision buttons. */
  children?: ReactNode;
}

/** Where the phase stands and the one way forward: Move on, or Move on anyway with a reason. */
export function MoveOnBar({ count, preOp, nextName, onMove, moved, early, reaction, children }: MoveOnBarProps) {
  const [asking, setAsking] = useState(false);
  const [other, setOther] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const needsReason = !preOp && !count.all;
  // The time matters once moving on is on the table: every goal met, or "Move on anyway" opened.
  const showEarly = Boolean(early && onMove && !preOp && (!needsReason || asking));

  function move(reason?: { reasonCode: string; note?: string }) {
    const err = onMove!(reason);
    setError(err ?? '');
    if (!err) { setAsking(false); setOther(false); setNote(''); }
  }

  return (
    <div data-testid="move-bar" className="mt-3 space-y-2">
      {moved && (
        <div role="status" data-testid="moved-line" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-[var(--teal-light)] px-4 py-3">
          <p className="min-w-0 flex-1 basis-56 text-sm text-[var(--ink)]"><b>{moved.text}</b>{moved.why && <span className="block text-caption text-[var(--muted)]">{moved.why}</span>}</p>
          {moved.onUndo && <Button type="button" data-testid="undo-move" className={goalPill} onClick={moved.onUndo}>Undo</Button>}
        </div>
      )}
      {(reaction || showEarly) && (
        <p role="status" data-testid="pace-note" className="rounded-xl bg-[var(--amber-light)] px-4 py-3 text-sm text-[var(--ink)]">
          {reaction}{reaction && showEarly ? ' ' : ''}{showEarly && <><b>Earlier than usual.</b> {early}</>}
        </p>
      )}
      {(count.total > 0 || onMove || children) && (
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-4 py-3 ${count.all ? 'bg-[var(--teal-light)]' : 'bg-[var(--teal-mist)]'}`}>
          <p data-testid="goals-count" className="min-w-0 flex-1 basis-56 text-sm text-[var(--ink)]">
            {count.all && onMove && !preOp
              ? <><b>Ready for {nextName}.</b> <span className="text-[var(--muted)]">All {count.total} goals met.</span></>
              : count.total > 0 && <b>{count.met} of {count.total} {preOp ? 'targets' : 'goals'} met.</b>}
          </p>
          {children}
          {onMove && (needsReason
            ? <Button type="button" data-testid="move-anyway" aria-expanded={asking} className={goalPill} onClick={() => { setAsking((v) => !v); setError(''); }}>Move on anyway</Button>
            : <Button type="button" data-testid="move-on" className={goalPillPrimary} onClick={() => move()}>{preOp ? `Surgery done: start ${nextName}` : 'Move on'}</Button>)}
        </div>
      )}
      {asking && needsReason && onMove && (
        <div data-testid="move-reasons" className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--paper)] px-4 py-3">
          <p className="text-sm font-semibold text-[var(--ink)]">Why move on to {nextName} now?</p>
          <div role="group" aria-label="Reason" className="flex flex-wrap gap-2">
            {OVERRIDE_REASONS.move_anyway.map((c) => (
              <Button
                key={c.code}
                type="button"
                {...(c.code === 'other' ? { 'aria-pressed': other } : {})}
                className={goalChoice(c.code === 'other' && other)}
                onClick={() => (c.code === 'other' ? setOther(true) : move({ reasonCode: c.code }))}
              >
                {c.label}
              </Button>
            ))}
          </div>
          {other && (
            <div className="flex flex-wrap gap-2">
              <input aria-label="Reason in your words" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={`${assessmentInputCls} !min-h-11 flex-1 basis-56`} />
              <Button type="button" data-testid="move-other" className={goalPillPrimary} onClick={() => move({ reasonCode: 'other', note })}>Move on</Button>
            </div>
          )}
          <p className="text-caption text-[var(--muted)]">Saved with the goals that still need work. You can undo it in this note.</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-[var(--rust-text)]">{error}</p>}
    </div>
  );
}
