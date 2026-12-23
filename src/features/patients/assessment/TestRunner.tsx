import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import { SPORT_FITNESS } from '@/domain/sports/aclTemplate';
import { lsiBasisOf } from '@/domain/sports/measures';
import {
  applyStep, firstOpenStep, secondsFromMs, stepsFor, stepValue, timerFor,
  type RunnerStep, type RunnerTest, type StepInput,
} from '@/domain/sports/runner';
import { libraryEntry, testName, type TestLibraryEntry } from '@/domain/sports/testLibrary';
import type { LandingEntry, LandingFault, Side, TestRow } from '@/domain/sports/types';
import { FitnessResult, rowHasResult } from './TestRow';

const SIDE_NAME: Record<Side, string> = { R: 'Right', L: 'Left' };
const QUALITY: { id: NonNullable<LandingEntry['quality']>; label: string }[] = [
  { id: 'good', label: 'Good' }, { id: 'fair', label: 'Fair' }, { id: 'poor', label: 'Poor' },
];
const FAULTS: { id: LandingFault; label: string }[] = [
  { id: 'knee_collapse', label: 'Knee collapse' }, { id: 'stiff_landing', label: 'Stiff' }, { id: 'trunk_lean', label: 'Trunk lean' },
];
const keyCls = 'inline-flex min-h-[54px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xl font-semibold';
const smallKeyCls = `${keyCls} !text-base bg-[var(--bg)]`;
const chipCls = 'inline-flex min-h-11 items-center rounded-full border px-4 text-label';

export interface TestRunnerProps {
  /** The tests of this run, in order (from `runnerQueue`). */
  queue: readonly RunnerTest[];
  /** Involved side (injured leg); null asks once at the start. */
  involved: Side | null;
  onChooseSide: (s: Side) => void;
  /** The row now held for a test (stored, draft or blank). */
  rowFor: (t: RunnerTest) => TestRow;
  /** Writes the row back (the Battery's own change path). */
  onChangeRow: (t: RunnerTest, next: TestRow) => void;
  /** "Target ≥ 90%" for a test, when the phase sets one. */
  targetText?: (t: RunnerTest) => string | null;
  /** True when a test kept elsewhere (a card, its own row) already has a result. */
  doneElsewhere?: (t: RunnerTest) => boolean;
  /** Leaves the runner and goes to the card (linked tests) or to the test's own row (star excursion etc.). */
  onOpenElsewhere: (t: RunnerTest) => void;
  onClose: () => void;
  title?: string;
}

/** Mean of a leg's trials, or the best trial for peak-based tests (strength). */
function legNumber(row: TestRow, side: Side, measureId: string): number | null {
  const trials = (side === 'R' ? row.right : row.left)?.trials ?? [];
  if (trials.length === 0) return null;
  return lsiBasisOf(measureId) === 'peak' ? Math.max(...trials) : trials.reduce((a, b) => a + b, 0) / trials.length;
}

const fmt = (n: number) => String(Math.round(n * 10) / 10);

function testDone(t: RunnerTest, row: TestRow, elsewhere?: (t: RunnerTest) => boolean): boolean {
  return t.kind === 'trials' || t.kind === 'single' ? rowHasResult(row) : (elsewhere?.(t) ?? false);
}

