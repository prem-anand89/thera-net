import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/Button';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { normalizeExerciseName } from '@/domain/assessment/exerciseName';
import { formatDateDM } from '@/domain/fiscalYear';
import { doseText, lastTime, sameAgain, type ExerciseDay, type SessionExercise, type UsualExercise } from '@/domain/sessionExercises';
import { needsWork, type GoalRow } from '@/domain/sports/goals';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { exerciseCues, goalExercises, phaseExercises, RUN_LEVELS, type RunPlan, type SetExercise } from '@/domain/sports/treatmentSets';
import { goalPill, goalPillPrimary } from './assessment/goalStyles';

/** Whether this therapist keeps our suggestions folded away (this device). */
const hideKey = (therapistId: string) => `theranet:acl-suggestions-hidden:${therapistId}`;
function readHidden(therapistId: string): boolean {
  try { return localStorage.getItem(hideKey(therapistId)) === '1'; } catch { return false; }
}
function saveHidden(therapistId: string, hidden: boolean) {
  try {
    if (hidden) localStorage.setItem(hideKey(therapistId), '1');
    else localStorage.removeItem(hideKey(therapistId));
  } catch { /* private mode: it lasts for this visit only */ }
}

interface Option { id: string; exercise: SessionExercise; dose: string; note?: string }

/**
 * Several exercises added at once: what this therapist usually does in the phase, then our suggestions by goal, which can be
 * folded away. A dose this patient already had always wins. Cautions are shown beside an exercise and never stop it.
 */
