/**
 * The FM tab's content (FM plan rev 3.1, §4). Release 1 builds it card by card; the jump bar lists the cards built.
 */
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { FmSegmentsCard } from './FmSegmentsCard';

const CARDS: readonly { id: string; label: string }[] = [{ id: 'fm-card-segments', label: '1 Segments' }];

export function FmWorkspace({
  payload,
  onChange,
  readOnly,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  return (
    <div data-testid="fm-workspace" className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 tab:p-4">
      <nav aria-label="Jump to FM card" className="flex flex-wrap gap-1.5">
        {CARDS.map((c) => (
          <a
            key={c.id}
            href={`#${c.id}`}
            className="rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--teal)]"
          >
            {c.label}
          </a>
        ))}
      </nav>
      <FmSegmentsCard payload={payload} onChange={onChange} readOnly={readOnly} />
    </div>
  );
}
