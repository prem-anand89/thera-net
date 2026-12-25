import { pillSmAttention } from '@/components/ui';
import { PlanLock } from '@/components/PlanLock';
import type { AttentionItem } from './attentionItems';

/** One amber box for everything on the Staff tab that needs an admin: a line per item, each with its action pill. */
export function NeedsAttention({
  items,
  onAction,
  onGiveColour,
  busyId = null,
}: {
  items: AttentionItem[];
  onAction: (action: 'unlinked') => void;
  /** Gives this person a colour nobody else uses. */
  onGiveColour: (id: string) => void;
  busyId?: string | null;
}) {
  if (items.length === 0) return null;
  return (
    <div className="mb-3 rounded-2xl border border-[var(--amber)] bg-[var(--amber-light)] px-4 py-3 text-sm text-[var(--ink)]" data-testid="needs-attention">
      <p className="mb-1.5 font-display text-base font-semibold">Needs attention</p>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={item.key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5" data-testid={`attention-${item.key}`}>
            <span className="min-w-0 flex-1">{item.text}</span>
            {item.limit && (
              <PlanLock ask={{ limit: item.limit }} className={pillSmAttention}>
                Upgrade
              </PlanLock>
            )}
            {item.action && (
              <button type="button" className={pillSmAttention} onClick={() => onAction('unlinked')}>
                Show unlinked
              </button>
            )}
            {item.people?.slice(1).map((p) => (
              <button key={p.id} type="button" className={pillSmAttention} disabled={busyId === p.id} onClick={() => onGiveColour(p.id)}>
                Give {p.name.split(/\s+/)[0]} a new colour
              </button>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
