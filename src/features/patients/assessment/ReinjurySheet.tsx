import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/Button';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { phaseDef } from '@/domain/sports/aclTemplate';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { restartPhases, startsNewPathway, type ReinjuryInput } from '@/domain/sports/reinjury';
import type { PhaseNumber, Side } from '@/domain/sports/types';
import { assessmentInputCls } from './AssessmentControls';

const chip = 'inline-flex min-h-11 items-center rounded-full border px-4 text-label font-medium';
const on = 'border-[var(--teal-mid)] bg-[var(--teal-mist)] text-[var(--teal-strong)]';
const off = 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]';

export type ReinjuryFields = Pick<ReinjuryInput, 'date' | 'side' | 'what' | 'newSurgery' | 'restartPhase'>;

function Choice<T extends string | number | boolean>({ label, options, value, onPick }: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | undefined;
  onPick: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-1 text-label font-medium text-[var(--muted)]">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Button key={String(o.value)} type="button" aria-pressed={value === o.value} className={`${chip} ${value === o.value ? on : off}`} onClick={() => onPick(o.value)}>
            {o.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** One short sheet for a re-injury: when, which knee, what happened, surgery or not, and where rehab starts again. */
export function ReinjurySheet({ pathway, today, onSubmit, onClose }: {
  pathway: PathwayRecord;
  today: string;
  /** Returns an error message to show, or null when it was saved. */
  onSubmit: (f: ReinjuryFields) => string | null;
  onClose: () => void;
}) {
  const ref = useDialogBehavior<HTMLDivElement>(true, onClose);
  const [date, setDate] = useState(today);
  const [side, setSide] = useState<Side>(pathway.side);
  const [what, setWhat] = useState('');
  const [newSurgery, setNewSurgery] = useState<boolean | undefined>(undefined);
  const [phase, setPhase] = useState<PhaseNumber | undefined>(undefined);
  const [error, setError] = useState('');
  const fresh = startsNewPathway(pathway, { side, newSurgery: newSurgery === true });

  function save() {
    if (newSurgery === undefined) { setError('Say whether new surgery is planned'); return; }
    const err = onSubmit({ date, side, what, newSurgery, ...(!fresh && phase !== undefined ? { restartPhase: phase } : {}) });
    if (err) setError(err);
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" data-testid="reinjury-sheet">
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Record re-injury" className="max-h-[92dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-semibold text-[var(--ink)]">Record re-injury</h3>
          <Button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-xl">×</Button>
        </div>
        <label className="block text-label font-medium text-[var(--muted)]">
          Date of the re-injury
          <input type="date" aria-label="Date of the re-injury" max={today} value={date} onChange={(e) => setDate(e.target.value)} className={`${assessmentInputCls} mt-1 !min-h-11`} />
        </label>
        <Choice label="Which knee" options={[{ value: 'R', label: 'Right' }, { value: 'L', label: 'Left' }] as const} value={side} onPick={setSide} />
        <label className="block text-label font-medium text-[var(--muted)]">
          What happened
          <input aria-label="What happened" maxLength={200} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="e.g. landed awkwardly, knee swelled the same evening" className={`${assessmentInputCls} mt-1 !min-h-11`} />
        </label>
        <Choice label="New surgery planned?" options={[{ value: false, label: 'No' }, { value: true, label: 'Yes' }]} value={newSurgery} onPick={setNewSurgery} />
        {newSurgery !== undefined && !fresh && (
          <Choice
            label="Start rehab again from"
            options={restartPhases(pathway).map((n) => ({ value: n, label: `${n} · ${phaseDef(pathway.kind, n).name}` }))}
            value={phase}
            onPick={setPhase}
          />
        )}
        {newSurgery !== undefined && fresh && (
          <p data-testid="reinjury-new-pathway" className="rounded-lg bg-[var(--teal-mist)] px-3 py-2 text-sm text-[var(--ink)]">
            A new pathway starts for the {side === 'R' ? 'right' : 'left'} knee{newSurgery ? ' at pre-op' : ' at phase 1'}; the current one is kept as history.
            {newSurgery ? ' Add the surgery date and graft with Edit when they are known.' : ''}
          </p>
        )}
        {error && <p role="alert" className="text-sm text-[var(--rust-text)]">{error}</p>}
        <div className="flex gap-2">
          <Button type="button" data-testid="reinjury-save" onClick={save} className={`${chip} border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white`}>Save re-injury</Button>
          <Button type="button" onClick={onClose} className={`${chip} ${off}`}>Cancel</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
