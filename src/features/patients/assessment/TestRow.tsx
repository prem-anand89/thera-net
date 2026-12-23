import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import type { TestRowV14 } from '@/domain/assessment/payload';
import {
  conditionsKey, sebtAnteriorDiff, sebtAnteriorDiffNote, sebtLeg, sebtPercentOfLegLength, vestibularLegResult,
} from '@/domain/sports/balance';
import {
  baselineFrom, lsiOf, meanOfTrials, otherSide, peakOfTrials, summariseReading, type WeightPoint,
} from '@/domain/sports/derive';
import { readingsOf, type EpisodeNote } from '@/domain/sports/episode';
import { SPORT_FITNESS } from '@/domain/sports/aclTemplate';
import { lsiTargetFor } from '@/domain/sports/batteryPlan';
import { floorMet } from '@/domain/sports/gates';
import { compareValue } from '@/domain/sports/derive';
import { measureDef } from '@/domain/sports/measures';
import { readMeasure } from '@/domain/sports/readMeasure';
import { EQUIPMENT_LABELS, type TestLibraryEntry, testName } from '@/domain/sports/testLibrary';
import type {
  FatigueProtocol, HeadTurnResult, LandingEntry, LandingFault, LandingQuality, LsiTargetPct, PathwayKind, PhaseNumber,
  SebtDirections, Side, StanceConditions, TestSideEntry, TrialSlot, VestibularLeg,
} from '@/domain/sports/types';
import { buildTrend } from '@/domain/sports/trend';
import { assessmentInputCls, noSpinnerCls } from './AssessmentControls';
import { TrendSheet } from './TrendSheet';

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
  { key: 'to_7_10_fatigue', label: 'To 7/10 fatigue' },
  { key: 'custom', label: 'Custom' },
];
const SIDE_NAME: Record<Side, string> = { R: 'Right', L: 'Left' };

/** A typed slot: '' (empty), 'nojump' (a faulted attempt) or the number as typed. */
const NO_JUMP = 'nojump';
type Slots = { R: string[]; L: string[]; V: string };

function toSlots(row: TestRowV14, n: number): Slots {
  const fill = (e: TestSideEntry | undefined) => {
    if (e?.slots && e.slots.length > 0) {
      const t = e.slots.map((x) => (x === NO_JUMP ? NO_JUMP : typeof x === 'number' ? String(x) : ''));
      return Array.from({ length: Math.max(n, t.length) }, (_, i) => t[i] ?? '');
    }
    const t = e?.trials ?? (e?.value !== undefined ? [e.value] : []);
    return Array.from({ length: Math.max(n, t.length) }, (_, i) => (t[i] !== undefined ? String(t[i]) : ''));
  };
  return { R: fill(row.right), L: fill(row.left), V: row.value !== undefined ? String(row.value) : '' };
}

/**
 * What a side stores from its typed slots: `trials` is the valid numbers in order (what readers use); `slots` keeps
 * empty and "No jump" slots in place and is stored only when a slot is not a plain number, so a faulted trial 2 never
 * shifts trial 3 into slot 2.
 */
