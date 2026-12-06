import { Button } from '@/components/Button';
import type { RetestItem } from '@/domain/assessment/retest';
import { retestKey } from '@/domain/assessment/retest';
import { formatDateDM } from '@/domain/fiscalYear';
import { ChipButton } from './AssessmentControls';

const KIND_LABEL: Record<RetestItem['kind'], string> = { rom: 'ROM', strength: 'MMT', test: 'Test' };
/** Chips shown before the strip folds the rest into a count ("+ Add all" still adds every one). */
const MAX_CHIPS = 12;

/**
 * "From last assessment (dd/mm)": the movements, muscle groups and special tests recorded last time, one tap each or all
 * at once. Adding only creates empty rows (names, no values); the previous value shows beside the row as "last: …".
 */
export function ObjectiveRetestStrip({
  items,
  previousDate,
  onAdd,
}: {
  items: readonly RetestItem[];
  previousDate?: string | null;
  onAdd: (items: readonly RetestItem[]) => void;
}) {
  if (items.length === 0) return null;
  const shown = items.slice(0, MAX_CHIPS);
  return (
    <div
      data-testid="objective-retest-strip"
      className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)]/55 pb-2"
    >
      <span className="text-xs font-semibold text-[var(--muted)]">
        From last assessment{previousDate ? ` (${formatDateDM(previousDate)})` : ''}:
      </span>
      <Button
        type="button"
        onClick={() => onAdd(items)}
        className="min-h-8 rounded-full bg-[var(--teal)] px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-[var(--teal-strong)]"
      >
        + Add all ({items.length})
      </Button>
      {shown.map((item) => (
        <ChipButton key={retestKey(item)} selected={false} dashed onClick={() => onAdd([item])}>
          + {item.label}
          <span className="text-hint font-normal text-[var(--muted)]">{KIND_LABEL[item.kind]}</span>
        </ChipButton>
      ))}
      {items.length > shown.length && (
        <span className="text-xs text-[var(--muted)]">+{items.length - shown.length} more (in Add all)</span>
      )}
    </div>
  );
}
