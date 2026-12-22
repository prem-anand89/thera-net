import type { AssessmentPayloadV14, RegionKey } from '../payload';
import { entryScore, measureChange, psfsMean } from './score';
import { MSK_SCALES } from './msk';
import { SPORTS_SCALES } from './sports';
import type { OutcomeEntryV14, OutcomeLens, OutcomeScale } from './types';

export * from './types';
export { entryScore, measureChange, psfsMean, scoreQuestionnaire } from './score';

/**
 * Scales whose item wording has not been checked against the original publication stay hidden. The owner turns this
 * on (or marks each scale `verified`) after the check. Tests can pass `includeUnverified`.
 */
export const SHOW_UNVERIFIED_OUTCOMES = false;

/** New modules add a file of scales and one line here. */
export const OUTCOME_SCALES: readonly OutcomeScale[] = [...MSK_SCALES, ...SPORTS_SCALES];

const BY_ID = new Map(OUTCOME_SCALES.map((s) => [s.id, s]));
export const getOutcomeScale = (id: string): OutcomeScale | undefined => BY_ID.get(id);

function activeLenses(p: AssessmentPayloadV14): Set<OutcomeLens> {
  const l = p.lenses;
  const out = new Set<OutcomeLens>(['msk']);
  if (l?.neuro) out.add('neuro');
  if (l?.cardio) out.add('cardio');
  return out;
}

/**
 * Suggested scales, best first: PSFS, then scales for the complaint region, then scales of an active module, then
 * GROC on a re-assessment. Scales already recorded on the note are left out.
 */
export function suggestedScales(
  p: AssessmentPayloadV14,
  opts: { includeUnverified?: boolean; followUp?: boolean } = {}
): OutcomeScale[] {
  const show = opts.includeUnverified ?? SHOW_UNVERIFIED_OUTCOMES;
  const have = new Set((p.outcomes ?? []).map((o) => o.id));
  const region = p.chiefComplaint.anatomicalRegion as RegionKey | '';
  const lenses = activeLenses(p);
  const pool = OUTCOME_SCALES.filter((s) => (show || s.verified) && !have.has(s.id));
  const rank = (s: OutcomeScale): number => {
    if (s.id === 'psfs') return 0;
    if (s.id === 'groc') return opts.followUp ? 1 : 99;
    if (s.lens === 'sports' && p.pathway) return 2;
    if (s.regions && region && s.regions.includes(region)) return 2;
    if (!s.regions && lenses.has(s.lens) && s.lens !== 'msk') return 3;
    return 98;
  };
  return pool
    .map((s) => ({ s, r: rank(s) }))
    .filter((x) => x.r < 98)
    .sort((a, b) => a.r - b.r)
    .map((x) => x.s);
}

/** Every scale not already suggested (for an "Other…" list). */
export function otherScales(
  p: AssessmentPayloadV14,
  opts: { includeUnverified?: boolean } = {}
): OutcomeScale[] {
  const show = opts.includeUnverified ?? SHOW_UNVERIFIED_OUTCOMES;
  const have = new Set((p.outcomes ?? []).map((o) => o.id));
  const suggested = new Set(suggestedScales(p, { ...opts, followUp: true }).map((s) => s.id));
  return OUTCOME_SCALES.filter(
    (s) => (show || s.verified) && !have.has(s.id) && !suggested.has(s.id)
  );
}

/**
 * Re-assessment: each recorded scale comes back empty with "last time" beside it. PSFS keeps its activities with the
 * old rating as `last` and a blank score. GROC is a change rating and is asked fresh, never carried.
 */
export function carryOutcomes(prev: readonly OutcomeEntryV14[] | undefined): OutcomeEntryV14[] {
  const out: OutcomeEntryV14[] = [];
  for (const e of prev ?? []) {
    const scale = getOutcomeScale(e.id);
    if (!scale || scale.kind === 'groc') continue;
    if (scale.kind === 'psfs') {
      const items = (e.psfs ?? []).filter((r) => r.activity.trim());
      if (!items.length) continue;
      const mean = psfsMean(e);
      out.push({
        id: e.id,
        psfs: items.map((r) => ({
          activity: r.activity,
          ...(typeof r.score === 'number' ? { last: r.score } : {}),
        })),
        ...(mean !== null ? { last: { score: mean } } : {}),
      });
      continue;
    }
    const score = entryScore(scale, e);
    if (score === null) continue;
    out.push({ id: e.id, last: { score } });
  }
  return out;
}

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const signed = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`;

export interface OutcomeLine {
  short: string;
  /** "LEFS 52/80" */
  head: string;
  /** "last 38, +14 · meaningful improvement", empty when there is no last value. */
  tail: string;
  tone: 'clear' | 'concern' | 'neutral';
  /** PSFS: "stairs 6, squatting 5". */
  detail: string;
}

/** The one wording of a recorded scale, shared by the folded sentence, Visit Snapshot and print. */
export function outcomeLine(entry: OutcomeEntryV14): OutcomeLine | null {
  const scale = getOutcomeScale(entry.id);
  if (!scale) return null;
  const score = entryScore(scale, entry);
  if (score === null) return null;
  const head = `${scale.short} ${scale.kind === 'groc' ? signed(score) : fmt(score)}${scale.unit}`;
  const ch = measureChange(scale, score, entry.last?.score);
  const band = scale.band?.(score) ?? null;
  const changeText = ch
    ? `last ${fmt(entry.last!.score)}, ${signed(ch.delta)}${
        ch.meaningful ? ` · meaningful ${ch.improved ? 'improvement' : 'decline'}` : ''
      }`
    : '';
  const tail = [band?.label, changeText].filter(Boolean).join(' · ');
  const detail =
    scale.kind === 'psfs'
      ? (entry.psfs ?? [])
          .filter((r) => r.activity.trim() && typeof r.score === 'number')
          .map((r) => `${r.activity.trim().toLowerCase()} ${fmt(r.score as number)}`)
          .join(', ')
      : '';
  return { short: scale.short, head, tail, tone: band?.tone === 'concern' ? 'concern' : (ch?.tone ?? band?.tone ?? 'neutral'), detail };
}

/** Compact fold wording: "LEFS 52/80 · PSFS 6.3/10". */
export function outcomesFoldText(entries: readonly OutcomeEntryV14[] | undefined): string {
  return (entries ?? [])
    .map(outcomeLine)
    .filter((l): l is OutcomeLine => l !== null)
    .map((l) => l.head)
    .join(' · ');
}