function sideFromSlots(xs: string[]): { trials: number[]; slots?: TrialSlot[] } {
  const trials = numbers(xs);
  const all: TrialSlot[] = xs.map((x) => (x === NO_JUMP ? NO_JUMP : (parse(x) ?? null)));
  while (all.length > 0 && all[all.length - 1] === null) all.pop();
  const plain = all.every((x) => typeof x === 'number');
  return { trials, ...(plain ? {} : { slots: all }) };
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
export function rowHasResult(row: TestRowV14): boolean {
  const side = (e: TestSideEntry | undefined) =>
    (e?.trials?.length ?? 0) > 0 || e?.value !== undefined ||
    (['ant', 'pm', 'pl'] as const).some((d) => (e?.directions?.[d]?.length ?? 0) > 0);
  const vest = (l: VestibularLeg | undefined) => !!l && (!!l.sideToSide || !!l.upDown);
  const landing = (l: LandingEntry | undefined) => !!l && (!!l.quality || (l.faults?.length ?? 0) > 0);
  return side(row.right) || side(row.left) || row.value !== undefined || !!row.grade || landing(row.landing?.R) || landing(row.landing?.L) ||
    vest(row.vestibular?.R) || vest(row.vestibular?.L);
}

/** True when there is something to keep: a result, or a before-the-injury figure typed ahead of it. */
export function rowHasData(row: TestRowV14): boolean {
  return rowHasResult(row) || row.preInjury !== undefined;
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
  /** Injury / onset date: anchors the healthy baseline when there is no surgery date. */
  injuryDate?: string | null;
  /** YYYY-MM-DD, this note's clinical date. */
  today: string;
  pathway?: { kind: PathwayKind; phase: PhaseNumber; lsiTarget?: LsiTargetPct };
  readOnly: boolean;
  /** True when the same test already has a fatigued (or fresh) row, so the fatigued switch would collide. */
  fatiguedLocked?: boolean;
  onChange: (next: TestRowV14) => void;
  onRemove: () => void;
  onAddFatiguedRepeat?: () => void;
}

export function TestRow(props: TestRowProps) {
  const { entry, row, involved, episode, weights, noteWeightKg, surgeryDate, injuryDate, today, pathway, readOnly } = props;
  const name = testName(entry.measureId);
  const single = isSingle(entry);
  /** A question asked, not a test performed: no pain, tool or fatigue to record. */
  const isAsked = entry.measureId === 'knee.givingway';
  const isSebt = entry.measureId === 'balance.sebt';
  const isVestibular = entry.measureId === 'balance.vestibular';
  const numericLegs = entry.measureId !== 'movement.slsquat' && !single && !isSebt && !isVestibular;
  const [slots, setSlots] = useState<Slots>(() => toSlots(row, entry.trials));
  const [showHow, setShowHow] = useState(false);

  // Undo / reload: when the stored numbers no longer match what is typed, take the stored ones.
  // An empty `trials: []` (a side of only "No jump" slots) counts as no trials, as the typed side below does, or it would reset the slots.
  const sideKey = (e: TestSideEntry | undefined) => [e?.trials?.length ? e.trials : e?.value, e?.slots];
  const storedKey = JSON.stringify([sideKey(row.right), sideKey(row.left), row.value]);
  const typedSide = (xs: string[]) => {
    const t = sideFromSlots(xs);
    return [t.trials.length ? t.trials : undefined, t.slots];
  };
  const typedKey = JSON.stringify([typedSide(slots.R), typedSide(slots.L), parse(slots.V)]);
  useEffect(() => {
    if (storedKey !== typedKey) setSlots(toSlots(row, entry.trials));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedKey]);

  function commit(next: Slots, patch: Partial<TestRowV14> = {}) {
    setSlots(next);
    const base: TestRowV14 = { ...row, ...patch };
    const usesSlots = numericLegs || single;
    if (usesSlots) { delete base.right; delete base.left; delete base.value; }
    // Valid trials are stored in the order typed; empty and "No jump" slots are kept in `slots` so they stay in place.
    const r = sideFromSlots(next.R); const l = sideFromSlots(next.L);
    const v = parse(next.V);
    const out: TestRowV14 = {
      ...base,
      ...(numericLegs && (r.trials.length || r.slots) ? { right: r } : {}),
      ...(numericLegs && (l.trials.length || l.slots) ? { left: l } : {}),
      ...(single && v !== undefined ? { value: v } : {}),
    };
    // Drop keys that were cleared, so the stored row only holds what was entered.
    const clean = Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as TestRowV14;
    props.onChange(clean);
  }
  const patchRow = (patch: Partial<TestRowV14>) => commit(slots, patch);

  /** Star excursion: one leg's reaches changed (empty legs are dropped). */
  function setDirections(side: Side, dirs: SebtDirections) {
    const has = (['ant', 'pm', 'pl'] as const).some((d) => (dirs[d]?.length ?? 0) > 0);
    const key = side === 'R' ? 'right' : 'left';
    const next: TestRowV14 = { ...row };
    if (has) next[key] = { directions: dirs }; else delete next[key];
    props.onChange(next);
  }

  function setVestibular(side: Side, leg: VestibularLeg) {
    const cur = { ...(row.vestibular ?? {}) };
    if (!leg.sideToSide && !leg.upDown) delete cur[side]; else cur[side] = leg;
    patchRow({ vestibular: cur.R || cur.L ? cur : undefined });
  }

  function setConditions(next: StanceConditions) {
    const c: StanceConditions = {
      ...(next.eyes ? { eyes: next.eyes } : {}), ...(next.surface ? { surface: next.surface } : {}),
    };
    patchRow({ conditions: conditionsKey(c) ? c : undefined });
  }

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
  // Like with like: an earlier reading or the baseline is only used when taken under the same stance conditions.
  const condKey = conditionsKey(row.conditions);
  const sameConditions = (r: { conditions?: string }) => (r.conditions ?? undefined) === condKey;
  const baseline = useMemo(
    () => (involved ? baselineFrom(readingsOf(episode, entry.measureId).filter(sameConditions), involved, surgeryDate, injuryDate) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [episode, entry.measureId, involved, surgeryDate, injuryDate, condKey],
  );
  const summary = reading && involved ? summariseReading(reading, involved, baseline, weights) : null;
  const last = useMemo(() => {
    const all = readingsOf(episode, entry.measureId).filter((r) => !!r.fatigued === !!row.fatigued && sameConditions(r));
    const r = all[all.length - 1];
    if (!r) return null;
    const l = involved ? lsiOf(r, involved).lsi : null;
    return { date: r.date, lsi: l, value: r.value, preInjury: [...all].reverse().find((x) => x.preInjury !== undefined)?.preInjury };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episode, entry.measureId, involved, row.fatigued, condKey]);
  const [showTrend, setShowTrend] = useState(false);
  const target = pathway ? lsiTargetFor(pathway.kind, pathway.phase, entry.measureId, !!row.fatigued, pathway.lsiTarget) : null;

  const tested = rowHasResult(row);
  const trend = useMemo(
    () => (showTrend
      ? buildTrend({
        episode, measureId: entry.measureId, involved, surgeryDate, injuryDate, fatigued: !!row.fatigued,
        live: tested ? reading : null,
        targetLsi: target && measureDef(entry.measureId)?.scoring === 'lsi' ? target.threshold : null,
      })
      : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showTrend, episode, entry.measureId, involved, surgeryDate, injuryDate, row, tested, target?.threshold],
  );
  // Absolute floor (endurance): the value of each recorded leg, compared on its own, beside the LSI.
  const floorLegs = target?.floor && reading
    ? (['R', 'L'] as const).flatMap((sd) => { const e = sd === 'R' ? reading.right : reading.left; return e ? [compareValue(e, entry.measureId)] : []; })
    : [];
  const lsi = summary?.lsi.lsi ?? null;
  const unit = entry.unit;
  const first: Side[] = involved && entry.hop ? [otherSide(involved), involved] : ['R', 'L'];
  const hasLsiScoring = entry.measureId !== 'movement.slsquat' && !single && !isVestibular;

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

      {entry.measureId === 'balance.unipedal' && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={`${name} conditions`}>
          {([
            ['eyes', 'open', 'Eyes open'], ['eyes', 'closed', 'Eyes closed'],
            ['surface', 'firm', 'Firm surface'], ['surface', 'foam', 'Foam'],
          ] as const).map(([field, val, label]) => {
            const current = (field === 'eyes' ? row.conditions?.eyes ?? 'open' : row.conditions?.surface ?? 'firm') === val;
            return (
              <Button
                key={val}
                type="button"
                disabled={readOnly}
                aria-pressed={current}
                onClick={() => setConditions({ ...row.conditions, [field]: val })}
                className={`${smallBtn} ${current ? onCls : offCls}`}
              >
                {label}
              </Button>
            );
          })}
        </div>
      )}
      {entry.norms && entry.norms.length > 0 && (
        <p data-testid="norms-line" className="mt-1 text-xs text-[var(--muted)]">
          Typical: {entry.norms.map((n) => `${n.text} (${n.source})`).join('; ')}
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
                  {slots[side].map((val, i) => {
                    const faulted = val === NO_JUMP;
                    return (
                      <span key={i} className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          inputMode="decimal"
                          aria-label={`${name} ${SIDE_NAME[side]} trial ${i + 1}`}
                          disabled={readOnly || faulted}
                          placeholder={faulted ? 'No jump' : undefined}
                          value={faulted ? '' : val}
                          onChange={(e) => setTrial(side, i, e.target.value)}
                          className={`${assessmentInputCls} ${noSpinnerCls} !min-h-11 !w-24 text-right text-lg font-semibold tabular-nums`}
                        />
                        {entry.hop && (
                          <Button
                            type="button"
                            disabled={readOnly}
                            aria-pressed={faulted}
                            aria-label={`${name} ${SIDE_NAME[side]} trial ${i + 1} no jump`}
                            onClick={() => setTrial(side, i, faulted ? '' : NO_JUMP)}
                            className={`${smallBtn} !px-2 ${faulted ? onCls : offCls}`}
                          >
                            No jump
                          </Button>
                        )}
                      </span>
                    );
                  })}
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

      {isSebt && (
        <SebtInputs
          name={name}
          unit={unit}
          row={row}
          first={first}
          involved={involved}
          readOnly={readOnly}
          onDirections={setDirections}
          onLegLength={(v) => patchRow({ legLengthCm: v })}
        />
      )}

      {isVestibular && (
        <div className="mt-2 grid gap-3 tab:grid-cols-2">
          {first.map((side) => {
            const leg = row.vestibular?.[side] ?? {};
            const result = vestibularLegResult(leg);
            const items: { key: keyof VestibularLeg; label: string }[] = [
              { key: 'sideToSide', label: 'Head turns side to side' },
              { key: 'upDown', label: 'Head nods up and down' },
            ];
            return (
              <div key={side} role="group" aria-label={`${name} ${SIDE_NAME[side]}`}>
                <div className="mb-1 text-xs font-semibold text-[var(--muted)]">{SIDE_NAME[side]}{involved === side ? ' (involved)' : ''}</div>
                {items.map((it) => (
                  <div key={it.key} className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="min-w-40 text-xs text-[var(--ink)]">{it.label}</span>
                    {(['pass', 'fail'] as HeadTurnResult[]).map((r) => (
                      <Button
                        key={r}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={leg[it.key] === r}
                        aria-label={`${name} ${SIDE_NAME[side]} ${it.label} ${r === 'pass' ? 'Pass' : 'Fail'}`}
                        onClick={() => setVestibular(side, { ...leg, [it.key]: leg[it.key] === r ? undefined : r })}
                        className={`${smallBtn} ${leg[it.key] === r ? onCls : offCls}`}
                      >
                        {r === 'pass' ? 'Pass' : 'Fail'}
                      </Button>
                    ))}
                  </div>
                ))}
                {result && (
                  <div data-testid={`vestibular-${side}`} className="text-xs font-semibold text-[var(--ink)]">
                    {SIDE_NAME[side]} leg: {result === 'pass' ? 'Pass' : 'Fail'}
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
            <Button type="button" data-testid="open-trend" onClick={() => setShowTrend(true)} className="inline-flex min-h-11 items-center text-xs tabular-nums text-[var(--teal-mid)] underline">
              last {fmt(last.value)} {unit}
            </Button>
          )}
        </div>
      )}

      {SPORT_FITNESS.includes(entry.measureId) && (
        <FitnessResult name={name} unit={unit} row={row} lastPreInjury={last?.preInjury} readOnly={readOnly} onPatch={patchRow} />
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
            <span className="text-xs text-[var(--amber-strong)]">LSI not shown: the two legs used a different tool, position, test condition or unit.</span>
          )}
          {summary && summary.lsiVsBaseline !== null && <span data-testid="vs-base">vs base {fmt(summary.lsiVsBaseline)}%</span>}
          {involved && tested && summary && summary.noBaseline && lsi !== null && (
            <span className="text-xs text-[var(--muted)]">no healthy baseline yet (compared with the other leg only)</span>
          )}
          {target && <span data-testid="target-line">target {target.text}{target.floorText ? ` · ${target.floorText}` : ''}</span>}
          {target?.floor && tested && floorLegs.length > 0 && floorLegs.some((v) => !floorMet(v, target.floor!)) && (
            <span data-testid="floor-note" className="text-xs text-[var(--amber-strong)]">
              {floorLegs.map((v) => fmt(v)).join(' / ')} {unit}: below {target.floorText}
            </span>
          )}
          {target && tested && lsi !== null && (
            <span data-testid="target-state" className="inline-flex items-center gap-1 font-medium">
              <Dot band={target.met(lsi) ? 'green' : bandOf(lsi) === 'green' ? 'amber' : bandOf(lsi)} />
              {target.met(lsi) ? 'Target met' : 'Target not met'}
            </span>
          )}
          {last && last.lsi !== null && (
            <Button type="button" data-testid="open-trend" onClick={() => setShowTrend(true)} className="inline-flex min-h-11 items-center text-xs text-[var(--teal-mid)] underline">
              last {fmt(last.lsi)}%
            </Button>
          )}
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

      {!isAsked && <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-[var(--border)] pt-2">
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
      </div>}
      {showTrend && trend && <TrendSheet title={name} series={trend} involved={involved} onClose={() => setShowTrend(false)} />}
    </div>
  );
}

/**
 * A sport fitness test's outcome: the physio chooses Pass or Fail. The athlete's own result before the injury is optional
 * and only sits beside today's figure to help the choice (an earlier note's value is used until one is typed here).
 */
export function FitnessResult({ name, unit, row, lastPreInjury, readOnly, onPatch }: {
  name: string;
  unit: string;
  row: TestRowV14;
  lastPreInjury?: number;
  readOnly: boolean;
  onPatch: (patch: Partial<TestRowV14>) => void;
}) {
  const before = row.preInjury ?? lastPreInjury;
  return (
    <div className="mt-2 flex flex-wrap items-end gap-3">
      <div role="group" aria-label={`${name} outcome`} className="flex gap-1.5">
        {(['Pass', 'Fail'] as const).map((g) => (
          <Button key={g} type="button" disabled={readOnly} aria-pressed={row.grade === g} onClick={() => onPatch({ grade: row.grade === g ? undefined : g })} className={`${smallBtn} ${row.grade === g ? onCls : offCls}`}>
            {g}
          </Button>
        ))}
      </div>
      <label className="text-xs text-[var(--muted)]">
        Before the injury, if known ({unit})
        <input
          type="number"
          inputMode="decimal"
          aria-label={`${name} before the injury`}
          disabled={readOnly}
          value={row.preInjury ?? ''}
          placeholder={lastPreInjury !== undefined ? fmt(lastPreInjury) : undefined}
          onChange={(e) => onPatch({ preInjury: parse(e.target.value) })}
          className={`${assessmentInputCls} ${noSpinnerCls} !min-h-11 !w-28 mt-0.5 text-right`}
        />
      </label>
      {before !== undefined && before > 0 && row.value !== undefined && (
        <span data-testid="vs-pre-injury" className="pb-3 text-xs tabular-nums text-[var(--ink)]">{Math.round((row.value / before) * 100)}% of the {fmt(before)} {unit} before the injury</span>
      )}
    </div>
  );
}

/**
 * Star excursion inputs: one box per direction per leg (the best reach in cm, written as a one-element array); the
 * composite and leg-length percent show under each leg. Older rows with several trials per direction display their best.
 * The full-screen Test runner (Step 2) may capture individual trials and write the best reach here.
 */
function SebtInputs({
  name, unit, row, first, involved, readOnly, onDirections, onLegLength,
}: {
  name: string;
  unit: string;
  row: TestRowV14;
  first: Side[];
  involved: Side | null;
  readOnly: boolean;
  onDirections: (side: Side, dirs: SebtDirections) => void;
  onLegLength: (cm: number | undefined) => void;
}) {
  const DIRS: { key: keyof SebtDirections; label: string }[] = [
    { key: 'ant', label: 'Anterior' }, { key: 'pm', label: 'Posteromedial' }, { key: 'pl', label: 'Posterolateral' },
  ];
  type Draft = Record<keyof SebtDirections, string>;
  const fromRow = (side: Side): Draft => {
    const leg = sebtLeg((side === 'R' ? row.right : row.left)?.directions);
    const f = (v: number | null) => (v === null ? '' : String(v));
    return { ant: f(leg.ant), pm: f(leg.pm), pl: f(leg.pl) };
  };
  const toDirs = (d: Draft): SebtDirections => {
    const out: SebtDirections = {};
    for (const k of ['ant', 'pm', 'pl'] as const) {
      const n = parse(d[k]);
      if (n !== undefined) out[k] = [n];
    }
    return out;
  };
  const [draft, setDraft] = useState<Record<Side, Draft>>(() => ({ R: fromRow('R'), L: fromRow('L') }));
  const bests = (d: SebtDirections | undefined) => {
    const l = sebtLeg(d);
    return [l.ant, l.pm, l.pl];
  };
  const storedKey = JSON.stringify([bests(row.right?.directions), bests(row.left?.directions)]);
  const typedKey = JSON.stringify([bests(toDirs(draft.R)), bests(toDirs(draft.L))]);
  useEffect(() => {
    if (storedKey !== typedKey) setDraft({ R: fromRow('R'), L: fromRow('L') });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedKey]);

  function set(side: Side, dir: keyof SebtDirections, text: string) {
    const next = { ...draft, [side]: { ...draft[side], [dir]: text } };
    setDraft(next);
    onDirections(side, toDirs(next[side]));
  }

  const legs = { R: sebtLeg(row.right?.directions), L: sebtLeg(row.left?.directions) };
  const diff = sebtAnteriorDiff(legs.R, legs.L);
  const diffNote = sebtAnteriorDiffNote(diff);
  return (
    <div className="mt-2 space-y-2">
      <div className="grid gap-3 tab:grid-cols-2">
        {first.map((side) => {
          const leg = legs[side];
          const pct = sebtPercentOfLegLength(leg.composite, row.legLengthCm);
          return (
            <div key={side} role="group" aria-label={`${name} ${SIDE_NAME[side]}`}>
              <div className="mb-1 text-xs font-semibold text-[var(--muted)]">{SIDE_NAME[side]}{involved === side ? ' (involved)' : ''}</div>
              {DIRS.map((d) => (
                <div key={d.key} className="mb-1.5 flex flex-wrap items-center gap-2">
                  <span className="w-28 text-xs text-[var(--ink)]">{d.label}</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    aria-label={`${name} ${SIDE_NAME[side]} ${d.label} best reach`}
                    disabled={readOnly}
                    value={draft[side][d.key]}
                    onChange={(e) => set(side, d.key, e.target.value)}
                    className={`${assessmentInputCls} ${noSpinnerCls} !min-h-11 !w-20 text-right font-semibold tabular-nums`}
                  />
                  <span className="text-xs text-[var(--muted)]">{unit}</span>
                </div>
              ))}
              {leg.composite !== null && (
                <div data-testid={`sebt-composite-${side}`} className="text-xs tabular-nums text-[var(--ink)]">
                  composite {fmt(leg.composite)} {unit}
                  {pct !== null && <> · {fmt(pct)}% of leg length</>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <label className="block text-xs text-[var(--muted)]">
        Leg length (optional)
        <input
          type="number"
          inputMode="decimal"
          aria-label={`${name} leg length`}
          disabled={readOnly}
          value={row.legLengthCm ?? ''}
          onChange={(e) => onLegLength(parse(e.target.value))}
          className={`${assessmentInputCls} ${noSpinnerCls} !min-h-11 !w-24 mt-0.5 text-right`}
        />{' '}
        cm
      </label>
      {diff !== null && (
        <div data-testid="sebt-anterior-diff" className="text-xs tabular-nums text-[var(--ink)]">
          Anterior reach, right minus left: {fmt(diff)} {unit}
          {diffNote && <span data-testid="sebt-anterior-note" className="text-[var(--amber-strong)]"> · {diffNote}</span>}
        </div>
      )}
    </div>
  );
}

/** Time and pass/fail tests have one value; the hops, endurance and balance tests have a right and a left. */
function isSingle(entry: TestLibraryEntry): boolean {
  return measureDef(entry.measureId)?.sides === 'single';
}
