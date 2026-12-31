import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/Button';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { formatDateDMY } from '@/domain/fiscalYear';
import type { EpisodeNote } from '@/domain/sports/episode';
import type { PathwayRecord } from '@/domain/sports/pathway';
import {
  buildTimeline, MILESTONE_KINDS, MILESTONE_LABELS, milestoneEarlyNote, removeMilestone, setMilestone, timeInPhases,
  timeToReturnWeeks,
} from '@/domain/sports/timeline';
import { phaseDef } from '@/domain/sports/aclTemplate';
import type { MilestoneKind, PhaseNumber } from '@/domain/sports/types';
import { pillSmDanger } from '@/components/ui';
import { assessmentInputCls } from './AssessmentControls';

const chip = 'inline-flex min-h-11 items-center rounded-full border px-4 text-label font-medium';
const DOT: Record<string, string> = {
  surgery: 'bg-[var(--ink)]', phase: 'bg-[var(--teal-mid)]', step_back: 'bg-[var(--amber-strong)]', flare: 'bg-[var(--amber-strong)]',
  override: 'bg-[var(--amber-strong)]', status: 'bg-[var(--muted)]', limit: 'bg-[var(--amber-strong)]', joined: 'bg-[var(--muted)]', clearance: 'bg-[var(--teal-mid)]',
  reinjury: 'bg-[var(--rust)]', milestone: 'bg-[var(--teal-mid)]', questionnaire: 'bg-[var(--muted)]',
};

export interface TimelineSheetProps {
  pathway: PathwayRecord;
  episode: readonly EpisodeNote[];
  today: string;
  readOnly: boolean;
  /** Replaces the pathway on the note (milestones are the only thing this sheet writes). */
  onChangePathway: (next: PathwayRecord) => void;
  onClose: () => void;
}

/** The pathway timeline: time in each phase, dated milestones the physio records, and everything that happened in order. */
export function TimelineSheet({ pathway, episode, today, readOnly, onChangePathway, onClose }: TimelineSheetProps) {
  const ref = useDialogBehavior<HTMLDivElement>(true, onClose);
  const [adding, setAdding] = useState<MilestoneKind | null>(null);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const entries = buildTimeline(pathway, episode);
  const { spans, daysByPhase } = timeInPhases(pathway, today);
  const toReturn = timeToReturnWeeks(pathway);
  const recorded = new Map((pathway.milestones ?? []).map((m) => [m.kind, m]));
  const early = adding ? milestoneEarlyNote(adding, pathway.surgeryDate, date) : null;
  const phases = (Object.keys(daysByPhase) as unknown as string[]).map(Number).sort((a, b) => a - b) as PhaseNumber[];

  function startAdding(kind: MilestoneKind) {
    const m = recorded.get(kind);
    setAdding(kind);
    setDate(m?.date ?? today);
    setNote(m?.note ?? '');
    setError('');
  }
  function save() {
    if (!adding) return;
    const r = setMilestone(pathway, adding, date, today, note);
    if (!r.ok) { setError(r.error); return; }
    onChangePathway(r.pathway);
    setAdding(null);
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" data-testid="timeline-sheet">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Pathway timeline"
        className="max-h-[92dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-semibold text-[var(--ink)]">Timeline</h3>
          <Button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-xl">×</Button>
        </div>

        <section aria-label="Time in each phase" data-testid="timeline-phases">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Time in each phase</h4>
          <ul className="mt-1 space-y-0.5 text-sm">
            {phases.map((p) => (
              <li key={p} className="flex justify-between gap-2">
                <span>Phase {p} · {phaseDef(pathway.kind, p).name}</span>
                <span className="tabular-nums text-[var(--muted)]">{daysByPhase[p]! >= 14 ? `${Math.round(daysByPhase[p]! / 7)} weeks` : `${daysByPhase[p]} days`}</span>
              </li>
            ))}
          </ul>
          {spans.length > phases.length && <p className="mt-1 text-xs text-[var(--muted)]">A phase visited twice is added up.</p>}
        </section>

        <section aria-label="Milestones" data-testid="timeline-milestones" className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Milestones</h4>
          {toReturn !== null && <p data-testid="time-to-return" className="text-sm font-medium">Time to return to sport: {toReturn} weeks after surgery</p>}
          <ul className="space-y-1">
            {MILESTONE_KINDS.map((k) => {
              const m = recorded.get(k);
              return (
                <li key={k} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <span className="font-medium">{MILESTONE_LABELS[k]}</span>
                    {m ? <span className="text-[var(--muted)]"> · {formatDateDMY(m.date)}{m.note ? ` · ${m.note}` : ''}</span> : <span className="text-[var(--muted)]"> · not yet</span>}
                  </span>
                  {!readOnly && (
                    <span className="flex gap-1">
                      <Button type="button" data-testid={`milestone-${k}`} onClick={() => startAdding(k)} className={`${chip} border-[var(--border)]`}>{m ? 'Change' : 'Record'}</Button>
                      {m && (
                        <Button type="button" aria-label={`Remove ${MILESTONE_LABELS[k]}`} onClick={() => onChangePathway(removeMilestone(pathway, k))} className={`${pillSmDanger} min-h-11`}>Remove</Button>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {adding && (
            <div data-testid="milestone-form" className="space-y-2 rounded-lg border border-[var(--border)] p-3">
              <p className="text-sm font-semibold">{MILESTONE_LABELS[adding]}</p>
              <label className="block text-xs text-[var(--muted)]">
                Date
                <input type="date" aria-label="Milestone date" max={today} value={date} onChange={(e) => setDate(e.target.value)} className={`${assessmentInputCls} !min-h-11`} />
              </label>
              <label className="block text-xs text-[var(--muted)]">
                Note (optional)
                <input aria-label="Milestone note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={`${assessmentInputCls} !min-h-11`} />
              </label>
              {early && <p data-testid="milestone-early" className="text-sm text-[var(--amber-strong)]">{early} This is only a note; criteria decide.</p>}
              {error && <p role="alert" className="text-xs text-[var(--rust-text)]">{error}</p>}
              <div className="flex gap-2">
                <Button type="button" data-testid="milestone-save" onClick={save} className={`${chip} border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white`}>Save</Button>
                <Button type="button" onClick={() => setAdding(null)} className={`${chip} border-[var(--border)]`}>Cancel</Button>
              </div>
            </div>
          )}
        </section>

        <section aria-label="Everything that happened" data-testid="timeline-list">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">What happened</h4>
          <ol className="mt-1 space-y-2">
            {[...entries].reverse().map((e, i) => (
              <li key={`${e.date}-${e.kind}-${i}`} className="flex gap-3 text-sm">
                <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[e.kind]}`} />
                <span className="min-w-0">
                  <span className="font-medium">{e.label}</span>
                  <span className="text-[var(--muted)]"> · {e.approximate ? '~' : ''}{formatDateDMY(e.date)}{e.weeks !== null ? ` · wk ${e.weeks}` : ''}</span>
                  {e.detail && <span className="block text-xs text-[var(--muted)]">{e.detail}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>,
    document.body,
  );
}
