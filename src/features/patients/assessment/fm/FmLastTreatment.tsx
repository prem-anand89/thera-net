/**
 * FM "treat 2°" banner (redesign 2026-12-04, §G): on a session note with an earlier treated FM visit in the episode,
 * shows the last treatment summary and asks "Since that treatment: Better / Same / Worse" (stored as `fm.sinceLast` on today's note).
 */
import { dmy } from '@/domain/assessment/sentences/secondary';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import { setSinceLast } from '@/domain/fm/fmMoVe';
import { readFm, withFm, type FmOutcome } from '@/domain/fm/fmPayload';
import { lastTreatmentSummary } from '@/domain/fm/fmPrint';
import { SegmentedChoice } from '../AssessmentControls';

const OUTCOMES = [
  { key: 'Better' as const, label: 'Better', tone: 'clear' as const },
  { key: 'Same' as const, label: 'Same' },
  { key: 'Worse' as const, label: 'Worse', tone: 'concern' as const },
];

export function FmLastTreatment({
  payload,
  onChange,
  readOnly,
  earlier = [],
  visitKind,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  earlier?: readonly EarlierVisit[];
  visitKind?: 'assessment' | 'session';
}) {
  if (visitKind !== 'session') return null;
  const summary = lastTreatmentSummary(earlier);
  if (!summary) return null;

  const sinceLast = readFm(payload)?.sinceLast;
  const bits = [
    summary.hypothesis,
    summary.treated.length ? `Treated: ${summary.treated.join(', ')}` : '',
    summary.moVe.length ? summary.moVe.join(' · ') : '',
  ].filter(Boolean);

  return (
    <section
      data-testid="fm-last-treatment"
      aria-label="Last FM treatment"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--teal-mist)] px-3.5 py-2.5"
    >
      <div className="min-w-0 space-y-0.5">
        <div className="text-label font-semibold text-[var(--teal-strong)]">
          Last FM treatment · {dmy(summary.date)}
        </div>
        {bits.length > 0 && (
          <p className="text-xs text-[var(--muted)]">{bits.join(' — ')}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[var(--ink)]">Since that treatment</span>
        <SegmentedChoice
          ariaLabel="Since that treatment"
          disabled={readOnly}
          value={sinceLast}
          options={OUTCOMES}
          onChange={(v) =>
            onChange((prev) => withFm(prev, setSinceLast(readFm(prev), (v ?? null) as FmOutcome | null)))
          }
        />
      </div>
    </section>
  );
}
