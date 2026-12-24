import { useEffect, useState } from 'react';
import { Button } from '@/components/Button';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { formatDateDM } from '@/domain/fiscalYear';
import { noteReading, testRowOf, writeEffusion, writeLeg, writeNumber, writeSquat, type EntryPlace } from '@/domain/sports/goalEntry';
import { needsWork, type GoalRow, type GoalState, type TestRef } from '@/domain/sports/goals';
import { EFFUSION_ORDER } from '@/domain/sports/readMeasure';
import { testComplete } from '@/domain/sports/runner';
import { libraryEntry } from '@/domain/sports/testLibrary';
import type { LandingQuality, Side } from '@/domain/sports/types';
import { assessmentInputCls } from './AssessmentControls';
import { goalChoice, goalPill, goalPillAccent } from './goalStyles';
import { rowHasResult } from './TestRow';

const WORDS: Record<GoalState, string> = { met: 'Met', not_yet: 'Not there yet', todo: 'To do', retest: 'Test again' };
const DOT: Record<GoalState, string> = {
  met: 'border-[var(--teal)] bg-[var(--teal)] text-white',
  not_yet: 'border-[var(--rust)] text-[var(--rust)]',
  todo: 'border-[var(--border)]',
  retest: 'border-[var(--amber)] text-[var(--amber-strong)]',
};
const MARK: Record<GoalState, string> = { met: '✓', not_yet: '–', todo: '', retest: '↻' };

const RATINGS: { id: LandingQuality; label: string }[] = [{ id: 'good', label: 'Good' }, { id: 'fair', label: 'Fair' }, { id: 'poor', label: 'Poor' }];

export interface GoalsListProps {
  rows: readonly GoalRow[];
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  place: EntryPlace;
  involved: Side;
  /** The note's clinic date. */
  today: string;
  /** Results only: a signed note, or the end of a test day. */
  readOnly: boolean;
  /** A limit in force beside a goal, by goal id. */
  limitTags?: Record<string, string>;
  /** Opens the test day at one of these tests. */
  onTest?: (tests: TestRef[]) => void;
  /** Opens the exercises for a goal not met; offered on the goals `exercisesFor` names. */
  onExercises?: (gateId: string) => void;
  exercisesFor?: (gateId: string) => boolean;
}

/** The phase's goals: what each needs, its result and date, and where a new result is typed. */
export function GoalsList(props: GoalsListProps) {
  const now = props.rows.filter((r) => !r.earlier);
  const earlier = props.rows.filter((r) => r.earlier);
  return (
    <div data-testid="goals-list">
      <ul className="border-t border-[var(--border)]">{now.map((r) => <Goal key={r.gateId} row={r} {...props} />)}</ul>
      {earlier.length > 0 && (
        <>
          <h4 className="pt-3 pb-1.5 text-sm font-semibold text-[var(--ink)]">Earlier goals that still have to hold</h4>
          <ul className="border-t border-[var(--border)]">{earlier.map((r) => <Goal key={r.gateId} row={r} {...props} />)}</ul>
        </>
      )}
    </div>
  );
}

