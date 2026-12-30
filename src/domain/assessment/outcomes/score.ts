import type { MeasureChange, OutcomeEntryV14, OutcomeScale, ScoreResult } from './types';

const round1 = (n: number) => Math.round(n * 10) / 10;
const sumOf = (xs: number[]) => xs.reduce((s, v) => s + v, 0);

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
  const vals = (ids: readonly string[]) =>
    ids.map(num).filter((v): v is number => v !== undefined);
  const allVals = vals(items.map((i) => i.id));
  const answered = allVals.length;
  const none: ScoreResult = { score: null, answered, total, complete: false };
  const sc = scale.scoring;
  if (!sc) return none;

  switch (sc.method) {
    case 'sum': {
      if (answered === 0 || answered < sc.minAnswered) return none;
      const s = sumOf(allVals);
      const score =
        answered === total
          ? s
          : sc.missing === 'mean' || sc.missing === 'prorate'
            ? round1((s / answered) * total)
            : s;
      return { score, answered, total, complete: true };
    }
    case 'lookup': {
      if (answered < total) return none;
      const raw = sumOf(allVals);
      const score = sc.table[raw];
      return score === undefined ? none : { score: round1(score), answered, total, complete: true };
    }
    case 'percentOfMax': {
      if (answered === 0 || answered < sc.minAnswered) return none;
      return {
        score: round1((sumOf(allVals) / (answered * sc.maxPerItem)) * 100),
        answered,
        total,
        complete: true,
      };
    }
    case 'pooledPercent': {
      const subscores: Record<string, number> = {};
      for (const section of sc.sections) {
        const ids = items.filter((i) => i.section === section).map((i) => i.id);
        const got = vals(ids);
        if (got.length === 0 || got.length < (sc.minAnsweredPerSection[section] ?? ids.length))
          return { ...none, subscores };
        subscores[section] = round1((sumOf(got) / (got.length * sc.maxPerItem)) * 100);
      }
      return {
        score: round1((sumOf(allVals) / (answered * sc.maxPerItem)) * 100),
        subscores,
        answered,
        total,
        complete: true,
      };
    }
    case 'weightedSections': {
      const subscores: Record<string, number> = {};
      let score = 0;
      for (const sec of sc.sections) {
        const ids = items.filter((i) => i.section === sec.id).map((i) => i.id);
        const got = vals(ids);
        if (got.length === 0 || got.length < sec.minAnswered) return { ...none, subscores };
        const filled = (sumOf(got) / got.length) * ids.length;
        const part = round1(filled * sec.weight);
        subscores[sec.id] = part;
        score += part;
      }
      return { score: round1(score), subscores, answered, total, complete: true };
    }
    case 'meanScaled': {
      if (answered === 0 || answered < sc.minAnswered) return none;
      return {
        score: round1((sumOf(allVals) / answered - sc.subtract) * sc.multiply),
        answered,
        total,
        complete: true,
      };
    }
    case 'countYes': {
      // A blank statement counts as "no" once any is ticked. An untouched form is not a perfect score: with none ticked it
      // counts only when every statement was answered No ("None of these apply").
      if (sumOf(allVals) === 0 && answered < total) return { ...none, answered };
      return { score: sumOf(allVals), answered: total, total, complete: true };
    }
  }
}

/** PSFS: mean of the rated activities, one decimal. */
export function psfsMean(entry: OutcomeEntryV14 | undefined): number | null {
  const rated = (entry?.psfs ?? []).filter(
    (r) => typeof r.score === 'number' && Number.isFinite(r.score)
  );
  if (!rated.length) return null;
  return round1(sumOf(rated.map((r) => r.score as number)) / rated.length);
}

/** The one number a recorded scale stands for: PSFS mean, GROC value, or the (re)computed / typed total. */
export function entryScore(scale: OutcomeScale, entry: OutcomeEntryV14): number | null {
  if (scale.kind === 'psfs') return psfsMean(entry);
  if (scale.kind === 'groc') return typeof entry.groc === 'number' ? entry.groc : null;
  const typed = typeof entry.score === 'number' && Number.isFinite(entry.score) ? entry.score : null;
  // A total typed from a paper form is what the therapist chose to record, also beside older answers.
  if (entry.entered === 'total' && typed !== null) return typed;
  const answered = Boolean(entry.answers && Object.keys(entry.answers).length);
  if (answered) {
    const r = scoreQuestionnaire(scale, entry.answers);
    if (r.score !== null) return r.score;
  }
  // An untouched tick list used to be saved as 0, the best possible result. Nothing was answered, so there is no score.
  if (scale.scoring?.method === 'countYes' && typed === 0) return null;
  return typed;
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