export function TestRunner(props: TestRunnerProps) {
  const { queue, involved, onChooseSide, rowFor, onChangeRow, onOpenElsewhere, onClose } = props;
  const [idx, setIdx] = useState(0);
  const safeIdx = Math.min(idx, Math.max(0, queue.length - 1));
  const test = queue[safeIdx];
  const doneCount = queue.filter((t) => testDone(t, rowFor(t), props.doneElsewhere)).length;
  const isLast = safeIdx >= queue.length - 1;

  // The page behind stays still while the runner is open; Escape goes back to the form.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Test runner" data-testid="test-runner" className="fixed inset-0 z-50 flex bg-[var(--bg)]">
      <aside className="hidden w-64 shrink-0 flex-col gap-1 overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] p-3 md:flex">
        <Button type="button" onClick={onClose} className="min-h-11 px-2 text-left text-sm font-semibold text-[var(--teal-mid)]">
          ← Back to the form
        </Button>
        <p className="px-2 pb-1 text-sm font-semibold">{props.title ?? 'Phase tests'} · {doneCount} of {queue.length} done</p>
        {queue.map((t, i) => {
          const done = testDone(t, rowFor(t), props.doneElsewhere);
          return (
            <Button
              key={`${t.measureId}|${t.fatigued}`}
              type="button"
              data-testid={`runner-rail-${t.measureId}`}
              aria-current={i === safeIdx ? 'true' : undefined}
              onClick={() => setIdx(i)}
              className={`flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm ${i === safeIdx ? 'border-2 border-[var(--teal-mid)] bg-[var(--teal-bg,#E1F2F0)] font-bold' : ''}`}
            >
              <span aria-hidden="true">{done ? '✓' : i === safeIdx ? '●' : '○'}</span>
              <span>{testName(t.measureId)}</span>
              {t.kind === 'card' && <span className="ml-auto text-xs text-[var(--muted)]">on card</span>}
              {t.kind === 'row' && <span className="ml-auto text-xs text-[var(--muted)]">own row</span>}
              {!t.required && t.kind !== 'card' && t.kind !== 'row' && <span className="ml-auto text-xs text-[var(--muted)]">optional</span>}
            </Button>
          );
        })}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-4 md:p-8">
        <div className="mb-3 flex items-center justify-between gap-2 md:hidden">
          <Button type="button" onClick={onClose} className="min-h-11 text-sm font-semibold text-[var(--teal-mid)]">← Back to the form</Button>
          <span className="text-sm text-[var(--muted)]">Test {queue.length ? safeIdx + 1 : 0} of {queue.length}</span>
        </div>

        {!test ? (
          <EmptyRun onClose={onClose} />
        ) : involved === null && (test.kind === 'trials' || test.kind === 'single') ? (
          <SideAsk onChoose={onChooseSide} />
        ) : test.kind === 'card' || test.kind === 'row' ? (
          <Elsewhere
            key={`${test.measureId}|${test.fatigued}`}
            test={test}
            onOpen={() => onOpenElsewhere(test)}
            onSkip={() => (isLast ? onClose() : setIdx(safeIdx + 1))}
          />
        ) : (
          <TestScreen
            key={`${test.measureId}|${test.fatigued}`}
            test={test}
            entry={libraryEntry(test.measureId)!}
            involved={involved}
            row={rowFor(test)}
            index={safeIdx}
            total={queue.length}
            target={props.targetText?.(test) ?? null}
            onApply={(next) => onChangeRow(test, next)}
            onNext={() => (isLast ? onClose() : setIdx(safeIdx + 1))}
            isLast={isLast}
          />
        )}
      </div>
    </div>
  );
}

function EmptyRun({ onClose }: { onClose: () => void }) {
  return (
    <div className="space-y-3">
      <p className="text-lg font-semibold">Nothing to run here.</p>
      <p className="text-sm text-[var(--muted)]">This phase has no tests of this kind.</p>
      <Button type="button" onClick={onClose} className={`${chipCls} border-[var(--teal-mid)] text-[var(--teal-mid)]`}>Back to the form</Button>
    </div>
  );
}

function SideAsk({ onChoose }: { onChoose: (s: Side) => void }) {
  return (
    <div className="space-y-3" data-testid="runner-side-ask">
      <p className="text-lg font-semibold">Which leg is the injured one?</p>
      <p className="text-sm text-[var(--muted)]">The runner tests the other leg first.</p>
      <div className="flex gap-3">
        {(['R', 'L'] as const).map((s) => (
          <Button key={s} type="button" onClick={() => onChoose(s)} className={`${keyCls} min-w-32 px-6`}>{SIDE_NAME[s]}</Button>
        ))}
      </div>
    </div>
  );
}

