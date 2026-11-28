import type { MeasureChange, OutcomeEntryV14, OutcomeScale, ScoreResult } from './types';

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Pure scoring of a questionnaire from its answers. Unanswered items stay absent; nothing is invented. */
export function scoreQuestionnaire(
  scale: OutcomeScale,
  answers: Record<string, number | boolean> | undefined
): ScoreResult {
  const items = scale.items ?? [];
  const total = items.length;
  const num = (id: string): number | undefined => {
    const v = answers?.[id];
    if (typeof v === 'boolean') return v ? 1 : 0;
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  };
  const answeredItems = items.filter((i) => num(i.id) !== undefined);
  const answered = answeredItems.length;
  const sc = scale.scoring;
  if (!sc) return { score: null, answered, total, complete: false };

  if (sc.method === 'sum') {
    const need = sc.minAnswered ?? total;
    if (answered < need || answered === 0) return { score: null, answered, total, complete: false };
    const sum = answeredItems.reduce((s, i) => s + (num(i.id) ?? 0), 0);
    const score = answered === total ? sum : round1((sum / answered) * total);
    return { score, answered, total, complete: true };
  }

  // sectionPercent
  const spec = scale.answer?.kind === 'range' ? scale.answer : undefined;
  const maxPer = spec ? spec.max - spec.min : 1;
  const subscores: Record<string, number> = {};
  let allOk = true;
  for (const section of sc.sections) {
    const inSection = items.filter((i) => i.section === section);
    const got = inSection.filter((i) => num(i.id) !== undefined);
    const need = sc.minAnsweredPerSection[section] ?? inSection.length;
    if (got.length < need || got.length === 0) {
      allOk = false;
      continue;
    }
    const sum = got.reduce((s, i) => s + (num(i.id) ?? 0), 0);
    subscores[section] = round1((sum / (got.length * maxPer)) * 100);
  }
  if (!allOk) return { score: null, subscores, answered, total, complete: false };
  const vals = Object.values(subscores);
  const score = round1(vals.reduce((s, v) => s + v, 0) / vals.length);
  return { score, subscores, answered, total, complete: true };
}

/** PSFS: mean of the rated activities, one decimal. */
export function psfsMean(entry: OutcomeEntryV14 | undefined): number | null {
  const rated = (entry?.psfs ?? []).filter(
    (r) => typeof r.score === 'number' && Number.isFinite(r.score)
  );
  if (!rated.length) return null;
  return round1(rated.reduce((s, r) => s + (r.score as number), 0) / rated.length);
}

/** The one number a recorded scale stands for: PSFS mean, GROC value, or the (re)computed / typed total. */
export function entryScore(scale: OutcomeScale, entry: OutcomeEntryV14): number | null {
  if (scale.kind === 'psfs') return psfsMean(entry);
  if (scale.kind === 'groc') return typeof entry.groc === 'number' ? entry.groc : null;
  if (entry.answers && Object.keys(entry.answers).length) {
    const r = scoreQuestionnaire(scale, entry.answers);
    if (r.score !== null) return r.score;
  }
  return typeof entry.score === 'number' && Number.isFinite(entry.score) ? entry.score : null;
}

/** Change since last time. Meaningful only when the scale has a threshold and the change reaches it. */
export function measureChange(
  scale: OutcomeScale,
  current: number | null,
  last: number | undefined
): MeasureChange | null {
  if (current === null || last === undefined) return null;
  const delta = round1(current - last);
  const better = scale.direction === 'higher' ? delta > 0 : delta < 0;
  const worse = scale.direction === 'higher' ? delta < 0 : delta > 0;
  const meaningful = scale.mcid !== undefined && Math.abs(delta) >= scale.mcid;
  return {
    delta,
    improved: better,
    worsened: worse,
    meaningful,
    tone: meaningful ? (better ? 'clear' : 'concern') : 'neutral',
  };
}
