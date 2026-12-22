import { Button } from '@/components/Button';
import { regionLabel } from '@/domain/assessment/regions';
import { outcomeLine } from '@/domain/assessment/outcomes';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { formatDateDM } from '@/domain/fiscalYear';

/** "Right knee" style label from the previous assessment's region and side (the same side words as the clinical picture). */
function regionSide(p: AssessmentPayloadV14): string {
  const key = p.chiefComplaint.anatomicalRegion;
  if (!key) return '';
  const side = p.chiefComplaint.side;
  const word =
    side === 'Right' ? 'Right' : side === 'Left' ? 'Left' : side === 'Bilateral' ? 'Both' : side === 'Central' ? 'Central' : '';
  return [word, regionLabel(key)].filter(Boolean).join(' ');
}

/** The one-line baseline: only the parts that exist (region, pain, main outcome). Empty string when nothing is known. */
export function baselineParts(previous: AssessmentPayloadV14): string[] {
  const parts: string[] = [];
  const region = regionSide(previous);
  if (region) parts.push(region);
  const pain = previous.chiefComplaint.painProfile?.nrs?.current;
  if (typeof pain === 'number') parts.push(`Pain ${pain}/10`);
  const main = (previous.outcomes ?? []).map(outcomeLine).find((l) => l !== null);
  if (main) parts.push(main.head);
  return parts;
}

/** Slim, dismissible "Last assessment" line above Section 1 on a re-assessment. Dismissal is per session only. */
export function AssessmentBaselineBar({
  previous,
  previousDate,
  onDismiss,
}: {
  previous: AssessmentPayloadV14;
  previousDate: string | null;
  onDismiss: () => void;
}) {
  const parts = baselineParts(previous);
  if (parts.length === 0) return null;
  return (
    <div
      data-testid="assessment-baseline-bar"
      className="mb-2.5 flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--muted)]"
    >
      <span className="min-w-0 flex-1 truncate">
        <span className="font-semibold text-[var(--ink)]">
          Last assessment{previousDate ? ` (${formatDateDM(previousDate)})` : ''}:
        </span>{' '}
        {parts.join(' · ')}
      </span>
      <Button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss last assessment bar"
        className="shrink-0 rounded-md px-1.5 text-base leading-none hover:text-[var(--ink)]"
      >
        ×
      </Button>
    </div>
  );
}