export function ExercisePicker({ pathway, phaseName, goals, focus, today, list, history, usual, run, therapistId, onAdd, onClose }: {
  pathway: PathwayRecord;
  phaseName: string;
  goals: readonly GoalRow[];
  /** Opened from this goal: its exercises show even when suggestions are folded. */
  focus: string | null;
  today: string;
  /** What is on today's list already. */
  list: readonly SessionExercise[];
  history: readonly ExerciseDay[];
  /** Undefined while loading. */
  usual: readonly UsualExercise[] | undefined;
  run: RunPlan | null;
  therapistId: string;
  onAdd: (list: SessionExercise[]) => void;
  onClose: () => void;
}) {
  const ref = useDialogBehavior<HTMLDivElement>(true, onClose);
  const focusRef = useRef<HTMLElement>(null);
  const [hidden, setHidden] = useState(() => readHidden(therapistId));
  const [picked, setPicked] = useState<ReadonlyMap<string, SessionExercise>>(new Map());
  const [allLevels, setAllLevels] = useState(false);
  useEffect(() => focusRef.current?.scrollIntoView?.({ block: 'start' }), []);

  const onToday = new Set(list.map((e) => normalizeExerciseName(e.name)));

  /** This patient's own last dose, else the one offered. */
  function option(from: SessionExercise, offered: string, note?: string): Option {
    const last = lastTime(from, history);
    const id = normalizeExerciseName(from.name);
    if (last) return { id, exercise: sameAgain(last.exercise), dose: `This patient, ${formatDateDM(last.date)}: ${doseText(last.exercise) || 'no dose'}`, ...(note ? { note } : {}) };
    return { id, exercise: from, dose: offered, ...(note ? { note } : {}) };
  }
  const suggested = (x: SetExercise): Option => {
    const { key: _k, note, legs, ...dose } = x;
    void _k;
    const e: SessionExercise = { ...dose, ...(legs ? { side: legs === 'one' ? pathway.side : 'Both' } : {}) };
    // Looked up by name alone, so a dose recorded with another side still counts as this patient's.
    const last = lastTime({ name: x.name }, history);
    return last ? option(last.exercise, '', note) : option(e, doseText(e), note);
  };
  const mine = (u: UsualExercise): Option => {
    const { times, ...dose } = u;
    const known = lastTime({ name: u.name }, history);
    const single = /^(single|one)[\s-]*leg/i.test(u.name);
    return known ? option(known.exercise, '') : option({ ...dose, ...(single ? { side: pathway.side } : {}) }, `${doseText(dose) || 'No dose yet'} · used ${times} ${times === 1 ? 'time' : 'times'}`);
  };

  const open = [...goals.filter((g) => !g.earlier), ...goals.filter((g) => g.earlier)].filter((g) => needsWork(g) || g.gateId === focus).map((g) => ({ goal: g, items: goalExercises(g.gateId, pathway.phase).map(suggested) })).filter((g) => g.items.length);
  const shownGoals = open.filter((g) => !hidden || g.goal.gateId === focus);
  const underGoals = new Set(open.flatMap((g) => g.items.map((i) => i.id)));
  const also = phaseExercises(pathway.phase).map(suggested).filter((o) => !underGoals.has(o.id));

  const toggle = (o: Option) => setPicked((prev) => {
    const next = new Map(prev);
    if (!next.delete(o.id)) next.set(o.id, o.exercise);
    return next;
  });
  const rows = (options: readonly Option[]) => (
    <ul className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)]">
      {options.map((o) => {
        const already = onToday.has(o.id);
        return (
          <li key={o.id}>
            <label className={`grid grid-cols-[20px_minmax(0,1fr)] items-start gap-x-3 px-3 py-2.5 ${already ? 'opacity-60' : 'cursor-pointer hover:bg-[var(--paper)]'}`}>
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--teal)]" aria-label={o.exercise.name} disabled={already} checked={already || picked.has(o.id)} onChange={() => toggle(o)} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--ink)]">{o.exercise.name}</span>
                <span className="block text-label tabular-nums text-[var(--muted)]">{already ? 'On today’s list' : [o.dose, o.note].filter(Boolean).join(' · ')}</span>
                {exerciseCues(o.exercise.name, pathway, today).map((c) => <Cue key={c} text={c} />)}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
  const h3 = 'text-base font-semibold text-[var(--ink)]';
  const h4 = 'text-sm font-semibold text-[var(--ink)]';
  const level = (n: number): Option => {
    const x = RUN_LEVELS.find((l) => l.level === n)!.exercise;
    return { id: normalizeExerciseName(x.name), exercise: x, dose: doseText(x) };
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" data-testid="exercise-picker">
      <div ref={ref} role="dialog" aria-modal="true" aria-label={`Exercises for ${phaseName}`} className="flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-2xl bg-[var(--surface)] sm:rounded-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2">
          <h2 className="text-lg font-semibold text-[var(--ink)]">Exercises for {phaseName}</h2>
          <Button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-xl">×</Button>
        </div>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-4">
          <section aria-label="Your usual in this phase" className="space-y-2">
            <h3 className={h3}>Your usual in this phase</h3>
            {usual === undefined ? <p className="text-label text-[var(--muted)]">Loading…</p>
              : usual.length ? rows(usual.map(mine))
              : <p className="text-label text-[var(--muted)]">Exercises from your own notes in this phase will show here, most used first.</p>}
          </section>

          {run && (
            <section aria-label="Return to running" className="space-y-2">
              <h3 className={h3}>Return to running</h3>
              {run.open && (
                <>
                  <p className="text-label text-[var(--muted)]">{run.why}. Every other day at most.</p>
                  {rows(allLevels ? RUN_LEVELS.map((l) => level(l.level)) : [level(run.level)])}
                  <Button type="button" aria-expanded={allLevels} className={goalPill} onClick={() => setAllLevels((v) => !v)}>{allLevels ? 'Suggested level only' : 'All levels'}</Button>
                </>
              )}
              {run.notes.map((n) => <Cue key={n} text={n} />)}
            </section>
          )}

          <section aria-label="Suggestions" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={h3}>Suggestions</h3>
              <Button type="button" aria-expanded={!hidden} className={goalPill} onClick={() => { saveHidden(therapistId, !hidden); setHidden(!hidden); }}>
                {hidden ? 'Show suggestions' : 'Hide suggestions'}
              </Button>
            </div>
            {shownGoals.map(({ goal, items }) => (
              <section key={goal.gateId} ref={goal.gateId === focus ? focusRef : undefined} aria-label={goal.label} className="scroll-mt-2 space-y-1.5">
                <h4 className={h4}>{goal.label}{goal.value && <span className="ml-1.5 font-normal tabular-nums text-[var(--muted)]">now {goal.value}</span>}</h4>
                {rows(items)}
              </section>
            ))}
            {!hidden && also.length > 0 && (
              <section aria-label="Also in this phase" className="space-y-1.5">
                <h4 className={h4}>{shownGoals.length ? 'Also in this phase' : 'In this phase'}</h4>
                {rows(also)}
              </section>
            )}
            {hidden && !shownGoals.length && <p className="text-label text-[var(--muted)]">Hidden for you. “+ Exercises” beside a goal still shows the ones for that goal.</p>}
          </section>
        </div>
        <div className="flex gap-2 border-t border-[var(--border)] px-4 py-3">
          <Button type="button" disabled={picked.size === 0} className={goalPillPrimary} onClick={() => onAdd([...picked.values()])}>
            {picked.size ? `Add ${picked.size} ${picked.size === 1 ? 'exercise' : 'exercises'}` : 'Add'}
          </Button>
          <Button type="button" className={goalPill} onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** One caution: seen, never in the way. */
export function Cue({ text }: { text: string }) {
  return <span data-testid="exercise-cue" className="mt-1 block w-fit rounded-md bg-[var(--amber-light)] px-2 py-0.5 text-caption tabular-nums text-[var(--amber-strong)]">{text}</span>;
}
