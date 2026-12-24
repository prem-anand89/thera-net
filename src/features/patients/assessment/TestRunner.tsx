import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/Button';
import { SPORT_FITNESS } from '@/domain/sports/aclTemplate';
import { isStrengthMeasure, lsiBasisOf } from '@/domain/sports/measures';
import {
  applyStep, firstOpenStep, secondsFromMs, sideOrder, stepsFor, stepValue, testComplete, timerFor, trialsDone,
  type RunnerStep, type RunnerTest, type StepInput,
} from '@/domain/sports/runner';
import { libraryEntry, testName, type TestLibraryEntry } from '@/domain/sports/testLibrary';
import type { FatigueProtocol, LandingEntry, LandingFault, Side, TestRow } from '@/domain/sports/types';
import { goalChoice, goalPill } from './goalStyles';
import { FitnessResult, PROTOCOLS } from './TestRow';

const SIDE_NAME: Record<Side, string> = { R: 'Right', L: 'Left' };
const QUALITY: { id: NonNullable<LandingEntry['quality']>; label: string }[] = [
  { id: 'good', label: 'Good' }, { id: 'fair', label: 'Fair' }, { id: 'poor', label: 'Poor' },
];
const FAULTS: { id: LandingFault; label: string }[] = [
  { id: 'knee_collapse', label: 'Knee collapse' }, { id: 'stiff_landing', label: 'Stiff' }, { id: 'trunk_lean', label: 'Trunk lean' },
];
const keyCls = 'inline-flex min-h-[54px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xl font-semibold';
const smallKeyCls = `${keyCls} !text-base bg-[var(--paper)]`;
const chipCls = 'inline-flex min-h-11 items-center rounded-full border px-4 text-label';

export interface TestRunnerProps {
  /** The tests of this run, in order (from `testsLeft`). */
  queue: readonly RunnerTest[];
  startAt?: number;
  involved: Side;
  /** The row now held for a test (stored, draft or blank). */
  rowFor: (t: RunnerTest) => TestRow;
  onChangeRow: (t: RunnerTest, next: TestRow) => void;
  /** The LSI goal of a test, when the phase sets one. */
  targetText?: (t: RunnerTest) => { text: string; met: (lsi: number) => boolean } | null;
  /** How the athlete was tired for the fatigued re-tests; asked once. */
  protocol?: FatigueProtocol;
  onProtocol: (p: FatigueProtocol) => void;
  /** Shown after the last test. */
  results: ReactNode;
  onClose: () => void;
}

/** Mean of a leg's trials, or the best trial for peak-based tests (strength). */
function legNumber(row: TestRow, side: Side, measureId: string): number | null {
  const trials = (side === 'R' ? row.right : row.left)?.trials ?? [];
  if (trials.length === 0) return null;
  return lsiBasisOf(measureId) === 'peak' ? Math.max(...trials) : trials.reduce((a, b) => a + b, 0) / trials.length;
}

const fmt = (n: number) => String(Math.round(n * 10) / 10);

const entryOf = (t: RunnerTest) => libraryEntry(t.measureId)!;

