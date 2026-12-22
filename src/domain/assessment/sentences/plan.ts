import { homeExercises } from '../homeExercises';
import type { AssessmentPayloadV14 } from '../payload';
import { cap, dmy, sentence } from './secondary';

function goalLines(p: AssessmentPayloadV14): string[] {
  const rows = (p.plan.goals ?? []).filter((g) => g.description.trim());
  return rows.map((g, i) => {
    const showReason = g.status === 'Revised' || g.status === 'Discontinued';
    const bits = [
      g.term === 'Long-term' ? 'long-term' : '',
      g.measureBaseline?.trim() ? `baseline ${g.measureBaseline.trim()}` : '',
      g.target?.trim() ? `target ${g.target.trim()}` : '',
      g.targetDate?.trim() ? `by ${dmy(g.targetDate.trim())}` : '',
      g.status && g.status !== 'Active' ? `status: ${g.status.toLowerCase()}` : '',
      g.linkedPriority?.trim() ? `linked to ${g.linkedPriority.trim()}` : '',
      showReason && g.reason?.trim() ? `reason: ${g.reason.trim()}` : '',
    ].filter(Boolean);
    return (
      `goal${rows.length > 1 ? ` ${i + 1}` : ''}: ${g.description.trim()}` +
      (bits.length ? ` (${bits.join('; ')})` : '')
    );
  });
}

export function planSentence(p: AssessmentPayloadV14, mode: 'fold' | 'print'): string {
  const full = mode === 'print';
  const pl = p.plan;

  const phase = pl.phase ?? '';
  const goals = goalLines(p);
  const hep = homeExercises(p).map((e) => e.name.trim()).filter(Boolean);
  const freq = pl.frequencyPerWeek ? `${pl.frequencyPerWeek}×/wk` : '';
  const dur = pl.durationWeeks ? `${pl.durationWeeks} wks` : '';
  const review = (pl.nextReview ?? '').trim();
  const reviewTxt = review ? `review on ${dmy(review)}` : '';
  const visits =
    freq && dur
      ? `visits ${freq} for ${dur}`
      : freq
        ? `visits ${freq}`
        : dur
          ? `expected duration ${dur}`
          : '';
  const dReason = phase === 'Discharge' ? (pl.dischargeReason ?? '') : '';

  return sentence([
    ...(full ? goals : goals.slice(0, 1)),
    phase ? `phase: ${phase.toLowerCase()}${dReason ? ` (${dReason.toLowerCase()})` : ''}` : '',
    !full && hep.length ? `home exercise: ${cap(hep, 3).join(', ')}` : '',
    visits,
    reviewTxt,
    !full && pl.criteria?.trim() ? 'criteria and next steps recorded' : '',
    full && pl.criteria?.trim() ? `criteria and next steps: ${pl.criteria.trim()}` : '',
    full && (pl.education ?? []).length ? `education: ${(pl.education ?? []).join(', ')}` : '',
    !full && pl.nextVisitMemo?.trim() ? 'next-visit memo set' : '',
  ]);
}