function Elsewhere({ test, onOpen, onSkip }: { test: RunnerTest; onOpen: () => void; onSkip: () => void }) {
  const entry = libraryEntry(test.measureId)!;
  return (
    <div className="space-y-3" data-testid="runner-elsewhere">
      <h2 className="text-3xl font-bold">{testName(test.measureId)}</h2>
      <p className="max-w-xl text-sm text-[var(--muted)]">{entry.howTo}</p>
      <p className="text-base">
        {test.kind === 'card'
          ? `Record this on the ${entry.linkedCard} card; it is not entered here.`
          : 'This test has its own layout, so it is entered on its row in the Battery.'}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="button" data-testid="runner-open-elsewhere" onClick={onOpen} className={`${chipCls} border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white`}>
          {test.kind === 'card' ? `Open the ${entry.linkedCard} card` : 'Open this test’s row'}
        </Button>
        <Button type="button" data-testid="runner-skip" onClick={onSkip} className={`${chipCls} border-[var(--border)]`}>Next test</Button>
      </div>
    </div>
  );
}

interface TestScreenProps {
  test: RunnerTest;
  entry: TestLibraryEntry;
  involved: Side | null;
  row: TestRow;
  index: number;
  total: number;
  target: string | null;
  onApply: (next: TestRow) => void;
  onNext: () => void;
  isLast: boolean;
}

