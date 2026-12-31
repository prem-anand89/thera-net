import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import { fillEmptyDose, libraryDoseFor } from '@/domain/assessment/libraryDose';
import { normalizeExerciseName } from '@/domain/assessment/exerciseName';
import { formatDateDM } from '@/domain/fiscalYear';
import type { Exercise } from '@/domain/hep';
import {
  doseText, exerciseNames, isTimed, lastTime, notYetRepeated, parseSeconds, repeatExercises, roomToProgress, secondsText, startingSide,
  type ExerciseDay, type SessionExercise,
} from '@/domain/sessionExercises';
import type { MorningAfter } from '@/domain/sports/postOp';
import type { Side } from '@/domain/sports/types';
import { assessmentInputCls } from './assessment/AssessmentControls';
import { ClinicExerciseLibraryLoader } from './assessment/ClinicExerciseLibraryLoader';
import { ExerciseNameTypeahead } from './assessment/ExerciseNameTypeahead';
import { Cue } from './ExercisePicker';
import { goalChoice, goalPill, goalPillAccent, goalPillPrimary } from './assessment/goalStyles';

const SIDE_WORD = { R: 'right', L: 'left', Both: 'both legs' } as const;
const SIDES = [['R', 'Right'], ['L', 'Left'], ['Both', 'Both legs']] as const;
const boxCls = `${assessmentInputCls} !min-h-9 !px-1.5 text-center text-base tabular-nums pointer-coarse:!min-h-11`;
const boxLabelCls = 'flex flex-col items-start gap-0.5 text-caption text-[var(--muted)]';

/** "Last" line of a row: the dose, then how it felt. */
const lastText = (e: SessionExercise) =>
  [doseText(e) || 'no dose recorded', e.effort !== undefined ? `effort ${e.effort}` : '', e.pain !== undefined ? `pain ${e.pain}` : ''].filter(Boolean).join(', ');

/**
 * The exercises of this visit, each with its dose and what was done last time. Shown for a patient on the ACL pathway.
 * Nothing is filled in on its own: "Repeat these" is a tap, so a note never records work that was not done.
 */