/** The test-day screen: one test at a time on a number pad, then the results. */
export function TestRunner({ queue, startAt = 0, involved, rowFor, onChangeRow, targetText, protocol, onProtocol, results, onClose }: TestRunnerProps) {
  const [idx, setIdx] = useState(startAt);
  const test = queue[idx];
  const done = queue.map((t) => testComplete(rowFor(t), entryOf(t), involved));
  const doneCount = done.filter(Boolean).length;
  const next = queue.findIndex((_, i) => i > idx && !done[i]);

  // The page behind stays still while the test day is open; Escape goes back to the note. On the results a sheet may be
  // open above (the return-to-sport decision), and Escape belongs to that.
  const onResults = !test;
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !onResults) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [onClose, onResults]);

  const label = (t: RunnerTest) => `${testName(t.measureId)}${t.fatigued ? ', fatigued' : ''}`;
  const railCls = (on: boolean) => `flex min-h-11 items-center gap-2 rounded-lg border-2 px-3 text-left text-sm ${on ? 'border-[var(--teal-mid)] bg-[var(--teal-mist)] font-semibold' : 'border-transparent'}`;

  return (
    <div role="dialog" aria-modal="true" aria-label="Test day" data-testid="test-runner" className="fixed inset-0 z-50 flex bg-[var(--paper)]">
      <aside className="hidden w-64 shrink-0 flex-col gap-1 overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] p-3 md:flex">
        <Button type="button" onClick={onClose} className={`${goalPill} self-start`}>← Back to the note</Button>
        <p className="px-2 pt-2 pb-1 text-sm font-semibold">Test day · {doneCount} of {queue.length} done</p>
        {queue.map((t, i) => {
          const n = trialsDone(rowFor(t), entryOf(t), involved);
          return (
            <Button key={`${t.measureId}|${t.fatigued}`} type="button" data-testid={`runner-rail-${t.measureId}${t.fatigued ? '-fatigued' : ''}`} aria-current={i === idx ? 'true' : undefined} onClick={() => setIdx(i)} className={railCls(i === idx)}>
              <span aria-hidden="true">{done[i] ? '✓' : '○'}</span>
              <span>{label(t)}</span>
              {!done[i] && n.done > 0 && <span className="ml-auto text-xs font-normal text-[var(--muted)]">{n.done} of {n.total}</span>}
            </Button>
          );
        })}
        {queue.some((t) => SPORT_FITNESS.includes(t.measureId)) && <p className="px-3 text-caption text-[var(--muted)]">Any two sport fitness tests are enough.</p>}
        <Button type="button" data-testid="runner-rail-results" aria-current={onResults ? 'true' : undefined} onClick={() => setIdx(queue.length)} className={railCls(onResults)}>
          <span aria-hidden="true">→</span> Results
        </Button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-4 md:p-8">
        <div className="mb-3 flex items-center justify-between gap-2 md:hidden">
          <Button type="button" onClick={onClose} className={goalPill}>← Back</Button>
          <span className="text-sm text-[var(--muted)]">{doneCount} of {queue.length} done</span>
        </div>

        {!test ? (
          <div className="w-full max-w-4xl space-y-4" data-testid="runner-results">
            <h2 className="text-3xl font-bold leading-tight">Results</h2>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">{results}</div>
            <Button type="button" data-testid="runner-close" onClick={onClose} className={goalPill}>Back to the note</Button>
          </div>
        ) : test.fatigued && !protocol && !rowFor(test).fatigueProtocol ? (
          <div className="space-y-3" data-testid="runner-fatigue-ask">
            <h2 className="text-3xl font-bold leading-tight">{label(test)}</h2>
            <p className="text-base font-semibold">How was the athlete tired out?</p>
            <div className="flex flex-wrap gap-2">
              {PROTOCOLS.map((p) => <Button key={p.key} type="button" onClick={() => onProtocol(p.key)} className={goalPill}>{p.label}</Button>)}
            </div>
            <p className="text-sm text-[var(--muted)]">Asked once, used for every fatigued test today.</p>
          </div>
        ) : (
          <TestScreen
            key={`${test.measureId}|${test.fatigued}`}
            test={test}
            entry={entryOf(test)}
            involved={involved}
            row={rowFor(test)}
            target={targetText?.(test) ?? null}
            onApply={(row) => onChangeRow(test, row)}
            onNext={() => setIdx(next < 0 ? queue.length : next)}
            nextName={next < 0 ? null : label(queue[next]!)}
          />
        )}
      </div>
    </div>
  );
}

interface TestScreenProps {
  test: RunnerTest;
  entry: TestLibraryEntry;
  involved: Side;
  row: TestRow;
  target: { text: string; met: (lsi: number) => boolean } | null;
  onApply: (next: TestRow) => void;
  onNext: () => void;
  /** The next test still open; null when the results come next. */
  nextName: string | null;
}

const TOOLS: { id: string; label: string }[] = [{ id: 'hhd', label: 'Hand-held' }, { id: '1rm', label: '1RM' }, { id: 'isokinetic', label: 'Isokinetic' }];
const UNITS = ['N', 'kg', 'lb'];

