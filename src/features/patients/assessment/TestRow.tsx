import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import type { TestRowV14 } from '@/domain/assessment/payload';
import {
  baselineFrom, lsiOf, meanOfTrials, otherSide, peakOfTrials, summariseReading, type WeightPoint,
} from '@/domain/sports/derive';
import { latestReading, readingsOf, type EpisodeNote } from '@/domain/sports/episode';
import { lsiTargetFor } from '@/domain/sports/batteryPlan';
import { measureDef } from '@/domain/sports/measures';
import { readMeasure } from '@/domain/sports/readMeasure';
import { EQUIPMENT_LABELS, type TestLibraryEntry, testName } from '@/domain/sports/testLibrary';
import type {
  FatigueProtocol, LandingEntry, LandingFault, LandingQuality, PathwayKind, PhaseNumber, Side, TestSideEntry,
} from '@/domain/sports/types';
import { assessmentInputCls, noSpinnerCls } from './AssessmentControls';

const QUALITIES: { key: LandingQuality; label: string }[] = [
  { key: 'good', label: 'Good' }, { key: 'fair', label: 'Fair' }, { key: 'poor', label: 'Poor' },
];
const FAULTS: { key: LandingFault; label: string }[] = [
  { key: 'knee_collapse', label: 'Knee collapse' },
  { key: 'stiff_landing', label: 'Stiff landing' },
  { key: 'trunk_lean', label: 'Trunk lean' },
];
const PROTOCOLS: { key: FatigueProtocol; label: string }[] = [
  { key: 'post_fitness_test', label: 'After a fitness test' },
  { key: 'two_min_block', label: '2-minute block' },
  { key: 'custom', label: 'Custom' },
];
const SIDE_NAME: Record<Side, string> = { R: 'Right', L: 'Left' };

type Slots = { R: string[]; L: string[]; V: string };

function toSlots(row: TestRowV14, n: number): Slots {
  const fill = (e: TestSideEntry | undefined) => {
    const t = e?.trials ?? (e?.value !== undefined ? [e.value] : []);
    return Array.from({ length: Math.max(n, t.length) }, (_, i) => (t[i] !== undefined ? String(t[i]) : ''));
  };
  return { R: fill(row.right), L: fill(row.left), V: row.value !== undefined ? String(row.value) : '' };
}

function parse(s: string): number | undefined {
  if (s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}
function numbers(xs: string[]): number[] {
  return xs.map(parse).filter((n): n is number => n !== undefined);
}

/** True when the row holds a result (a number, a grade or a landing rating). Pain, who measured and flags alone do not count. */
export function rowHasData(row: TestRowV14): boolean {
  const side = (e: TestSideEntry | undefined) => (e?.trials?.length ?? 0) > 0 || e?.value !== undefined;
  const landing = (l: LandingEntry | undefined) => !!l && (!!l.quality || (l.faults?.length ?? 0) > 0);
  return side(row.right) || side(row.left) || row.value !== undefined || !!row.grade || landing(row.landing?.R) || landing(row.landing?.L);
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

type Band = 'red' | 'amber' | 'green';
const BAND_TEXT: Record<Band, string> = { red: 'Low', amber: 'Borderline', green: 'Good' };
const BAND_COLOUR: Record<Band, string> = { red: 'var(--rust)', amber: 'var(--amber)', green: 'var(--moss)' };
function bandOf(lsi: number): Band {
  return lsi < 80 ? 'red' : lsi < 90 ? 'amber' : 'green';
}

function Dot({ band }: { band: Band }) {
  return <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: BAND_COLOUR[band] }} />;
}

const smallBtn =
  'inline-flex min-h-11 items-center justify-center rounded-lg border px-3 text-label font-medium transition-colors disabled:opacity-50';
const onCls = 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white';
const offCls = 'border-[var(--border)] bg-[var(--surface)] text-[#5c6469] hover:bg-[var(--paper)]';

export interface TestRowProps {
  entry: TestLibraryEntry;
  row: TestRowV14;
  /** Null when no involved side is known yet. */
  involved: Side | null;
  episode: readonly EpisodeNote[];
  weights: WeightPoint[];
  noteWeightKg?: number;
  surgeryDate?: string | null;
  /** YYYY-MM-DD, this note's clinical date. */
  today: string;
  pathway?: { kind: PathwayKind; phase: PhaseNumber };
  readOnly: boolean;
  /** True when the same test already has a fatigued (or fresh) row, so the fatigued switch would collide. */
  fatiguedLocked?: boolean;
  onChange: (next: TestRowV14) => void;
  onRemove: () => void;
  onAddFatiguedRepeat?: () => void;
}