export function SessionExercises({ clinicId, value, history, injured, morningAfter, swollen = false, holdSaid = false, cues, held, readOnly, onPick, onChange }: {
  clinicId: string;
  value: readonly SessionExercise[];
  /** Earlier visits of the episode that recorded exercises, newest first. */
  history: readonly ExerciseDay[];
  injured: Side | null;
  morningAfter: MorningAfter | undefined;
  /** Swelling recorded lately is 2+ or has gone up. */
  swollen?: boolean;
  /** "Hold the load" is already said on the condition card, linked to a recent move. */
  holdSaid?: boolean;
  /** What to mind with an exercise today: a limit, or the usual timing for the graft or repair. */
  cues?: (name: string) => string[];
  /** No "Room to progress" for this exercise today. */
  held?: (name: string) => boolean;
  readOnly: boolean;
  /** Opens the exercises for the phase. */
  onPick?: () => void;
  onChange: (next: SessionExercise[]) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [typing, setTyping] = useState(false);
  const [name, setName] = useState('');
  const [library, setLibrary] = useState<Exercise[]>([]);
  const onLoaded = useCallback((list: Exercise[]) => setLibrary(list), []);
  const suggestions = useMemo(
    () => exerciseNames([...history.flatMap((d) => d.exercises), ...library.map((x) => ({ name: x.title }))]),
    [history, library],
  );

  if (readOnly) {
    if (value.length === 0) return null;
    return (
      <div data-testid="session-exercises" className="space-y-1.5">
        <h3 className="text-sm font-semibold text-[var(--ink)]">Exercises</h3>
        <ul className="space-y-1 text-sm text-[var(--ink)]">
          {value.map((e, i) => (
            <li key={i}>
              <span className="font-medium">{e.name}</span>
              <span className="text-[var(--muted)]">{[e.side ? ` ${SIDE_WORD[e.side]}` : '', lastTextIfAny(e)].join('')}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const patch = (i: number, p: Partial<SessionExercise>) =>
    onChange(value.map((e, at) => {
      if (at !== i) return e;
      const next = { ...e, ...p };
      for (const k of Object.keys(p) as (keyof SessionExercise)[]) if (p[k] === undefined) delete next[k];
      return next;
    }));

  const remaining = notYetRepeated(value, history);
  const last = history[0];

  function add(raw: string) {
    const typed = raw.trim();
    if (!typed) return;
    const lib = library.find((x) => normalizeExerciseName(x.title) === normalizeExerciseName(typed));
    const row: SessionExercise = { name: typed, ...startingSide(typed, injured), ...(lib ? { exerciseId: lib.id } : {}) };
    // This patient's own last dose first, else the dose the clinic's library holds.
    const before = lastTime(row, history)?.exercise;
    if (before) {
      const { sets, reps, hold, load, side } = before;
      Object.assign(row, { ...(sets !== undefined ? { sets } : {}), ...(reps !== undefined ? { reps } : {}), ...(hold !== undefined ? { hold } : {}), ...(load ? { load } : {}), ...(side ? { side } : {}) });
    } else if (lib) Object.assign(row, fillEmptyDose(row, libraryDoseFor(lib)));
    onChange([...value, row]);
    setName('');
    setTyping(false);
  }

  return (
    <div id="session-exercises" data-testid="session-exercises" className="space-y-2">
      <ClinicExerciseLibraryLoader clinicId={clinicId} onLoaded={onLoaded} />
      <h3 className="text-sm font-semibold text-[var(--ink)]">
        Exercises today{value.length > 0 && <span className="ml-1.5 font-normal tabular-nums text-[var(--muted)]">{value.length}</span>}
      </h3>

      {!holdSaid && (morningAfter === 'sore' || swollen) && (value.length > 0 || last) && (
        <p className="text-label text-[var(--amber-strong)]">{morningAfter === 'sore' ? 'Knee was sore after the last visit' : 'Knee swelling is up'}: hold the load today.</p>
      )}

      {value.length > 0 ? (
        <ul className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)]">
          {value.map((e, i) => (
            <Row
              key={i}
              exercise={e}
              last={lastTime(e, history)}
              progress={roomToProgress(e, lastTime(e, history)?.exercise, morningAfter, held?.(e.name))}
              cues={cues?.(e.name) ?? []}
              open={open === i}
              onToggle={() => setOpen(open === i ? null : i)}
              onPatch={(p) => patch(i, p)}
              onRemove={() => {
                setOpen(null);
                onChange(value.filter((_, at) => at !== i));
              }}
            />
          ))}
        </ul>
      ) : last ? (
        <p className="rounded-[10px] border border-dashed border-[var(--border)] px-3 py-2.5 text-label text-[var(--muted)]" data-testid="exercises-last">
          <span className="font-semibold text-[var(--ink)]">Last time ({formatDateDM(last.date)}):</span>{' '}
          {last.exercises.map((e, i) => (
            <Fragment key={i}>{i > 0 && ' · '}{e.name}{doseText(e) && <> <span className="whitespace-nowrap">{doseText(e)}</span></>}</Fragment>
          ))}
        </p>
      ) : null}

      {typing ? (
        <div
          className="flex flex-wrap items-start gap-2"
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || (e.target as HTMLElement).tagName !== 'INPUT') return;
            e.preventDefault();
            add(name);
          }}
        >
          <div className="min-w-0 flex-1 basis-52">
            <ExerciseNameTypeahead id="session-exercise-name" ariaLabel="Exercise name" value={name} disabled={false} suggestions={suggestions} onChange={setName} onPick={add} placeholder="e.g. Single-leg press" />
          </div>
          <Button type="button" className={goalPillAccent} disabled={!name.trim()} onClick={() => add(name)}>Add</Button>
          <Button type="button" className={goalPill} onClick={() => { setTyping(false); setName(''); }}>Cancel</Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {remaining.length > 0 && (
            <Button type="button" className={value.length ? goalPill : goalPillPrimary} onClick={() => onChange(repeatExercises(value, history))}>
              {value.length ? 'Add the rest of last time' : 'Repeat these'}
            </Button>
          )}
          {onPick && <Button type="button" className={goalPillAccent} onClick={onPick}>+ Add for this phase</Button>}
          <Button type="button" className={onPick ? goalPill : goalPillAccent} onClick={() => setTyping(true)}>{onPick ? 'Type an exercise' : '+ Exercise'}</Button>
        </div>
      )}
    </div>
  );
}

function lastTextIfAny(e: SessionExercise): string {
  const bare = doseText(e) === '' && e.effort === undefined && e.pain === undefined;
  return bare ? '' : ` · ${lastText(e)}`;
}

function Row({ exercise: e, last, progress, cues, open, onToggle, onPatch, onRemove }: {
  exercise: SessionExercise;
  last: { date: string; exercise: SessionExercise } | null;
  progress: boolean;
  cues: readonly string[];
  open: boolean;
  onToggle: () => void;
  onPatch: (p: Partial<SessionExercise>) => void;
  onRemove: () => void;
}) {
  const timed = isTimed(e);
  // Only the boxes this exercise needs; the other one is under More.
  const showHold = e.hold !== undefined && !timed;
  const showLoad = e.load !== undefined || e.hold === undefined;
  const of = (what: string) => `${what}, ${e.name}`;
  const hold = (label: string) => <TimeBox label={label} name={of(label)} value={e.hold} onCommit={(hold) => onPatch({ hold })} />;
  const load = (
    <label className={boxLabelCls}>
      Load
      <input aria-label={of('Load')} value={e.load ?? ''} placeholder="–" onChange={(ev) => onPatch({ load: ev.target.value })} className={`${boxCls} !w-24`} />
    </label>
  );
  return (
    <li data-testid="session-exercise" className="space-y-2 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1 basis-52">
          <p className="text-sm font-semibold text-[var(--ink)]">
            {e.name}
            {e.side && <span className="ml-1.5 font-normal text-[var(--muted)]">{SIDE_WORD[e.side]}</span>}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums text-[var(--muted)]">
            {last ? `Last: ${lastText(last.exercise)} (${formatDateDM(last.date)})` : 'New today'}
            {progress && <span className="rounded-md bg-[var(--moss-light)] px-1.5 py-0.5 text-[var(--moss-strong)]">Room to progress</span>}
          </p>
          {cues.map((c) => <Cue key={c} text={c} />)}
        </div>
        <div className="flex flex-wrap items-end gap-2 max-sm:w-full">
          <NumberBox label="Sets" name={of('Sets')} value={e.sets} onCommit={(sets) => onPatch({ sets })} />
          {timed ? hold('Time') : <NumberBox label="Reps" name={of('Reps')} value={e.reps} onCommit={(reps) => onPatch({ reps })} />}
          {showHold && hold('Hold')}
          {showLoad && load}
          <Button
            type="button"
            aria-expanded={open}
            aria-label={`More for ${e.name}`}
            onClick={onToggle}
            className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-lg font-bold text-[var(--ink)] hover:bg-[var(--teal-mist)] aria-expanded:bg-[var(--teal-mist)] pointer-coarse:h-11 pointer-coarse:w-11"
          >
            ⋯
          </Button>
        </div>
      </div>
      {open && (
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2 rounded-lg bg-[var(--paper)] p-2.5">
          <NumberBox label="Effort, 0 to 10" name={of('Effort')} value={e.effort} max={10} onCommit={(effort) => onPatch({ effort })} />
          <NumberBox label="Pain, 0 to 10" name={of('Pain')} value={e.pain} max={10} onCommit={(pain) => onPatch({ pain })} />
          {e.hold === undefined && hold(e.reps === undefined ? 'Time' : 'Hold')}
          {!showLoad && load}
          <div role="group" aria-label={of('Side')} className="flex flex-wrap gap-1.5">
            {SIDES.map(([s, label]) => (
              <Button key={s} type="button" aria-pressed={e.side === s} className={goalChoice(e.side === s)} onClick={() => onPatch({ side: e.side === s ? undefined : s })}>{label}</Button>
            ))}
          </div>
          <Button type="button" aria-label={`Remove ${e.name}`} className={goalPill} onClick={onRemove}>Remove</Button>
        </div>
      )}
    </li>
  );
}

/** A small number. Typing saves at once; an emptied box is saved when it is left, so the row does not change under the cursor. */
function NumberBox({ label, name, value, max = 999, onCommit }: {
  label: string; name: string; value: number | undefined; max?: number; onCommit: (n: number | undefined) => void;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => {
    setText((t) => (t !== '' && Number(t) === value ? t : value === undefined ? '' : String(value)));
  }, [value]);
  return (
    <label className={boxLabelCls}>
      {label}
      <input
        inputMode="numeric"
        aria-label={name}
        value={text}
        placeholder="–"
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, '');
          if (Number(t) > max) return;
          setText(t);
          if (t !== '') onCommit(Number(t));
        }}
        onBlur={() => { if (text === '' && value !== undefined) onCommit(undefined); }}
        className={`${boxCls} !w-14`}
      />
    </label>
  );
}

/** A hold or a set's time, typed as "45 s" or "5 min" and saved when the box is left. */
function TimeBox({ label, name, value, onCommit }: { label: string; name: string; value: number | undefined; onCommit: (s: number | undefined) => void }) {
  const shown = value === undefined ? '' : secondsText(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    if (text.trim() === shown) return;
    if (text.trim() === '') { onCommit(undefined); return; }
    const s = parseSeconds(text, value);
    if (s === null) setText(shown);
    else { setText(secondsText(s)); onCommit(s); }
  };
  return (
    <label className={boxLabelCls}>
      {label}
      <input
        aria-label={name}
        value={text}
        placeholder="30 s"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
        className={`${boxCls} !w-[4.5rem]`}
      />
    </label>
  );
}