function TestScreen({ test, entry, involved, row, target, onApply, onNext, nextName }: TestScreenProps) {
  const steps = useMemo(() => stepsFor(entry, involved), [entry, involved]);
  const [at, setAt] = useState(() => firstOpenStep(row, entry, steps));
  const step: RunnerStep | undefined = steps[at];
  const [buffer, setBuffer] = useState('');
  const strength = isStrengthMeasure(test.measureId);
  const [resumed] = useState(() => { const n = trialsDone(row, entry, involved); return n.done > 0 && n.done < n.total ? n : null; });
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

  const ord = sideOrder(involved);
  const trialSteps = steps.filter((s): s is Extract<RunnerStep, { type: 'trial' }> => s.type === 'trial');
  const legs = ord.map((s) => ({ side: s, mean: legNumber(row, s, test.measureId) }));
  const inv = legs.find((l) => l.side === involved)?.mean ?? null;
  const uninv = legs.find((l) => l.side !== involved)?.mean ?? null;
  const lsi = inv != null && uninv != null && uninv > 0 ? Math.round((inv / uninv) * 1000) / 10 : null;
  const unit = strength ? row.unit ?? entry.unit : entry.unit;
  const reached = lsi !== null && target ? target.met(lsi) : null;
  const timer = timerFor(entry);
  /** A faulted attempt only makes sense on a distance hop. */
  const noJump = entry.hop === true && entry.unit === 'cm';
  const done = at >= steps.length;
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3'];

  return (
    <div className="flex max-w-4xl flex-1 flex-col gap-4" data-testid="runner-test">
      <div>
        {resumed && <p role="status" data-testid="runner-resumed" className="mb-2 rounded-lg bg-[var(--teal-mist)] px-3 py-2 text-sm">Picked up where you stopped: {resumed.done} of {resumed.total} trials are saved.</p>}
        <p className="text-xs font-semibold text-[var(--muted)]">{entry.group}</p>
        <h2 className="text-3xl font-bold leading-tight">{testName(test.measureId)}{test.fatigued ? ', fatigued' : ''}</h2>
        <p className="max-w-xl text-sm text-[var(--muted)]">{entry.howTo}</p>
        {target && <p className="text-sm text-[var(--muted)]">Goal: {target.text} of the other leg</p>}
      </div>

      {strength && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2" data-testid="runner-strength">
          <div role="group" aria-label="Tool" className="flex flex-wrap gap-2">
            {TOOLS.map((t) => <Button key={t.id} type="button" aria-pressed={row.tool === t.id} className={goalChoice(row.tool === t.id)} onClick={() => onApply({ ...row, tool: t.id })}>{t.label}</Button>)}
          </div>
          <div role="group" aria-label="Unit" className="flex flex-wrap gap-2">
            {UNITS.map((u) => <Button key={u} type="button" aria-pressed={unit === u} className={goalChoice(unit === u)} onClick={() => onApply({ ...row, unit: u })}>{u}</Button>)}
          </div>
        </div>
      )}

      {trialSteps.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Trials">
          <span className="w-24 text-xs text-[var(--muted)]">Healthy leg first</span>
          {trialSteps.map((s) => {
            const v = stepValue(row, entry, s);
            const current = step === s || (step?.type === 'trial' && step.side === s.side && step.index === s.index);
            return (
              <span
                key={`${s.side}${s.index}`}
                className={`flex h-12 min-w-16 flex-col items-center justify-center rounded-lg border px-2 text-xs ${current ? 'border-2 border-[var(--teal-mid)] bg-[var(--teal-light)]' : 'border-[var(--border)] bg-[var(--surface)]'}`}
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
                  {SIDE_NAME[l.side].toUpperCase()}{l.side === involved ? ' · injured' : ' · healthy'}
                  {active && step?.type === 'trial' ? ` · trial ${step.index + 1}` : ''}
                </p>
                <p className="text-4xl font-bold">
                  {active && buffer !== '' ? buffer : l.mean != null ? fmt(l.mean) : '–'}
                  <span className="ml-2 text-lg font-normal text-[var(--muted)]">{unit}{active ? '' : lsiBasisOf(test.measureId) === 'peak' ? ' best' : ' mean'}</span>
                </p>
              </div>
            );
          })}
          <div className={`min-w-40 rounded-2xl p-4 ${reached === null ? 'bg-[var(--surface)] text-[var(--ink)]' : reached ? 'bg-[var(--teal-light)] text-[var(--teal-strong)]' : 'bg-[var(--amber-light)] text-[var(--amber-strong)]'}`}>
            <p className="text-sm font-semibold">Injured vs healthy so far</p>
            <p data-testid="runner-lsi" className="text-3xl font-bold">{lsi != null ? `${lsi}%` : '–'}</p>
            {reached !== null && <p className="text-caption">{reached ? 'Goal met' : 'Not there yet'}</p>}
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
            <Button type="button" data-testid="runner-next" className={`${smallKeyCls} !bg-[var(--teal-light)] text-[var(--teal-mid)]`} onClick={commitNumber}>Next ↵</Button>
            <Button type="button" className={`${keyCls} col-span-2`} onClick={() => setBuffer((b) => b + '0')}>0</Button>
            <Button type="button" className={keyCls} onClick={() => setBuffer((b) => (b.includes('.') ? b : (b === '' ? '0.' : b + '.')))}>.</Button>
            {strength ? <span aria-hidden="true" /> : <Button type="button" className={smallKeyCls} onClick={() => { flush(); setAt(steps.findIndex((s) => s.type === 'pain')); }}>Pain…</Button>}
          </div>
          {timer && <Timer key={at} mode={timer} onUse={(sec) => setBuffer(String(sec))} />}
        </div>
      )}

      <div className="flex flex-wrap gap-3 border-t border-[var(--border)] pt-3">
        <Button type="button" data-testid="runner-back" onClick={back} disabled={at === 0} className={`${chipCls} border-[var(--border)] disabled:opacity-40`}>← Back</Button>
        <Button type="button" data-testid="runner-save-next" onClick={saveAndNext} className={`${chipCls} border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white`}>
          {nextName ? `Save, next: ${nextName}` : 'Save and see results'}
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
            className={`${chipCls} ${quality === q.id ? 'border-2 border-[var(--teal-mid)] bg-[var(--teal-light)] font-bold text-[var(--teal-mid)]' : 'border-[var(--border)]'}`}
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