export function TestRow(props: TestRowProps) {
  const { entry, row, involved, episode, weights, noteWeightKg, surgeryDate, today, pathway, readOnly } = props;
  const name = testName(entry.measureId);
  const single = isSingle(entry);
  const numericLegs = entry.measureId !== 'movement.slsquat' && !single;
  const [slots, setSlots] = useState<Slots>(() => toSlots(row, entry.trials));
  const [showHow, setShowHow] = useState(false);

  // Undo / reload: when the stored numbers no longer match what is typed, take the stored ones.
  const storedKey = JSON.stringify([row.right?.trials ?? row.right?.value, row.left?.trials ?? row.left?.value, row.value]);
  const typedKey = JSON.stringify([
    numbers(slots.R).length ? numbers(slots.R) : undefined,
    numbers(slots.L).length ? numbers(slots.L) : undefined,
    parse(slots.V),
  ]);
  useEffect(() => {
    if (storedKey !== typedKey) setSlots(toSlots(row, entry.trials));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedKey]);

  function commit(next: Slots, patch: Partial<TestRowV14> = {}) {
    setSlots(next);
    const base: TestRowV14 = { ...row, ...patch };
    delete base.right; delete base.left; delete base.value;
    // Trials are stored in the order typed with blank slots left out (the reader ignores gaps anyway), so on reload they fill the first boxes.
    const r = numbers(next.R); const l = numbers(next.L);
    const v = parse(next.V);
    const out: TestRowV14 = {
      ...base,
      ...(numericLegs && r.length ? { right: { trials: r } } : {}),
      ...(numericLegs && l.length ? { left: { trials: l } } : {}),
      ...(single && v !== undefined ? { value: v } : {}),
    };
    // Drop keys that were cleared, so the stored row only holds what was entered.
    const clean = Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as TestRowV14;
    props.onChange(clean);
  }
  const patchRow = (patch: Partial<TestRowV14>) => commit(slots, patch);

  function setTrial(side: Side, i: number, text: string) {
    const arr = [...slots[side]];
    arr[i] = text;
    commit({ ...slots, [side]: arr });
  }

  function setLanding(side: Side, next: LandingEntry) {
    const cur = { ...(row.landing ?? {}) };
    if (!next.quality && !(next.faults?.length)) delete cur[side];
    else cur[side] = next;
    commit(slots, { landing: cur.R || cur.L ? cur : undefined });
  }

  // ---- derived numbers: always through the engine ----
  const reading = useMemo(
    () => readMeasure(
      {
        id: 'live', updatedAt: today,
        assessmentPayload: { ...(noteWeightKg ? { generalHealth: { weightKg: noteWeightKg } } : {}), objective: { tests: [row] } },
      },
      entry.measureId, { date: today, fatigued: !!row.fatigued },
    ),
    [row, entry.measureId, today, noteWeightKg],
  );
  const baseline = useMemo(
    () => (involved ? baselineFrom(readingsOf(episode, entry.measureId), involved, surgeryDate) : null),
    [episode, entry.measureId, involved, surgeryDate],
  );
  const summary = reading && involved ? summariseReading(reading, involved, baseline, weights) : null;
  const last = useMemo(() => {
    const r = latestReading(episode, entry.measureId, undefined, !!row.fatigued);
    if (!r) return null;
    const l = involved ? lsiOf(r, involved).lsi : null;
    return { date: r.date, lsi: l, value: r.value };
  }, [episode, entry.measureId, involved, row.fatigued]);
  const target = pathway ? lsiTargetFor(pathway.kind, pathway.phase, entry.measureId, !!row.fatigued) : null;

  const tested = rowHasData(row);
  const lsi = summary?.lsi.lsi ?? null;
  const unit = entry.unit;
  const first: Side[] = involved && entry.hop ? [otherSide(involved), involved] : ['R', 'L'];
  const hasLsiScoring = entry.measureId !== 'movement.slsquat' && !single;

  return (
    <div data-testid={`test-row-${entry.measureId}${row.fatigued ? '-fatigued' : ''}`} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-display text-sm font-semibold text-[var(--ink)]">
          {name}{row.fatigued ? ' (fatigued)' : ''}
        </h4>
        <Button
          type="button"
          aria-label={`How to do ${name}`}
          aria-expanded={showHow}
          onClick={() => setShowHow((v) => !v)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-sm text-[var(--teal)] hover:bg-[var(--teal-mist)]"
        >
          ⓘ
        </Button>
        <span className="text-xs text-[var(--muted)]">
          {entry.equipment.map((e) => EQUIPMENT_LABELS[e]).join(' · ')}
        </span>
        {!tested && <span data-testid="state-not-tested" className="rounded-full bg-[var(--slate-light)] px-2 py-0.5 text-xs font-medium text-[var(--slate)]">Not tested</span>}
        {!readOnly && (
          <Button type="button" aria-label={`Remove ${name}`} onClick={props.onRemove} className="ml-auto inline-flex min-h-11 items-center px-3 text-xs text-[var(--muted)] hover:text-[var(--ink)]">
            Remove
          </Button>
        )}
      </div>
      {showHow && <p className="mt-1 text-xs text-[var(--muted)]">{entry.howTo}</p>}
      {entry.hop && (
        <p className="mt-1 text-xs text-[var(--muted)]">
          Do one practice hop first (not recorded), then {entry.trials} trials per leg. Uninvolved leg first.
        </p>
      )}

      {numericLegs && (
        <div className="mt-2 grid gap-3 tab:grid-cols-2">
          {first.map((side) => {
            const nums = numbers(slots[side]);
            const mean = meanOfTrials(nums);
            const peak = peakOfTrials(nums);
            return (
              <div key={side}>
                <div className="mb-1 text-xs font-semibold text-[var(--muted)]">{SIDE_NAME[side]}{involved === side ? ' (involved)' : ''}</div>
                <div className="flex flex-wrap items-center gap-2">
                  {slots[side].map((val, i) => (
                    <input
                      key={i}
                      type="number"
                      inputMode="decimal"
                      aria-label={`${name} ${SIDE_NAME[side]} trial ${i + 1}`}
                      disabled={readOnly}
                      value={val}
                      onChange={(e) => setTrial(side, i, e.target.value)}
                      className={`${assessmentInputCls} ${noSpinnerCls} !min-h-11 !w-24 text-right text-lg font-semibold tabular-nums`}
                    />
                  ))}
                  <span className="text-xs text-[var(--muted)]">{unit}</span>
                </div>
                {mean !== null && (
                  <div className="mt-1 text-xs tabular-nums text-[var(--ink)]" data-testid={`mean-${side}`}>
                    mean {fmt(mean)} · peak {fmt(peak ?? mean)} {unit}
                    {summary?.[side === 'R' ? 'right' : 'left']?.perKg && (
                      <> · {summary[side === 'R' ? 'right' : 'left']!.perKg!.value} {summary[side === 'R' ? 'right' : 'left']!.perKg!.unit}</>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {single && (
        <div className="mt-2 flex items-center gap-2">
          <input
            type="number"
            inputMode="decimal"
            aria-label={`${name} result`}
            disabled={readOnly}
            value={slots.V}
            onChange={(e) => commit({ ...slots, V: e.target.value })}
            className={`${assessmentInputCls} ${noSpinnerCls} !min-h-11 !w-28 text-right text-lg font-semibold tabular-nums`}
          />
          <span className="text-xs text-[var(--muted)]">{unit}</span>
          {last && last.value !== undefined && (
            <span className="text-xs tabular-nums text-[var(--muted)]">last {fmt(last.value)} {unit}</span>
          )}
        </div>
      )}

      {hasLsiScoring && (tested || last) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
          {!involved && <span className="text-xs text-[var(--muted)]">Choose the involved side to see LSI.</span>}
          {involved && summary && lsi !== null && (
            <span data-testid="lsi-line" className="inline-flex items-center gap-1.5 font-semibold">
              <Dot band={bandOf(lsi)} />
              LSI {fmt(lsi)}% <span className="font-normal">{BAND_TEXT[bandOf(lsi)]}</span>
              {summary.lsi.upperFlag && <span className="font-normal text-[var(--amber-strong)]"> · above 110%: check the other leg</span>}
            </span>
          )}
          {involved && summary && lsi === null && summary.lsi.status !== 'one_leg_missing' && tested && (
            <span className="text-xs text-[var(--amber-strong)]">LSI not shown: the two legs used a different tool, position or unit.</span>
          )}
          {summary && summary.lsiVsBaseline !== null && <span data-testid="vs-base">vs base {fmt(summary.lsiVsBaseline)}%</span>}
          {involved && tested && summary && summary.noBaseline && lsi !== null && (
            <span className="text-xs text-[var(--muted)]">no healthy baseline yet (compared with the other leg only)</span>
          )}
          {target && <span data-testid="target-line">target {target.text}</span>}
          {target && tested && lsi !== null && (
            <span data-testid="target-state" className="inline-flex items-center gap-1 font-medium">
              <Dot band={target.met(lsi) ? 'green' : bandOf(lsi) === 'green' ? 'amber' : bandOf(lsi)} />
              {target.met(lsi) ? 'Target met' : 'Target not met'}
            </span>
          )}
          {last && last.lsi !== null && <span className="text-xs text-[var(--muted)]">last {fmt(last.lsi)}%</span>}
          {tested && summary?.weight.source === 'missing' && ['n', 'kg', 'lb'].includes((row.unit ?? entry.unit).toLowerCase()) && (
            <span className="text-xs text-[var(--amber-strong)]">no body weight for per-kg</span>
          )}
        </div>
      )}

      {entry.landing && (
        <div className="mt-2 grid gap-3 tab:grid-cols-2">
          {first.map((side) => {
            const l = row.landing?.[side] ?? {};
            return (
              <div key={side} role="group" aria-label={`${name} ${SIDE_NAME[side]} landing`}>
                <div className="mb-1 text-xs font-semibold text-[var(--muted)]">{SIDE_NAME[side]} landing</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUALITIES.map((q) => (
                    <Button
                      key={q.key}
                      type="button"
                      disabled={readOnly}
                      aria-pressed={l.quality === q.key}
                      onClick={() => setLanding(side, { ...l, quality: l.quality === q.key ? undefined : q.key })}
                      className={`${smallBtn} ${l.quality === q.key ? onCls : offCls}`}
                    >
                      {q.label}
                    </Button>
                  ))}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {FAULTS.map((f) => {
                    const on = l.faults?.includes(f.key) ?? false;
                    return (
                      <Button
                        key={f.key}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={on}
                        onClick={() => {
                          const faults = on ? (l.faults ?? []).filter((x) => x !== f.key) : [...(l.faults ?? []), f.key];
                          setLanding(side, { ...l, faults: faults.length ? faults : undefined });
                        }}
                        className={`${smallBtn} ${on ? onCls : offCls}`}
                      >
                        {f.label}
                      </Button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-[var(--border)] pt-2">
        <label className="text-xs text-[var(--muted)]">
          Pain during the test (0 to 10)
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={10}
            aria-label={`${name} pain during test`}
            disabled={readOnly}
            value={row.pain ?? ''}
            onChange={(e) => {
              const v = parse(e.target.value);
              patchRow({ pain: v === undefined ? undefined : Math.min(10, Math.max(0, v)) });
            }}
            className={`${assessmentInputCls} ${noSpinnerCls} !min-h-11 !w-20 mt-0.5 text-right`}
          />
        </label>
        <Button
          type="button"
          disabled={readOnly || props.fatiguedLocked}
          aria-pressed={!!row.fatigued}
          aria-label={`${name} fatigued`}
          title={props.fatiguedLocked ? 'There is already a row for this test in that state' : undefined}
          onClick={() => patchRow({ fatigued: row.fatigued ? undefined : true, fatigueProtocol: undefined })}
          className={`${smallBtn} ${row.fatigued ? onCls : offCls}`}
        >
          Fatigued
        </Button>
        {row.fatigued && PROTOCOLS.map((p) => (
          <Button
            key={p.key}
            type="button"
            disabled={readOnly}
            aria-pressed={row.fatigueProtocol === p.key}
            onClick={() => patchRow({ fatigueProtocol: row.fatigueProtocol === p.key ? undefined : p.key })}
            className={`${smallBtn} ${row.fatigueProtocol === p.key ? onCls : offCls}`}
          >
            {p.label}
          </Button>
        ))}
        {!readOnly && !row.fatigued && tested && props.onAddFatiguedRepeat && entry.hop && (
          <Button type="button" onClick={props.onAddFatiguedRepeat} className={`${smallBtn} ${offCls}`}>
            Add fatigued repeat
          </Button>
        )}
        <label className="text-xs text-[var(--muted)]">
          Measured by
          <input
            type="text"
            aria-label={`${name} measured by`}
            disabled={readOnly}
            value={row.measuredBy ?? ''}
            onChange={(e) => patchRow({ measuredBy: e.target.value === '' ? undefined : e.target.value })}
            className={`${assessmentInputCls} !min-h-11 !w-32 mt-0.5`}
          />
        </label>
        {entry.tools.length > 0 && (
          <label className="text-xs text-[var(--muted)]">
            Tool
            <select
              aria-label={`${name} tool`}
              disabled={readOnly}
              value={row.tool ?? ''}
              onChange={(e) => patchRow({ tool: e.target.value === '' ? undefined : e.target.value })}
              className="mt-0.5 block min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm"
            >
              <option value="">Not set</option>
              {entry.tools.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

/** Time and pass/fail tests have one value; the hops, endurance and balance tests have a right and a left. */
function isSingle(entry: TestLibraryEntry): boolean {
  return measureDef(entry.measureId)?.sides === 'single';
}