function TestScreen({ test, entry, involved, row, index, total, target, onApply, onNext, isLast }: TestScreenProps) {
  const steps = useMemo(() => stepsFor(entry, involved), [entry, involved]);
  const [at, setAt] = useState(() => firstOpenStep(row, entry, steps));
  const step: RunnerStep | undefined = steps[at];
  const [buffer, setBuffer] = useState('');
  const lastStepKey = useRef<string>('');

  // Show what is already stored for the step (Back, resume); only when the step changes, not on every keystroke.
  useEffect(() => {
    const k = `${at}`;
    if (lastStepKey.current === k) return;
    lastStepKey.current = k;
    const v = step ? stepValue(row, entry, step) : undefined;
    setBuffer(typeof v === 'number' ? String(v) : '');
  }, [at, step, row, entry]);

  const apply = (input: StepInput) => step && onApply(applyStep(row, entry, step, input));
  /** Pass / Fail and the before-the-injury figure; a cleared one leaves no empty key behind. */
  const patchFitness = (patch: Partial<TestRow>) =>
    onApply(Object.fromEntries(Object.entries({ ...row, ...patch }).filter(([, v]) => v !== undefined)) as unknown as TestRow);
  const advance = () => setAt((a) => Math.min(a + 1, steps.length));
  const back = () => setAt((a) => Math.max(0, a - 1));

  /** Writes a typed number into the current trial or value step. Returns true when something was written. */
  function flush(): boolean {
    if (step?.type !== 'trial' && step?.type !== 'value') return false;
    const n = Number(buffer);
    if (buffer.trim() === '' || !Number.isFinite(n)) return false;
    apply(n);
    return true;
  }
  function commitNumber() {
    if (flush()) advance();
  }
  /** Save & next test: a number typed but not yet entered is kept, never dropped. */
  function saveAndNext() {
    flush();
    onNext();
  }

  // A physical keyboard (iPad keyboard, desktop) types into the keypad: digits, point, Backspace, Enter.
  useEffect(() => {
    if (step?.type !== 'trial' && step?.type !== 'value') return;
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^[0-9]$/.test(e.key)) setBuffer((b) => b + e.key);
      else if (e.key === '.') setBuffer((b) => (b.includes('.') ? b : b === '' ? '0.' : b + '.'));
      else if (e.key === 'Backspace') setBuffer((b) => b.slice(0, -1));
      else if (e.key === 'Enter') { e.preventDefault(); commitNumber(); }
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const ord = involved === 'R' ? (['L', 'R'] as const) : involved === 'L' ? (['R', 'L'] as const) : (['R', 'L'] as const);
  const trialSteps = steps.filter((s): s is Extract<RunnerStep, { type: 'trial' }> => s.type === 'trial');
  const legs = ord.map((s) => ({ side: s, mean: legNumber(row, s, test.measureId) }));
  const inv = involved ? legs.find((l) => l.side === involved)?.mean ?? null : null;
  const uninv = involved ? legs.find((l) => l.side !== involved)?.mean ?? null : null;
  const lsi = inv != null && uninv != null && uninv > 0 ? Math.round((inv / uninv) * 100) : null;
  const timer = timerFor(entry);
  /** A faulted attempt only makes sense on a distance hop. */
  const noJump = entry.hop === true && entry.unit === 'cm';
  const done = at >= steps.length;
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3'];

  return (
    <div className="flex max-w-4xl flex-1 flex-col gap-4" data-testid="runner-test">
      <div>
        <p className="text-xs font-semibold text-[var(--muted)]">{entry.group} · test {index + 1} of {total}{test.fatigued ? ' · fatigued re-test' : ''}</p>
        <h2 className="text-3xl font-bold leading-tight">{testName(test.measureId)}</h2>
        <p className="max-w-xl text-sm text-[var(--muted)]">{entry.howTo}</p>
        {target && <p className="text-sm text-[var(--muted)]">Target {target}</p>}
      </div>

      {trialSteps.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Trials">
          <span className="w-24 text-xs text-[var(--muted)]">{involved ? 'Healthy leg first' : 'Trials'}</span>
          {trialSteps.map((s) => {
            const v = stepValue(row, entry, s);
            const current = step === s || (step?.type === 'trial' && step.side === s.side && step.index === s.index);
            return (
              <span
                key={`${s.side}${s.index}`}
                className={`flex h-12 min-w-16 flex-col items-center justify-center rounded-lg border px-2 text-xs ${current ? 'border-2 border-[var(--teal-mid)] bg-[var(--teal-bg,#E1F2F0)]' : 'border-[var(--border)] bg-[var(--surface)]'}`}
              >
                {s.side}{s.index + 1}
                <b className="text-base text-[var(--ink)]">{v === 'nojump' ? 'no jump' : typeof v === 'number' ? v : ''}</b>
              </span>
            );
          })}
        </div>
      )}

      {(test.kind === 'trials') && (
        <div className="flex flex-wrap gap-3">
          {legs.map((l) => {
            const active = step?.type === 'trial' && step.side === l.side;
            return (
              <div key={l.side} data-testid={`runner-leg-${l.side}`} className={`min-w-40 flex-1 rounded-2xl bg-[var(--surface)] p-4 ${active ? 'border-[3px] border-[var(--teal-mid)]' : 'border border-[var(--border)]'}`}>
                <p className={`text-sm font-semibold ${active ? 'text-[var(--teal-mid)]' : 'text-[var(--muted)]'}`}>
                  {SIDE_NAME[l.side].toUpperCase()}{involved ? (l.side === involved ? ' · injured' : ' · healthy') : ''}
                  {active && step?.type === 'trial' ? ` · trial ${step.index + 1}` : ''}
                </p>
                <p className="text-4xl font-bold">
                  {active && buffer !== '' ? buffer : l.mean != null ? fmt(l.mean) : '–'}
                  <span className="ml-2 text-lg font-normal text-[var(--muted)]">{entry.unit}{active ? '' : ' mean'}</span>
                </p>
              </div>
            );
          })}
          <div className="min-w-40 rounded-2xl bg-[var(--amber-bg,#FDEBC8)] p-4">
            <p className="text-sm font-semibold text-[var(--amber-strong)]">Injured vs healthy so far</p>
            <p data-testid="runner-lsi" className="text-3xl font-bold text-[var(--amber-strong)]">{lsi != null ? `${lsi}%` : '–'}</p>
          </div>
        </div>
      )}

      {test.kind === 'single' && step?.type === 'value' && (
        <div className="rounded-2xl border-[3px] border-[var(--teal-mid)] bg-[var(--surface)] p-4">
          <p className="text-4xl font-bold">{buffer !== '' ? buffer : '–'}<span className="ml-2 text-lg font-normal text-[var(--muted)]">{entry.unit}</span></p>
        </div>
      )}

      {SPORT_FITNESS.includes(test.measureId) && (
        <FitnessResult name={testName(test.measureId)} unit={entry.unit} row={row} readOnly={false} onPatch={patchFitness} />
      )}

      {step?.type === 'practice' && (
        <div className="space-y-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-4" data-testid="runner-practice">
          <p className="text-base font-semibold">One practice first, not saved.</p>
          <Button type="button" data-testid="runner-start" onClick={advance} className={`${chipCls} border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white`}>Start the trials</Button>
        </div>
      )}

      {step?.type === 'landing' && (
        <LandingPanel
          side={step.side}
          value={row.landing?.[step.side]}
          onChange={(v) => apply(v)}
          onNext={advance}
        />
      )}

      {step?.type === 'pain' && (
        <div className="space-y-2" data-testid="runner-pain">
          <p className="text-sm font-semibold">Pain during the test (0 to 10)</p>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 11 }, (_, n) => (
              <Button
                key={n}
                type="button"
                aria-pressed={row.pain === n}
                onClick={() => { apply(n); advance(); }}
                className={`${chipCls} min-w-11 justify-center ${row.pain === n ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white' : 'border-[var(--border)]'}`}
              >
                {n}
              </Button>
            ))}
            <Button type="button" data-testid="runner-pain-skip" onClick={advance} className={`${chipCls} border-[var(--border)] text-[var(--muted)]`}>
              Not asked
            </Button>
          </div>
        </div>
      )}

      {done && (
        <p data-testid="runner-done" className="text-base font-semibold text-[var(--teal-mid)]">All entries for this test are in.</p>
      )}

      {(step?.type === 'trial' || step?.type === 'value') && (
        <div className="mt-auto flex flex-wrap items-end gap-5">
          <div className="grid w-full max-w-md grid-cols-4 gap-2.5" data-testid="runner-keypad">
            {keys.slice(0, 3).map((k) => <Button key={k} type="button" className={keyCls} onClick={() => setBuffer((b) => b + k)}>{k}</Button>)}
            <Button type="button" aria-label="Delete" className={smallKeyCls} onClick={() => setBuffer((b) => b.slice(0, -1))}>⌫</Button>
            {keys.slice(3, 6).map((k) => <Button key={k} type="button" className={keyCls} onClick={() => setBuffer((b) => b + k)}>{k}</Button>)}
            {step.type === 'trial' && noJump
              ? <Button type="button" data-testid="runner-nojump" className={smallKeyCls} onClick={() => { apply('nojump'); advance(); }}>No jump</Button>
              : <span aria-hidden="true" />}
            {keys.slice(6, 9).map((k) => <Button key={k} type="button" className={keyCls} onClick={() => setBuffer((b) => b + k)}>{k}</Button>)}
            <Button type="button" data-testid="runner-next" className={`${smallKeyCls} !bg-[var(--teal-bg,#E1F2F0)] text-[var(--teal-mid)]`} onClick={commitNumber}>Next ↵</Button>
            <Button type="button" className={`${keyCls} col-span-2`} onClick={() => setBuffer((b) => b + '0')}>0</Button>
            <Button type="button" className={keyCls} onClick={() => setBuffer((b) => (b.includes('.') ? b : (b === '' ? '0.' : b + '.')))}>.</Button>
            <Button type="button" className={smallKeyCls} onClick={() => { flush(); setAt(steps.findIndex((s) => s.type === 'pain')); }}>Pain…</Button>
          </div>
          {timer && <Timer key={at} mode={timer} onUse={(sec) => setBuffer(String(sec))} />}
        </div>
      )}

      <div className="flex flex-wrap gap-3 border-t border-[var(--border)] pt-3">
        <Button type="button" data-testid="runner-back" onClick={back} disabled={at === 0} className={`${chipCls} border-[var(--border)] disabled:opacity-40`}>← Back</Button>
        <Button type="button" data-testid="runner-save-next" onClick={saveAndNext} className={`${chipCls} border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white`}>
          {isLast ? 'Finish' : 'Save & next test'}
        </Button>
        {!done && (
          <Button type="button" data-testid="runner-skip" onClick={onNext} className={`${chipCls} border-[var(--border)]`}>Skip this test</Button>
        )}
      </div>
    </div>
  );
}

