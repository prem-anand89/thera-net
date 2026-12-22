// "Last (dd/mm): …": the observation, palpation and posture findings recorded last time, carried over with one tap
// (Keep all) or chosen one by one (Pick). Shown on a re-assessment while this note has none of its own yet.
import { useState } from 'react';
import { Button } from '@/components/Button';
import { formatDateDM } from '@/domain/fiscalYear';
import type { CarryItem } from './locatedEntries';

export function ObjectiveCarryStrip({
  items,
  previousDate,
  onKeep,
}: {
  items: readonly CarryItem[];
  previousDate?: string | null;
  onKeep: (items: readonly CarryItem[]) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  if (items.length === 0) return null;
  const MAX = 5;
  const summary = items.slice(0, MAX).map((i) => i.label).join(' · ') + (items.length > MAX ? ` · +${items.length - MAX} more` : '');
  return (
    <div data-testid="objective-carry-strip" className="flex flex-col gap-2 rounded-lg bg-[var(--teal-mist)] px-3 py-2 text-label text-[var(--ink)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>
          <b className="font-semibold">Last{previousDate ? ` (${formatDateDM(previousDate)})` : ''}:</b> {summary}
        </span>
        <span className="ml-auto flex items-center gap-3">
          <Button type="button" onClick={() => onKeep(items)} className="min-h-8 font-semibold text-[var(--teal)]">
            Keep all
          </Button>
          <Button
            type="button"
            aria-expanded={picking}
            onClick={() => setPicking((v) => !v)}
            className="min-h-8 font-semibold text-[var(--teal)]"
          >
            Pick
          </Button>
        </span>
      </div>
      {picking && (
        <div className="flex flex-col gap-1.5 border-t border-[var(--border)]/60 pt-2">
          {items.map((i) => (
            <label key={i.id} className="flex min-h-8 items-center gap-2">
              <input
                type="checkbox"
                checked={ticked.has(i.id)}
                onChange={() =>
                  setTicked((cur) => {
                    const next = new Set(cur);
                    if (!next.delete(i.id)) next.add(i.id);
                    return next;
                  })
                }
              />
              <span>{i.label}</span>
            </label>
          ))}
          <Button
            type="button"
            disabled={ticked.size === 0}
            onClick={() => onKeep(items.filter((i) => ticked.has(i.id)))}
            className="min-h-8 self-start font-semibold text-[var(--teal)] disabled:opacity-50"
          >
            Add {ticked.size > 0 ? ticked.size : ''} chosen
          </Button>
        </div>
      )}
    </div>
  );
}