function Goal({ row, payload, onChange, place, involved, today, readOnly, onTest, onExercises, exercisesFor, limitTags }: GoalsListProps & { row: GoalRow }) {
  const [editing, setEditing] = useState(false);
  const { input, state } = row;
  const isToday = row.on === today;
  const quick = input.kind !== 'tests';
  const typedToday = quick && noteReading(payload, input.measureId) !== null;
  // An earlier result still counts: it is shown, and the boxes open only when the physio wants to check it again.
  const showFields = quick && !readOnly && !row.enteredOn && (editing || typedToday || state !== 'met');

  let testLabel = '';
  if (!quick && !readOnly && onTest) {
    const begun = input.tests.some((t) => {
      const r = testRowOf(payload, place, t.measureId, t.fatigued);
      return rowHasResult(r) && !testComplete(r, libraryEntry(t.measureId)!, involved);
    });
    testLabel = begun ? 'Continue' : state === 'met' && isToday ? '' : state !== 'todo' ? 'Test again' : 'Test';
  }
  const when = isToday
    ? row.last ? `today, was ${row.last.text}` : 'today'
    : row.on ? formatDateDM(row.on)
    : row.last ? `Last: ${row.last.text} on ${formatDateDM(row.last.on)}` : '';

  return (
    <li
      data-testid={`goal-${row.gateId}`}
      data-state={state}
      className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-[var(--border)] py-2.5 tab:grid-cols-[24px_minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(200px,.8fr)]"
    >
      <span role="img" aria-label={WORDS[state]} className={`flex h-6 w-6 items-center justify-center rounded-full border-2 text-xs font-bold ${DOT[state]}`}>{MARK[state]}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-[var(--ink)]">{row.label}</span>
        <span className="block text-caption text-[var(--muted)]">{row.need}</span>
      </span>
      <div className="col-span-2 col-start-2 row-start-2 min-w-0 space-y-1 tab:col-span-1 tab:col-start-3 tab:row-start-1">
        {showFields && <Fields row={row} payload={payload} onChange={onChange} place={place} involved={involved} />}
        {row.enteredOn && !readOnly && state === 'todo' && <p className="text-caption text-[var(--muted)]">Type it under {row.enteredOn}.</p>}
        {row.value && (!showFields || input.kind === 'legs') && (
          <p className={`text-sm font-semibold tabular-nums ${state === 'not_yet' ? 'text-[var(--rust)]' : state === 'retest' ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>
            {row.value}
          </p>
        )}
        {row.ticked && <p className="text-caption text-[var(--muted)]">Counted by hand in an earlier note</p>}
        {limitTags?.[row.gateId] && <p data-testid={`goal-limit-${row.gateId}`} className="w-fit rounded-md bg-[var(--amber-light)] px-2 py-0.5 text-caption tabular-nums text-[var(--amber-strong)]">{limitTags[row.gateId]}</p>}
        {row.notes.map((n) => <p key={n} className="text-caption text-[var(--amber-strong)]">{n}</p>)}
      </div>
      <div className="col-start-3 row-start-1 flex flex-col items-end gap-1 text-right tab:col-start-4">
        <span className="text-label font-semibold text-[var(--ink)]">{WORDS[state]}</span>
        {when && <span className="text-caption text-[var(--muted)]">{when}</span>}
        <div className="flex flex-wrap justify-end gap-1">
          {testLabel && (
            <Button type="button" data-testid={`goal-test-${row.gateId}`} aria-label={`${testLabel}: ${row.label}`} className={goalPillAccent} onClick={() => onTest!(quick ? [] : input.tests)}>
              {testLabel}
            </Button>
          )}
          {quick && !readOnly && !row.enteredOn && !showFields && (
            <Button type="button" data-testid={`goal-check-${row.gateId}`} aria-label={`Check again: ${row.label}`} className={goalPill} onClick={() => setEditing(true)}>
              Check again
            </Button>
          )}
          {onExercises && !readOnly && needsWork(row) && exercisesFor?.(row.gateId) && (
            <Button type="button" data-testid={`goal-exercises-${row.gateId}`} aria-label={`Exercises: ${row.label}`} className={goalPill} onClick={() => onExercises(row.gateId)}>
              + Exercises
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

/** The boxes or chips of a quick check, holding only what this note recorded. */
function Fields({ row, payload, onChange, place, involved }: Pick<GoalsListProps, 'payload' | 'onChange' | 'place' | 'involved'> & { row: GoalRow }) {
  const input = row.input;
  if (input.kind === 'tests') return null;
  const reading = noteReading(payload, input.measureId);
  const leg = (s: Side) => (s === 'R' ? reading?.right : reading?.left);
  const healthy: Side = involved === 'R' ? 'L' : 'R';

  switch (input.kind) {
    case 'legs': {
      // Extension is typed as degrees short of straight (0 is straight) and stored as the joint angle, so 5 short is -5.
      const ext = input.measureId === 'knee.ext.rom';
      const flip = (n: number) => (ext && n !== 0 ? -n : n);
      const box = (s: Side, name: string) => (
        <NumberBox
          label={`${name} (${ext ? '° short' : '°'})`}
          name={`${row.label}, ${name.toLowerCase()} leg`}
          value={leg(s) ? flip(leg(s)!.value) : undefined}
          signed={ext}
          onCommit={(n) => onChange((p) => writeLeg(p, place, input.measureId, s, n === null ? null : flip(n)))}
        />
      );
      const one = Boolean(leg('R')) !== Boolean(leg('L'));
      return (
        <>
          <div className="flex flex-wrap items-end gap-3">{box(healthy, 'Healthy')}{box(involved, 'Injured')}</div>
          {one && !row.value && <p className="text-caption text-[var(--muted)]">Type the {leg(involved) ? 'healthy' : 'injured'} leg too.</p>}
        </>
      );
    }
    case 'leg':
      return (
        <NumberBox
          label="Injured (°)"
          name={`${row.label}, injured leg`}
          value={leg(involved)?.value}
          onCommit={(n) => onChange((p) => writeLeg(p, place, input.measureId, involved, n))}
        />
      );
    case 'number':
      return (
        <NumberBox
          label={input.measureId === 'knee.givingway' ? 'Episodes' : 'Score'}
          name={row.label}
          value={reading?.value}
          onCommit={(n) => onChange((p) => writeNumber(p, place, input.measureId, n))}
        />
      );
    case 'grade':
      return (
        <div role="group" aria-label={row.label} className="flex flex-wrap gap-1.5">
          {EFFUSION_ORDER.map((g) => {
            const on = reading?.grade === g;
            return <Button key={g} type="button" aria-pressed={on} className={goalChoice(on)} onClick={() => onChange((p) => writeEffusion(p, place, on ? null : g))}>{g}</Button>;
          })}
        </div>
      );
    case 'rating': {
      const q = leg(involved)?.landing?.quality;
      return (
        <div role="group" aria-label={`${row.label}, injured leg`} className="flex flex-wrap gap-1.5">
          {RATINGS.map((r) => (
            <Button key={r.id} type="button" aria-pressed={q === r.id} className={goalChoice(q === r.id)} onClick={() => onChange((p) => writeSquat(p, involved, q === r.id ? null : r.id))}>{r.label}</Button>
          ))}
        </div>
      );
    }
  }
}

function parse(text: string): number | null {
  const n = Number(text);
  return text.trim() === '' || !Number.isFinite(n) ? null : n;
}

/** A number box that keeps a half-typed figure ("12.") on screen and follows the note when it changes elsewhere. */
function NumberBox({ label, name, value, signed, onCommit }: {
  label: string; name: string; value: number | undefined; signed?: boolean; onCommit: (n: number | null) => void;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => {
    setText((t) => (parse(t) === (value ?? null) ? t : value === undefined ? '' : String(value)));
  }, [value]);
  return (
    <label className="flex flex-col items-start gap-1 text-caption text-[var(--muted)]">
      {label}
      <input
        inputMode={signed ? 'text' : 'decimal'}
        aria-label={name}
        value={text}
        onChange={(e) => {
          const t = e.target.value.replace(',', '.').replace(signed ? /[^0-9.-]/g : /[^0-9.]/g, '').slice(0, 6);
          setText(t);
          const n = parse(t);
          // A lone "-" or "." is not a number yet; an emptied box clears the result.
          if (n !== null || t === '') onCommit(n);
        }}
        className={`${assessmentInputCls} !min-h-9 !w-24 text-base font-semibold tabular-nums pointer-coarse:!min-h-11`}
      />
    </label>
  );
}