function LandingPanel({ side, value, onChange, onNext }: {
  side: Side; value: LandingEntry | undefined; onChange: (v: LandingEntry | null) => void; onNext: () => void;
}) {
  const quality = value?.quality;
  const faults = value?.faults ?? [];
  const set = (q: LandingEntry['quality'] | undefined, f: LandingFault[]) =>
    onChange(q || f.length ? { ...(q ? { quality: q } : {}), ...(f.length ? { faults: f } : {}) } : null);
  return (
    <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4" data-testid="runner-landing">
      <p className="text-sm font-semibold">Landing, {SIDE_NAME[side].toLowerCase()} leg</p>
      <div className="flex flex-wrap gap-2">
        {QUALITY.map((q) => (
          <Button
            key={q.id}
            type="button"
            aria-pressed={quality === q.id}
            onClick={() => set(quality === q.id ? undefined : q.id, faults)}
            className={`${chipCls} ${quality === q.id ? 'border-2 border-[var(--teal-mid)] bg-[var(--teal-bg,#E1F2F0)] font-bold text-[var(--teal-mid)]' : 'border-[var(--border)]'}`}
          >
            {q.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-[var(--muted)]">faults:</span>
        {FAULTS.map((f) => (
          <Button
            key={f.id}
            type="button"
            aria-pressed={faults.includes(f.id)}
            onClick={() => set(quality, faults.includes(f.id) ? faults.filter((x) => x !== f.id) : [...faults, f.id])}
            className={`${chipCls} ${faults.includes(f.id) ? 'border-2 border-[var(--amber-strong)] font-bold' : 'border-[var(--border)]'}`}
          >
            {f.label}
          </Button>
        ))}
      </div>
      <Button type="button" data-testid="runner-landing-next" onClick={onNext} className={`${chipCls} border-[var(--teal-mid)] text-[var(--teal-mid)]`}>Next ↵</Button>
    </div>
  );
}

/** Built-in timer: a stopwatch (the time fills the number) or a countdown (a reminder only). */
function Timer({ mode, onUse }: { mode: NonNullable<ReturnType<typeof timerFor>>; onUse: (seconds: number) => void }) {
  const [running, setRunning] = useState(false);
  const [ms, setMs] = useState(mode.mode === 'countdown' ? mode.seconds * 1000 : 0);
  const startedAt = useRef(0);
  const base = useRef(0);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const elapsed = base.current + (Date.now() - startedAt.current);
      if (mode.mode === 'countdown') {
        const left = Math.max(0, mode.seconds * 1000 - elapsed);
        setMs(left);
        if (left === 0) setRunning(false);
      } else {
        setMs(elapsed);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [running, mode]);

  const start = () => { startedAt.current = Date.now(); setRunning(true); };
  const stop = () => {
    base.current += Date.now() - startedAt.current;
    setRunning(false);
  };
  const reset = () => { setRunning(false); base.current = 0; setMs(mode.mode === 'countdown' ? mode.seconds * 1000 : 0); };

  return (
    <div data-testid="runner-timer" className="flex min-w-48 flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <p className="text-sm text-[var(--muted)]">{mode.mode === 'countdown' ? `${mode.seconds} s countdown` : 'Stopwatch'}</p>
      <p className="text-2xl font-bold tabular-nums" aria-live="off">{(ms / 1000).toFixed(1)} s</p>
      <div className="flex flex-wrap gap-2">
        {running
          ? <Button type="button" onClick={stop} className={`${chipCls} border-[var(--border)]`}>Stop</Button>
          : <Button type="button" onClick={start} className={`${chipCls} border-[var(--teal-mid)] text-[var(--teal-mid)]`}>Start</Button>}
        <Button type="button" onClick={reset} className={`${chipCls} border-[var(--border)]`}>Reset</Button>
        {mode.mode === 'stopwatch' && !running && ms > 0 && (
          <Button type="button" data-testid="runner-use-time" onClick={() => onUse(secondsFromMs(ms))} className={`${chipCls} border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white`}>
            Use {secondsFromMs(ms)} s
          </Button>
        )}
      </div>
    </div>
  );
}
